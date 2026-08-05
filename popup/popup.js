/**
 * popup.js — today's snapshot with view modes, live session, week insights.
 */

// Published Chrome Web Store listing (not chrome.runtime.id — that differs for
// load-unpacked builds and omits the name slug, which breaks the reviews page).
const CHROME_WEB_STORE_REVIEWS_URL =
  'https://chromewebstore.google.com/detail/tab-pulse-%E2%80%94-tab-site-acti/kbkagnfeadfboconlhmnmbffcaecdcgl/reviews';

function applyViewMode(mode) {
  const root = document.getElementById('popupRoot');
  root.dataset.viewMode = mode;

  const ringsBlock = document.getElementById('ringsBlock');
  const timeHero = document.getElementById('timeHero');
  const statRow = document.getElementById('statRow');
  const insightStrip = document.getElementById('insightStrip');
  const staleHint = document.getElementById('staleHint');
  const sessionLine = document.getElementById('sessionLine');

  const showRings = mode === 'tabs';
  const showTimeHero = mode === 'time' || mode === 'minimal';
  const showStats = mode === 'tabs' || mode === 'time';
  const showInsights = mode === 'time';
  const showStale = mode === 'time' || mode === 'tabs';
  const showSession = mode === 'time' || mode === 'minimal';

  ringsBlock.hidden = !showRings;
  timeHero.hidden = !showTimeHero;
  statRow.hidden = !showStats;
  if (!showInsights) insightStrip.hidden = true;
  if (!showStale) staleHint.hidden = true;
  if (!showSession) sessionLine.hidden = true;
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

async function init() {
  const data = await TabPulseStore.getAllData();
  const viewMode = TabPulseStore.getViewMode(data);
  const staleDays = TabPulseStore.getStaleTabDays(data);
  const key = TabPulseStore.todayKey();
  const day = data.days[key] || TabPulseStore.emptyDay();

  applyViewMode(viewMode);

  document.getElementById('todayTabCount').textContent = day.tabsOpened;
  document.getElementById('statMaxConcurrent').textContent = day.maxConcurrent || 0;

  const sites = Object.entries(day.sites || {}).map(([domain, stats]) => ({
    domain,
    ...TabPulseStore.ensureSiteStats(stats),
  }));
  document.getElementById('statSitesVisited').textContent = sites.length;

  const totalFocusedMs = TabPulseUI.sumFocusedMs(sites);
  const totalActiveMs = TabPulseUI.sumActiveMs(sites);
  const activeText = TabPulseFormat.formatDuration(totalActiveMs);

  const activeEl = document.getElementById('statActiveTime');
  activeEl.textContent = activeText;
  activeEl.title = TabPulseFormat.focusedTimeTitle(totalFocusedMs);

  document.getElementById('timeHeroTotal').textContent = activeText;
  document.getElementById('timeHeroTotal').title = TabPulseFormat.focusedTimeTitle(totalFocusedMs);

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

  const session = await fetchCurrentSession();
  renderSessionLine(session);

  if (viewMode === 'time' || viewMode === 'tabs') {
    const staleSnapshot = await fetchStaleTabs(staleDays);
    renderStaleHint(staleSnapshot, staleDays);
  }

  renderReviewPrompt(data);

  document.getElementById('openDashboard').addEventListener('click', openDashboard);
  document.getElementById('openDashboardFooter').addEventListener('click', openDashboard);
  document.getElementById('staleHint').addEventListener('click', openStaleDashboard);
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

init();
