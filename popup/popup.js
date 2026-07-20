/**
 * popup.js — today's snapshot with view modes, week insights, and stale-tab hint.
 */

function applyViewMode(mode) {
  const root = document.getElementById('popupRoot');
  root.dataset.viewMode = mode;

  const ringsBlock = document.getElementById('ringsBlock');
  const timeHero = document.getElementById('timeHero');
  const statRow = document.getElementById('statRow');
  const insightStrip = document.getElementById('insightStrip');
  const staleHint = document.getElementById('staleHint');

  const showRings = mode === 'tabs';
  const showTimeHero = mode === 'time' || mode === 'minimal';
  const showStats = mode === 'tabs' || mode === 'time';
  const showInsights = mode === 'time';
  const showStale = mode === 'time' || mode === 'tabs';

  ringsBlock.hidden = !showRings;
  timeHero.hidden = !showTimeHero;
  statRow.hidden = !showStats;
  if (!showInsights) insightStrip.hidden = true;
  if (!showStale) staleHint.hidden = true;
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
  const focusedText = TabPulseFormat.formatDuration(totalFocusedMs);

  const focusedEl = document.getElementById('statFocusedTime');
  focusedEl.textContent = focusedText;
  focusedEl.title = TabPulseFormat.activeTimeTitle(totalActiveMs);

  document.getElementById('timeHeroTotal').textContent = focusedText;
  document.getElementById('timeHeroTotal').title = TabPulseFormat.activeTimeTitle(totalActiveMs);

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
  document.getElementById('topSitesLabel').textContent =
    viewMode === 'minimal' ? 'Top sites today' : 'Top sites today';

  const list = document.getElementById('topSitesList');
  const emptyState = document.getElementById('emptyState');
  TabPulseUI.renderTopSitesList(list, sites, {
    limit: siteLimit,
    sortBy: 'focusedMs',
    showActions: viewMode !== 'minimal',
    emptyState,
    formatDuration: TabPulseFormat.formatDuration,
    activeTimeTitle: TabPulseFormat.activeTimeTitle,
  });

  if (viewMode === 'time' || viewMode === 'tabs') {
    const staleSnapshot = await fetchStaleTabs(staleDays);
    renderStaleHint(staleSnapshot, staleDays);
  }

  document.getElementById('openDashboard').addEventListener('click', openDashboard);
  document.getElementById('openDashboardFooter').addEventListener('click', openDashboard);
  document.getElementById('staleHint').addEventListener('click', openStaleDashboard);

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