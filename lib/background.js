/**
 * background.js — Tab Pulse tracking engine
 *
 * Responsibilities:
 *  - Count tabs opened/closed per day, per hour
 *  - Track concurrent tab count (max per day)
 *  - Track focused time per domain: while tab + window are focused
 *  - Track active time per domain: focused time while user is not idle
 *  - Tab Budget badge (open tab count vs user limit)
 */

importScripts('storage.js');

const BADGE_COLOR_OK = '#F29A3C';
const BADGE_COLOR_NEAR = '#E8A020';
const BADGE_COLOR_OVER = '#E05C4A';
const BADGE_TEXT_COLOR = '#14171C';

let idleThresholdSeconds = TabPulseStore.DEFAULT_IDLE_THRESHOLD_SECONDS;

// In-memory session state (not persisted — rebuilt on worker start)
let activeTabId = null;
let activeDomain = null;
// Last domain that received a visit count (survives temporary null URLs during SPA loads)
let lastVisitDomain = null;
let activeWindowFocused = true;
let userIdle = false;
let focusedSegmentStartedAt = null;
let activeSegmentStartedAt = null;
const incognitoTabIds = new Set();

// Serialize all storage mutations. Concurrent read-modify-write races were
// dropping activeMs/focusedMs while still counting visits.
let writeChain = Promise.resolve();

chrome.action.setBadgeBackgroundColor({ color: BADGE_COLOR_OK });
if (chrome.action.setBadgeTextColor) {
  chrome.action.setBadgeTextColor({ color: BADGE_TEXT_COLOR });
}

async function withData(mutator) {
  const run = writeChain.then(async () => {
    const data = await TabPulseStore.getAllData();
    const dirty = await mutator(data);
    // mutator may return false to skip a no-op write (e.g. empty flush).
    if (dirty === false) return;
    await TabPulseStore.setAllData(data);
    await updateBadgeFromData(data);
  });
  // Keep the chain alive after failures so later writes still run.
  writeChain = run.catch(() => {});
  return run;
}

function isFocusedTracking() {
  return !!(activeDomain && activeWindowFocused);
}

function isActiveTracking() {
  if (!isFocusedTracking()) return false;
  if (idleThresholdSeconds === 0) return true;
  return !userIdle;
}

async function isExcludedDomain(domain) {
  if (!domain) return false;
  const data = await TabPulseStore.getAllData();
  return TabPulseStore.isDomainExcluded(data, domain);
}

async function getOpenTabCount() {
  const tabs = await chrome.tabs.query({});
  return tabs.filter((tab) => !tab.incognito).length;
}

function budgetBadgeColor(open, limit) {
  if (open >= limit) return BADGE_COLOR_OVER;
  if (open >= Math.ceil(limit * 0.8)) return BADGE_COLOR_NEAR;
  return BADGE_COLOR_OK;
}

async function updateBadgeFromData(data) {
  const normalized = TabPulseStore.normalizeData(data);
  if (TabPulseStore.isTabBudgetEnabled(normalized)) {
    const open = await getOpenTabCount();
    const limit = TabPulseStore.getTabBudgetLimit(normalized);
    await chrome.action.setBadgeText({
      text: String(Math.min(Math.max(open, 0), 999)),
    });
    await chrome.action.setBadgeBackgroundColor({
      color: budgetBadgeColor(open, limit),
    });
    if (chrome.action.setBadgeTextColor) {
      chrome.action.setBadgeTextColor({ color: BADGE_TEXT_COLOR });
    }
    return;
  }

  const day = normalized.days[TabPulseStore.todayKey()];
  const count = day ? day.tabsOpened || 0 : 0;
  await chrome.action.setBadgeText({
    text: count > 0 ? String(Math.min(count, 999)) : '',
  });
  await chrome.action.setBadgeBackgroundColor({ color: BADGE_COLOR_OK });
  if (chrome.action.setBadgeTextColor) {
    chrome.action.setBadgeTextColor({ color: BADGE_TEXT_COLOR });
  }
}

async function updateBadge() {
  await updateBadgeFromData(await TabPulseStore.getAllData());
}

