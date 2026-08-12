/**
 * popup.js — today's snapshot with view modes, live session, week insights,
 * and optional Tab Budget meter.
 */

// Published Chrome Web Store listing (not chrome.runtime.id — that differs for
// load-unpacked builds and omits the name slug, which breaks the reviews page).
const CHROME_WEB_STORE_REVIEWS_URL =
  'https://chromewebstore.google.com/detail/tab-pulse-%E2%80%94-tab-site-acti/kbkagnfeadfboconlhmnmbffcaecdcgl/reviews';

/** Stored day totals; live session segments are added on top for display accuracy. */
let baseActiveMs = 0;
let baseFocusedMs = 0;
let liveTickTimer = null;

function applyViewMode(mode) {
  const root = document.getElementById('popupRoot');
  root.dataset.viewMode = mode;

  const ringsBlock = document.getElementById('ringsBlock');
  const timeHero = document.getElementById('timeHero');
  const statRow = document.getElementById('statRow');
  const insightStrip = document.getElementById('insightStrip');
  const staleHint = document.getElementById('staleHint');
  const sessionLine = document.getElementById('sessionLine');
  const budgetBar = document.getElementById('budgetBar');

  const showRings = mode === 'tabs';
  const showTimeHero = mode === 'time' || mode === 'minimal';
  const showStats = mode === 'tabs' || mode === 'time';
  const showInsights = mode === 'time';
  const showStale = mode === 'time' || mode === 'tabs';
  const showSession = mode === 'time' || mode === 'minimal';
  // Budget is glanceable in every mode when enabled (renderBudgetBar sets hidden).
  const showBudget = true;

  ringsBlock.hidden = !showRings;
  timeHero.hidden = !showTimeHero;
  statRow.hidden = !showStats;
  if (!showInsights) insightStrip.hidden = true;
  if (!showStale) staleHint.hidden = true;
  if (!showSession) sessionLine.hidden = true;
  if (!showBudget) budgetBar.hidden = true;
}

function renderInsightStrip(comparison) {
  const strip = document.getElementById('insightStrip');
  const lines = TabPulseInsights.popupInsightLines(comparison);
  strip.innerHTML = lines
    .map((line) => `<div class="insight-strip__line">${TabPulseUI.escapeHtml(line)}</div>`)
    .join('');
  strip.hidden = false;
}

function renderStaleHint(snapshot, staleDays) {
  const hint = document.getElementById('staleHint');
  if (!snapshot.totalStale) {
    hint.hidden = true;
    return;
  }
  const label = snapshot.totalStale === 1
    ? `1 tab not opened in ${staleDays}+ days`
    : `${snapshot.totalStale} tabs not opened in ${staleDays}+ days`;
  hint.textContent = `${label} · Review in dashboard`;
  hint.hidden = false;
}

function fetchStaleTabs(staleDays) {
  return new Promise((resolve) => {
    chrome.runtime.sendMessage({ type: 'getStaleTabs', staleDays }, (response) => {
      if (chrome.runtime.lastError) {
        resolve({ totalStale: 0, domains: [] });
        return;
      }
      resolve(response || { totalStale: 0, domains: [] });
    });
  });
}

function fetchCurrentSession() {
  return new Promise((resolve) => {
    chrome.runtime.sendMessage({ type: 'getCurrentSession' }, (response) => {
      if (chrome.runtime.lastError) {
        resolve(null);
        return;
      }
      resolve(response || null);
    });
  });
}

function fetchTabBudgetStatus() {
  return new Promise((resolve) => {
    chrome.runtime.sendMessage({ type: 'getTabBudgetStatus' }, (response) => {
      if (chrome.runtime.lastError) {
        resolve(null);
        return;
      }
      resolve(response || null);
    });
  });
}

function renderSessionLine(session) {
  const line = document.getElementById('sessionLine');
  const text = document.getElementById('sessionLineText');
  const root = document.getElementById('popupRoot');
  const mode = root.dataset.viewMode;
  if (mode === 'tabs') {
    line.hidden = true;
    return;
  }

  if (!session || !session.domain || !session.windowFocused) {
    line.hidden = true;
    return;
  }

  const domain = session.domain;
  let label;
  if (session.isActiveTracking || (session.liveActiveMs || 0) > 0) {
    label = `${domain} · ${TabPulseFormat.formatDuration(session.liveActiveMs || 0)} active`;
  } else if (session.isFocusedTracking || (session.liveFocusedMs || 0) > 0) {
    label = `${domain} · ${TabPulseFormat.formatDuration(session.liveFocusedMs || 0)} in front`;
  } else {
    line.hidden = true;
    return;
  }

  text.textContent = label;
  line.hidden = false;
}

function applyLiveTotals(session) {
  const liveActive = session ? session.liveActiveMs || 0 : 0;
  const liveFocused = session ? session.liveFocusedMs || 0 : 0;
  const totalActiveMs = baseActiveMs + liveActive;
  const totalFocusedMs = baseFocusedMs + liveFocused;
  const activeText = TabPulseFormat.formatDuration(totalActiveMs);

  const activeEl = document.getElementById('statActiveTime');
  activeEl.textContent = activeText;
  activeEl.title = TabPulseFormat.focusedTimeTitle(totalFocusedMs);

  document.getElementById('timeHeroTotal').textContent = activeText;
  document.getElementById('timeHeroTotal').title =
    TabPulseFormat.focusedTimeTitle(totalFocusedMs);
}

