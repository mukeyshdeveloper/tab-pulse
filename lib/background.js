/**
 * background.js — Tab Pulse tracking engine
 *
 * Responsibilities:
 *  - Count tabs opened/closed per day, per hour
 *  - Track concurrent tab count (max per day)
 *  - Track active time per domain: only while the tab is focused, the window
 *    is focused, AND the user is not idle. Pauses/resumes precisely on
 *    tab switch, window blur/focus, and idle state changes.
 */

importScripts('storage.js');

const IDLE_THRESHOLD_SECONDS = 60;

// In-memory session state (not persisted — rebuilt on worker start)
let activeTabId = null;
let activeDomain = null;
let activeWindowFocused = true;
let userIdle = false;
let segmentStartedAt = null; // ms timestamp when current active-time segment began
const incognitoTabIds = new Set();

chrome.idle.setDetectionInterval(IDLE_THRESHOLD_SECONDS);
chrome.action.setBadgeBackgroundColor({ color: '#F29A3C' });
if (chrome.action.setBadgeTextColor) {
  chrome.action.setBadgeTextColor({ color: '#14171C' });
}

async function withData(mutator) {
  const data = await TabPulseStore.getAllData();
  await mutator(data);
  await TabPulseStore.setAllData(data);
  await updateBadgeFromData(data);
}

function isTracking() {
  return activeDomain && activeWindowFocused && !userIdle;
}

async function isExcludedDomain(domain) {
  if (!domain) return false;
  const data = await TabPulseStore.getAllData();
  return TabPulseStore.isDomainExcluded(data, domain);
}

async function updateBadgeFromData(data) {
  const day = data.days[TabPulseStore.todayKey()];
  const count = day ? day.tabsOpened || 0 : 0;
  await chrome.action.setBadgeText({
    text: count > 0 ? String(Math.min(count, 999)) : '',
  });
}

async function updateBadge() {
  await updateBadgeFromData(await TabPulseStore.getAllData());
}

/** Flush the current active-time segment (if any) into storage, then clear it. */
async function flushSegment() {
  if (segmentStartedAt === null || !activeDomain) return;
  const elapsed = Date.now() - segmentStartedAt;
  segmentStartedAt = null;
  if (elapsed <= 0) return;

  const domain = activeDomain;
  if (await isExcludedDomain(domain)) return;
  await withData(async (data) => {
    const day = TabPulseStore.ensureDay(data, TabPulseStore.todayKey());
    if (!day.sites[domain]) day.sites[domain] = { visits: 0, activeMs: 0 };
    day.sites[domain].activeMs += elapsed;
  });
}

/** Start (or restart) an active-time segment for the current domain, if tracking conditions are met. */
function startSegmentIfNeeded() {
  if (isTracking() && segmentStartedAt === null) {
    segmentStartedAt = Date.now();
  }
}

/** Call whenever tracking conditions might have changed: flush old segment, possibly start new one. */
async function reconcileSegment() {
  await flushSegment();
  startSegmentIfNeeded();
}

async function recordVisit(domain) {
  if (!domain) return;
  if (await isExcludedDomain(domain)) return;
  await withData(async (data) => {
    const day = TabPulseStore.ensureDay(data, TabPulseStore.todayKey());
    if (!day.sites[domain]) day.sites[domain] = { visits: 0, activeMs: 0 };
    day.sites[domain].visits += 1;
  });
}

async function recordTabOpened() {
  await withData(async (data) => {
    const day = TabPulseStore.ensureDay(data, TabPulseStore.todayKey());
    day.tabsOpened += 1;
    const hour = new Date().getHours();
    day.hourly[hour] += 1;
  });
  await refreshConcurrentCount();
}

async function recordTabClosed() {
  await withData(async (data) => {
    const day = TabPulseStore.ensureDay(data, TabPulseStore.todayKey());
    day.tabsClosed += 1;
  });
}

async function refreshConcurrentCount() {
  const tabs = await chrome.tabs.query({});
  const count = tabs.filter((tab) => !tab.incognito).length;
  await withData(async (data) => {
    const day = TabPulseStore.ensureDay(data, TabPulseStore.todayKey());
    if (count > day.maxConcurrent) day.maxConcurrent = count;
  });
}

async function setActiveTabFromId(tabId) {
  if (tabId === null || tabId === undefined || tabId < 0) {
    await flushSegment();
    activeTabId = null;
    activeDomain = null;
    return;
  }
  try {
    const tab = await chrome.tabs.get(tabId);
    if (tab.incognito) {
      await flushSegment();
      incognitoTabIds.add(tabId);
      activeTabId = null;
      activeDomain = null;
      return;
    }
    incognitoTabIds.delete(tabId);
    activeTabId = tabId;
    const domain = TabPulseStore.extractDomain(tab.url || '');
    const domainChanged = domain !== activeDomain;
    if (!domain || (await isExcludedDomain(domain))) {
      await flushSegment();
      activeDomain = null;
      return;
    }
    if (domainChanged) {
      await flushSegment();
    }
    activeDomain = domain;
    startSegmentIfNeeded();
    if (domainChanged && domain) {
      await recordVisit(domain);
    }
  } catch (e) {
    // tab may have been closed already
    await flushSegment();
    activeTabId = null;
    activeDomain = null;
  }
}