async function getTabBudgetStatus() {
  const data = await TabPulseStore.getAllData();
  const enabled = TabPulseStore.isTabBudgetEnabled(data);
  const limit = TabPulseStore.getTabBudgetLimit(data);
  const open = await getOpenTabCount();
  const ratio = limit > 0 ? open / limit : 0;
  return {
    enabled,
    limit,
    open,
    remaining: Math.max(0, limit - open),
    ratio,
    near: enabled && open >= Math.ceil(limit * 0.8) && open < limit,
    over: enabled && open >= limit,
  };
}

async function applyIdleThreshold(seconds) {
  idleThresholdSeconds = seconds;
  if (seconds === 0) {
    userIdle = false;
    return;
  }
  const interval = Math.max(15, seconds);
  chrome.idle.setDetectionInterval(interval);
}

async function loadIdleThreshold() {
  const data = await TabPulseStore.getAllData();
  await applyIdleThreshold(TabPulseStore.getIdleThresholdSeconds(data));
}

async function flushSegments() {
  // Capture timestamps inside the write queue so concurrent flushes cannot
  // double-count the same open segment (or drop another writer's increments).
  await withData(async (data) => {
    if (!activeDomain) {
      focusedSegmentStartedAt = null;
      activeSegmentStartedAt = null;
      return false;
    }

    const domain = activeDomain;
    const now = Date.now();
    let focusedElapsed = 0;
    let activeElapsed = 0;

    if (focusedSegmentStartedAt !== null) {
      focusedElapsed = now - focusedSegmentStartedAt;
      focusedSegmentStartedAt = null;
    }
    if (activeSegmentStartedAt !== null) {
      activeElapsed = now - activeSegmentStartedAt;
      activeSegmentStartedAt = null;
    }

    if (focusedElapsed <= 0 && activeElapsed <= 0) return false;
    if (TabPulseStore.isDomainExcluded(data, domain)) return false;

    const day = TabPulseStore.ensureDay(data, TabPulseStore.todayKey());
    if (!day.sites[domain]) day.sites[domain] = TabPulseStore.emptySiteStats();
    if (focusedElapsed > 0) day.sites[domain].focusedMs += focusedElapsed;
    if (activeElapsed > 0) day.sites[domain].activeMs += activeElapsed;
    return true;
  });
}

async function flushActiveSegmentOnly() {
  await withData(async (data) => {
    if (activeSegmentStartedAt === null || !activeDomain) return false;
    const domain = activeDomain;
    const elapsed = Date.now() - activeSegmentStartedAt;
    activeSegmentStartedAt = null;
    if (elapsed <= 0) return false;
    if (TabPulseStore.isDomainExcluded(data, domain)) return false;

    const day = TabPulseStore.ensureDay(data, TabPulseStore.todayKey());
    if (!day.sites[domain]) day.sites[domain] = TabPulseStore.emptySiteStats();
    day.sites[domain].activeMs += elapsed;
    return true;
  });
}

function startSegmentsIfNeeded() {
  const now = Date.now();
  if (isFocusedTracking() && focusedSegmentStartedAt === null) {
    focusedSegmentStartedAt = now;
  }
  if (isActiveTracking() && activeSegmentStartedAt === null) {
    activeSegmentStartedAt = now;
  }
}

async function reconcileSegments() {
  await flushSegments();
  startSegmentsIfNeeded();
}