function renderBudgetBar(status) {
  const bar = document.getElementById('budgetBar');
  if (!status || !status.enabled) {
    bar.hidden = true;
    return;
  }

  const open = status.open || 0;
  const limit = status.limit || TabPulseStore.DEFAULT_TAB_BUDGET_LIMIT;
  const pct = Math.min(100, Math.round((open / Math.max(limit, 1)) * 100));

  bar.hidden = false;
  bar.classList.toggle('is-near', !!status.near);
  bar.classList.toggle('is-over', !!status.over);

  document.getElementById('budgetCount').textContent = `${open} / ${limit}`;
  document.getElementById('budgetFill').style.width = `${Math.max(pct, open > 0 ? 4 : 0)}%`;

  const hint = document.getElementById('budgetHint');
  if (status.over) {
    const overBy = open - limit;
    hint.textContent = overBy === 1
      ? '1 tab over budget — close a few to free headspace.'
      : `${overBy} tabs over budget — close a few to free headspace.`;
  } else if (status.near) {
    const left = status.remaining;
    hint.textContent = left === 1
      ? '1 tab left before you hit your budget.'
      : `${left} tabs left before you hit your budget.`;
  } else {
    hint.textContent = 'Toolbar badge shows open tabs vs your limit.';
  }
}

function renderReviewPrompt(data) {
  const prompt = document.getElementById('reviewPrompt');
  if (!TabPulseStore.shouldShowReviewPrompt(data)) {
    prompt.hidden = true;
    return;
  }
  const link = document.getElementById('reviewPromptLink');
  link.href = CHROME_WEB_STORE_REVIEWS_URL;
  prompt.hidden = false;
}

async function dismissReviewPrompt() {
  const data = await TabPulseStore.getAllData();
  data.settings.reviewPromptDismissed = true;
  await TabPulseStore.setAllData(data);
  document.getElementById('reviewPrompt').hidden = true;
}

async function refreshLiveUi() {
  const session = await fetchCurrentSession();
  renderSessionLine(session);
  applyLiveTotals(session);
  const budget = await fetchTabBudgetStatus();
  renderBudgetBar(budget);
}

async function init() {
  const data = await TabPulseStore.getAllData();
  const viewMode = TabPulseStore.getViewMode(data);
  const staleDays = TabPulseStore.getStaleTabDays(data);
  const key = TabPulseStore.todayKey();
  const day = data.days[key] || TabPulseStore.emptyDay();
  const excluded = new Set(data.settings.excludedDomains || []);

  applyViewMode(viewMode);

  document.getElementById('todayTabCount').textContent = day.tabsOpened;
  document.getElementById('statMaxConcurrent').textContent = day.maxConcurrent || 0;

  const sites = Object.entries(day.sites || {})
    .filter(([domain]) => !excluded.has(domain))
    .map(([domain, stats]) => ({
      domain,
      ...TabPulseStore.ensureSiteStats(stats),
    }));
  document.getElementById('statSitesVisited').textContent = sites.length;

  baseFocusedMs = TabPulseUI.sumFocusedMs(sites);
  baseActiveMs = TabPulseUI.sumActiveMs(sites);

  if (viewMode === 'tabs') {
    TabPulseUI.renderRingsChart(
      document.getElementById('ringsChart'),
      day.hourly || new Array(24).fill(0),
    );
  }

  if (viewMode === 'time') {
    renderInsightStrip(TabPulseInsights.weekOverWeek(data));
  }

  const siteLimit = viewMode === 'minimal' ? 3 : 6;
  document.getElementById('topSitesLabel').textContent = 'Top sites today';

  const list = document.getElementById('topSitesList');
  const emptyState = document.getElementById('emptyState');
  TabPulseUI.renderTopSitesList(list, sites, {
    limit: siteLimit,
    sortBy: 'activeMs',
    showActions: viewMode !== 'minimal',
    emptyState,
    formatDuration: TabPulseFormat.formatDuration,
    focusedTimeTitle: TabPulseFormat.focusedTimeTitle,
  });

  await refreshLiveUi();

  if (viewMode === 'time' || viewMode === 'tabs') {
    const staleSnapshot = await fetchStaleTabs(staleDays);
    renderStaleHint(staleSnapshot, staleDays);
  }

  renderReviewPrompt(data);

  // Tick live session + budget while the popup is open (closed with the popup).
  liveTickTimer = setInterval(refreshLiveUi, 1000);

  document.getElementById('openDashboard').addEventListener('click', openDashboard);
  document.getElementById('openDashboardFooter').addEventListener('click', openDashboard);
  document.getElementById('staleHint').addEventListener('click', openStaleDashboard);
  document.getElementById('budgetBar').addEventListener('click', openBudgetSettings);
  document.getElementById('reviewPromptDismiss').addEventListener('click', dismissReviewPrompt);

  list.addEventListener('click', (e) => {
    const domain = e.target.dataset.domain;
    if (!domain) return;
    chrome.runtime.sendMessage({ type: 'closeDomainTabs', domain }, () => {
      window.close();
    });
  });
}

function openDashboard() {
  chrome.tabs.create({
    url: chrome.runtime.getURL('dashboard/dashboard.html?range=day&from=popup'),
  });
}

function openStaleDashboard() {
  chrome.tabs.create({
    url: chrome.runtime.getURL('dashboard/dashboard.html?range=day#stale'),
  });
}

function openBudgetSettings() {
  chrome.tabs.create({
    url: chrome.runtime.getURL('dashboard/dashboard.html?range=day#settings'),
  });
}

init();