// ---- Event listeners ----

chrome.runtime.onInstalled.addListener((details) => {
  if (details.reason === 'install') {
    chrome.tabs.create({
      url: chrome.runtime.getURL('onboarding/welcome.html'),
    });
  }
});

chrome.tabs.onCreated.addListener((tab) => {
  if (tab.incognito) {
    incognitoTabIds.add(tab.id);
    return;
  }
  recordTabOpened();
});

chrome.tabs.onRemoved.addListener(async (tabId, removeInfo) => {
  if (incognitoTabIds.has(tabId)) {
    incognitoTabIds.delete(tabId);
    await refreshConcurrentCount();
    return;
  }
  try {
    const win = await chrome.windows.get(removeInfo.windowId);
    if (win.incognito) {
      await refreshConcurrentCount();
      return;
    }
  } catch (e) {
    // The window may already be gone; fall through for normal tracked tabs.
  }
  await recordTabClosed();
  await refreshConcurrentCount();
});

chrome.tabs.onActivated.addListener((activeInfo) => {
  setActiveTabFromId(activeInfo.tabId);
});

chrome.tabs.onUpdated.addListener((tabId, changeInfo) => {
  // URL changed within the same tab (SPA nav, redirect, address bar entry)
  if (changeInfo.url && tabId === activeTabId) {
    setActiveTabFromId(tabId);
  }
});

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (!message || message.type !== 'closeDomainTabs') return false;
  (async () => {
    const domain = TabPulseStore.normalizeDomain(message.domain);
    if (!domain) {
      sendResponse({ ok: false, closed: 0 });
      return;
    }
    const tabs = await chrome.tabs.query({});
    const matchingTabIds = tabs
      .filter((tab) => {
        if (tab.incognito || !tab.id) return false;
        return TabPulseStore.extractDomain(tab.url || '') === domain;
      })
      .map((tab) => tab.id);
    if (matchingTabIds.length > 0) {
      await chrome.tabs.remove(matchingTabIds);
    }
    sendResponse({ ok: true, closed: matchingTabIds.length });
  })();
  return true;
});

chrome.storage.onChanged.addListener(async (changes, areaName) => {
  if (areaName !== 'local' || !changes[TabPulseStore.STORAGE_KEY]) return;
  const data = TabPulseStore.normalizeData(changes[TabPulseStore.STORAGE_KEY].newValue);
  if (activeDomain && TabPulseStore.isDomainExcluded(data, activeDomain)) {
    await flushSegment();
    activeDomain = null;
  }
  await updateBadgeFromData(data);
});

chrome.windows.onFocusChanged.addListener(async (windowId) => {
  if (windowId === chrome.windows.WINDOW_ID_NONE) {
    activeWindowFocused = false;
    await reconcileSegment();
    return;
  }
  activeWindowFocused = true;
  try {
    const win = await chrome.windows.get(windowId, { populate: false });
    if (win.incognito) {
      activeWindowFocused = false;
      await flushSegment();
      activeTabId = null;
      activeDomain = null;
      return;
    }
    if (win.focused) {
      const [tab] = await chrome.tabs.query({ active: true, windowId });
      if (tab) await setActiveTabFromId(tab.id);
      else await reconcileSegment();
    }
  } catch (e) {
    await reconcileSegment();
  }
});

chrome.idle.onStateChanged.addListener(async (state) => {
  userIdle = state !== 'active';
  await reconcileSegment();
});

// Periodically flush + restart the segment so a crash/reload never loses more
// than ~30s of active time, and so "today" rollover is handled cleanly.
chrome.alarms.create('tabpulse-heartbeat', { periodInMinutes: 0.5 });
chrome.alarms.onAlarm.addListener(async (alarm) => {
  if (alarm.name === 'tabpulse-heartbeat') {
    await reconcileSegment();
  }
});

// Initialize state on service worker start
(async function init() {
  try {
    const [tab] = await chrome.tabs.query({
      active: true,
      lastFocusedWindow: true,
    });
    if (tab && !tab.incognito) {
      activeTabId = tab.id;
      activeDomain = TabPulseStore.extractDomain(tab.url || '');
    }
    const win = await chrome.windows.getLastFocused();
    activeWindowFocused = !!(win && win.focused && !win.incognito);
    startSegmentIfNeeded();
    await refreshConcurrentCount();
    await updateBadge();
  } catch (e) {
    // no windows open yet
  }
})();