async function recordVisitIfNeeded(domain) {
  if (!domain) return;
  // Skip re-counts when the same domain returns after a temporary null URL
  // (common during SPA redirects / hard reloads on Slack, Gmail, etc.).
  if (domain === lastVisitDomain) return;
  if (await isExcludedDomain(domain)) return;
  lastVisitDomain = domain;
  await withData(async (data) => {
    const day = TabPulseStore.ensureDay(data, TabPulseStore.todayKey());
    if (!day.sites[domain]) day.sites[domain] = TabPulseStore.emptySiteStats();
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
  const count = await getOpenTabCount();
  let wrote = false;
  await withData(async (data) => {
    const day = TabPulseStore.ensureDay(data, TabPulseStore.todayKey());
    if (count > day.maxConcurrent) {
      day.maxConcurrent = count;
      wrote = true;
      return true;
    }
    return false;
  });
  // Budget badge uses live open count — refresh even when maxConcurrent is unchanged.
  if (!wrote) await updateBadge();
}

async function setActiveTabFromId(tabId) {
  if (tabId === null || tabId === undefined || tabId < 0) {
    await flushSegments();
    activeTabId = null;
    activeDomain = null;
    return;
  }
  try {
    const tab = await chrome.tabs.get(tabId);
    if (tab.incognito) {
      await flushSegments();
      incognitoTabIds.add(tabId);
      activeTabId = null;
      activeDomain = null;
      return;
    }
    incognitoTabIds.delete(tabId);
    activeTabId = tabId;
    const domain = TabPulseStore.extractDomain(tab.url || '');
    const domainChanged = domain !== activeDomain;

    // Temporary null/chrome:// URLs during navigation: pause time accrual but
    // keep lastVisitDomain so returning to the same site is not a new visit.
    if (!domain || (await isExcludedDomain(domain))) {
      await flushSegments();
      activeDomain = null;
      return;
    }
    if (domainChanged) {
      await flushSegments();
    }
    activeDomain = domain;
    startSegmentsIfNeeded();
    await recordVisitIfNeeded(domain);
  } catch (e) {
    await flushSegments();
    activeTabId = null;
    activeDomain = null;
  }
}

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
    // window may already be gone
  }
  await recordTabClosed();
  await refreshConcurrentCount();
});

chrome.tabs.onActivated.addListener((activeInfo) => {
  setActiveTabFromId(activeInfo.tabId);
});

chrome.tabs.onUpdated.addListener((tabId, changeInfo) => {
  if (changeInfo.url && tabId === activeTabId) {
    setActiveTabFromId(tabId);
  }
});

async function collectStaleTabs(staleDays) {
  const days = Math.max(1, Math.floor(staleDays || TabPulseStore.DEFAULT_STALE_TAB_DAYS));
  const cutoff = Date.now() - days * 86400000;
  const data = await TabPulseStore.getAllData();
  const excluded = new Set(data.settings.excludedDomains || []);
  const tabs = await chrome.tabs.query({});
  const byDomain = {};

  for (const tab of tabs) {
    if (tab.incognito || !tab.id) continue;
    const domain = TabPulseStore.extractDomain(tab.url || '');
    if (!domain || excluded.has(domain)) continue;
    const lastAccessed = tab.lastAccessed || 0;
    if (lastAccessed >= cutoff) continue;

    if (!byDomain[domain]) {
      byDomain[domain] = {
        domain,
        count: 0,
        oldestLastAccessed: lastAccessed,
        tabIds: [],
      };
    }
    byDomain[domain].count += 1;
    byDomain[domain].tabIds.push(tab.id);
    if (lastAccessed < byDomain[domain].oldestLastAccessed) {
      byDomain[domain].oldestLastAccessed = lastAccessed;
    }
  }

  const domains = Object.values(byDomain)
    .map((entry) => ({
      domain: entry.domain,
      count: entry.count,
      oldestDays: Math.max(1, Math.floor((Date.now() - entry.oldestLastAccessed) / 86400000)),
      tabIds: entry.tabIds,
    }))
    .sort((a, b) => b.count - a.count);

  return {
    staleDays: days,
    domains,
    totalStale: domains.reduce((sum, entry) => sum + entry.count, 0),
  };
}

async function closeStaleTabs({ domain, staleDays }) {
  const snapshot = await collectStaleTabs(staleDays);
  let tabIds = [];
  if (domain) {
    const normalized = TabPulseStore.normalizeDomain(domain);
    const entry = snapshot.domains.find((item) => item.domain === normalized);
    tabIds = entry ? entry.tabIds : [];
  } else {
    tabIds = snapshot.domains.flatMap((entry) => entry.tabIds);
  }
  if (tabIds.length > 0) {
    await chrome.tabs.remove(tabIds);
  }
  return { ok: true, closed: tabIds.length };
}

function getCurrentSessionSnapshot() {
  const now = Date.now();
  let liveFocusedMs = 0;
  let liveActiveMs = 0;
  if (focusedSegmentStartedAt !== null) {
    liveFocusedMs = Math.max(0, now - focusedSegmentStartedAt);
  }
  if (activeSegmentStartedAt !== null) {
    liveActiveMs = Math.max(0, now - activeSegmentStartedAt);
  }
  return {
    domain: activeDomain,
    windowFocused: activeWindowFocused,
    userIdle,
    isFocusedTracking: isFocusedTracking(),
    isActiveTracking: isActiveTracking(),
    liveFocusedMs,
    liveActiveMs,
  };
}

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (!message || !message.type) return false;

  if (message.type === 'getCurrentSession') {
    sendResponse(getCurrentSessionSnapshot());
    return false;
  }

  if (message.type === 'getTabBudgetStatus') {
    getTabBudgetStatus().then(sendResponse);
    return true;
  }

  if (message.type === 'closeDomainTabs') {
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
  }

  if (message.type === 'getStaleTabs') {
    (async () => {
      const data = await TabPulseStore.getAllData();
      const staleDays = message.staleDays || TabPulseStore.getStaleTabDays(data);
      sendResponse(await collectStaleTabs(staleDays));
    })();
    return true;
  }

  if (message.type === 'closeStaleTabs') {
    (async () => {
      const data = await TabPulseStore.getAllData();
      const staleDays = message.staleDays || TabPulseStore.getStaleTabDays(data);
      sendResponse(await closeStaleTabs({
        domain: message.domain,
        staleDays,
      }));
    })();
    return true;
  }

  return false;
});

chrome.storage.onChanged.addListener(async (changes, areaName) => {
  if (areaName !== 'local' || !changes[TabPulseStore.STORAGE_KEY]) return;
  const data = TabPulseStore.normalizeData(changes[TabPulseStore.STORAGE_KEY].newValue);
  const nextThreshold = TabPulseStore.getIdleThresholdSeconds(data);
  if (nextThreshold !== idleThresholdSeconds) {
    await flushActiveSegmentOnly();
    await applyIdleThreshold(nextThreshold);
    startSegmentsIfNeeded();
  }
  if (activeDomain && TabPulseStore.isDomainExcluded(data, activeDomain)) {
    await flushSegments();
    activeDomain = null;
  }
  await updateBadgeFromData(data);
});

chrome.windows.onFocusChanged.addListener(async (windowId) => {
  if (windowId === chrome.windows.WINDOW_ID_NONE) {
    activeWindowFocused = false;
    await reconcileSegments();
    return;
  }
  activeWindowFocused = true;
  try {
    const win = await chrome.windows.get(windowId, { populate: false });
    if (win.incognito) {
      activeWindowFocused = false;
      await flushSegments();
      activeTabId = null;
      activeDomain = null;
      return;
    }
    if (win.focused) {
      const [tab] = await chrome.tabs.query({ active: true, windowId });
      if (tab) await setActiveTabFromId(tab.id);
      else await reconcileSegments();
    }
  } catch (e) {
    await reconcileSegments();
  }
});

chrome.idle.onStateChanged.addListener(async (state) => {
  if (idleThresholdSeconds === 0) {
    userIdle = false;
    return;
  }
  const wasIdle = userIdle;
  userIdle = state !== 'active';
  if (wasIdle === userIdle) return;
  if (userIdle) {
    await flushActiveSegmentOnly();
  } else {
    startSegmentsIfNeeded();
  }
});

chrome.alarms.create('tabpulse-heartbeat', { periodInMinutes: 0.5 });
chrome.alarms.onAlarm.addListener(async (alarm) => {
  if (alarm.name === 'tabpulse-heartbeat') {
    await reconcileSegments();
  }
});

(async function init() {
  try {
    await loadIdleThreshold();
    if (idleThresholdSeconds > 0) {
      try {
        const state = await chrome.idle.queryState(Math.max(15, idleThresholdSeconds));
        userIdle = state !== 'active';
      } catch (e) {
        userIdle = false;
      }
    }
    const [tab] = await chrome.tabs.query({
      active: true,
      lastFocusedWindow: true,
    });
    if (tab && !tab.incognito) {
      activeTabId = tab.id;
      activeDomain = TabPulseStore.extractDomain(tab.url || '');
      // Resume mid-session without counting a fresh visit after worker restart.
      if (activeDomain) lastVisitDomain = activeDomain;
    }
    const win = await chrome.windows.getLastFocused();
    activeWindowFocused = !!(win && win.focused && !win.incognito);
    startSegmentsIfNeeded();
    await refreshConcurrentCount();
    await updateBadge();
  } catch (e) {
    // no windows open yet
  }
})();