/**
 * dashboard.js — full stats view with popup continuity, dual time metrics,
 * and range-based analytics.
 */

let currentRange = 'day';
let currentSort = 'activeMs';
let cachedData = null;

const RANGE_LABELS = {
  day: 'tabs today',
  week: 'tabs this week',
  month: 'tabs this month',
  custom: 'tabs in range',
};

const CATEGORY_RULES = [
  {
    name: 'Social',
    match: ['facebook.com', 'instagram.com', 'x.com', 'twitter.com', 'linkedin.com', 'reddit.com', 'tiktok.com', 'threads.net', 'snapchat.com'],
  },
  {
    name: 'Productive',
    match: ['docs.google.com', 'drive.google.com', 'calendar.google.com', 'notion.so', 'slack.com', 'app.slack.com', 'trello.com', 'asana.com', 'figma.com', 'canva.com', 'linear.app'],
  },
  {
    name: 'Dev',
    match: ['github.com', 'gitlab.com', 'stackoverflow.com', 'developer.mozilla.org', 'developer.chrome.com', 'npmjs.com', 'vercel.com', 'localhost'],
  },
  {
    name: 'Entertainment',
    match: ['youtube.com', 'netflix.com', 'primevideo.com', 'hotstar.com', 'spotify.com', 'twitch.tv', 'disneyplus.com'],
  },
  {
    name: 'Shopping',
    match: ['amazon.', 'flipkart.com', 'ebay.', 'etsy.com', 'myntra.com', 'shopify.com'],
  },
  {
    name: 'News',
    match: ['news.', 'nytimes.com', 'bbc.', 'cnn.com', 'theguardian.com', 'reuters.com', 'bloomberg.com', 'medium.com'],
  },
  {
    name: 'Finance',
    match: ['bank', 'paypal.com', 'stripe.com', 'wise.com', 'coinbase.com', 'zerodha.com', 'groww.in', 'tradingview.com'],
  },
];

function getRangeKeys(range) {
  const today = new Date();
  if (range === 'day') {
    return TabPulseStore.dateRangeKeys(today, today);
  }
  if (range === 'week') {
    const start = TabPulseStore.startOfWeek(today);
    return TabPulseStore.dateRangeKeys(start, today);
  }
  if (range === 'month') {
    const start = TabPulseStore.startOfMonth(today);
    return TabPulseStore.dateRangeKeys(start, today);
  }
  return null;
}

function getSelectedRangeKeys() {
  if (currentRange === 'custom') {
    const from = document.getElementById('customFrom').value;
    const to = document.getElementById('customTo').value;
    if (!from || !to) return null;
    // Parse YYYY-MM-DD as local calendar dates (not UTC midnight).
    const start = TabPulseStore.parseLocalDateInput(from);
    const end = TabPulseStore.parseLocalDateInput(to);
    if (!start || !end) return null;
    if (end < start) return TabPulseStore.dateRangeKeys(end, start);
    return TabPulseStore.dateRangeKeys(start, end);
  }
  return getRangeKeys(currentRange);
}

function shortDateLabel(key) {
  const [y, m, d] = key.split('-').map(Number);
  const date = new Date(y, m - 1, d);
  return date.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
}

function sitesFromSummary(summary) {
  return Object.entries(summary.sites || {}).map(([domain, stats]) => ({
    domain,
    ...TabPulseStore.ensureSiteStats(stats),
  }));
}

function sumSiteField(summary, field) {
  return Object.values(summary.sites || {}).reduce(
    (sum, site) => sum + (TabPulseStore.ensureSiteStats(site)[field] || 0),
    0,
  );
}

function applyViewMode(mode) {
  const root = document.getElementById('dashboardRoot');
  root.dataset.viewMode = mode;

  const analytics = document.getElementById('analyticsSection');
  const weekPanel = document.getElementById('weekPanel');
  const activeTrendPanel = document.getElementById('activeTrendPanel');
  const insightRow = document.getElementById('insightRow');
  const ringsWrap = document.getElementById('heroRingsWrap');
  const timeWrap = document.getElementById('heroTimeWrap');
  const heroStats = document.querySelector('.pulse-hero__stats');

  analytics.hidden = mode === 'minimal';
  weekPanel.hidden = mode === 'minimal';
  activeTrendPanel.hidden = mode === 'minimal';
  insightRow.hidden = mode === 'minimal';

  if (mode === 'time') {
    ringsWrap.hidden = true;
    timeWrap.hidden = false;
    heroStats.hidden = false;
  } else if (mode === 'tabs') {
    ringsWrap.hidden = false;
    timeWrap.hidden = true;
    heroStats.hidden = false;
  } else {
    ringsWrap.hidden = true;
    timeWrap.hidden = false;
    heroStats.hidden = true;
  }
}

function fetchStaleTabs(staleDays) {
  return new Promise((resolve) => {
    chrome.runtime.sendMessage({ type: 'getStaleTabs', staleDays }, (response) => {
      if (chrome.runtime.lastError) {
        resolve({ totalStale: 0, domains: [], staleDays });
        return;
      }
      resolve(response || { totalStale: 0, domains: [], staleDays });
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

async function loadAndRender() {
  cachedData = cachedData || (await TabPulseStore.getAllData());
  const data = cachedData;
  const viewMode = TabPulseStore.getViewMode(data);
  const staleDays = TabPulseStore.getStaleTabDays(data);

  applyViewMode(viewMode);

  const keys = getSelectedRangeKeys();
  if (!keys) return;

  const summary = TabPulseStore.aggregate(data, keys);
  const session = await fetchCurrentSession();
  // Include the open segment so "today" active time matches the popup live line.
  if (session) {
    const liveDomain = session.domain;
    if (
      liveDomain &&
      !TabPulseStore.isDomainExcluded(data, liveDomain) &&
      keys.includes(TabPulseStore.todayKey())
    ) {
      if (!summary.sites[liveDomain]) {
        summary.sites[liveDomain] = TabPulseStore.emptySiteStats();
      }
      summary.sites[liveDomain].activeMs += session.liveActiveMs || 0;
      summary.sites[liveDomain].focusedMs += session.liveFocusedMs || 0;
    }
  }

  renderHero(summary, keys.length, viewMode);
  renderSidebar(summary, viewMode);
  renderWeekInsights(data);
  renderActiveTrend(data, session);
  renderKPIs(summary, keys.length);
  renderInsights(summary, keys.length, data);
  renderBarChart(summary);
  renderCategoryChart(summary);
  renderHourChart(summary);
  renderSiteTable(summary);
  await renderBudgetPanel();
  await renderStalePanel(staleDays);
  renderExclusions(data);
  renderSettings(data);
}

const TIME_LABELS = {
  day: 'active time today',
  week: 'active time this week',
  month: 'active time this month',
  custom: 'active time in range',
};

function renderHero(summary, numDays, viewMode) {
  if (viewMode === 'tabs') {
    TabPulseUI.renderRingsChart(
      document.getElementById('heroRingsChart'),
      summary.hourly || new Array(24).fill(0),
    );
  }

  document.getElementById('heroTabCount').textContent = summary.tabsOpened;
  document.getElementById('heroTabLabel').textContent =
    RANGE_LABELS[currentRange] || 'tabs in range';
  document.getElementById('heroPeak').textContent = summary.maxConcurrent;
  document.getElementById('heroSites').textContent = Object.keys(summary.sites).length;

  const totalFocusedMs = sumSiteField(summary, 'focusedMs');
  const totalActiveMs = sumSiteField(summary, 'activeMs');

  const activeEl = document.getElementById('heroActiveTime');
  activeEl.textContent = TabPulseFormat.formatDurationShort(totalActiveMs);
  activeEl.title = 'Time with recent keyboard or mouse input while the tab is in front';

  const focusedEl = document.getElementById('heroFocusedTime');
  focusedEl.textContent = TabPulseFormat.formatDurationShort(totalFocusedMs);
  focusedEl.title = TabPulseFormat.focusedTimeTitle(totalFocusedMs);

  const heroTimeTotal = document.getElementById('heroTimeTotal');
  heroTimeTotal.textContent = TabPulseFormat.formatDurationShort(totalActiveMs);
  heroTimeTotal.title = TabPulseFormat.focusedTimeTitle(totalFocusedMs);
  document.getElementById('heroTimeLabel').textContent =
    TIME_LABELS[currentRange] || 'active time in range';

  document.getElementById('sidebarTitle').textContent =
    currentRange === 'day' ? 'Your pulse' : 'Top sites in range';
}

function renderSidebar(summary, viewMode) {
  const sites = sitesFromSummary(summary);
  const list = document.getElementById('sidebarSitesList');
  const emptyState = document.getElementById('sidebarEmptyState');
  TabPulseUI.renderTopSitesList(list, sites, {
    limit: viewMode === 'minimal' ? 3 : 6,
    sortBy: 'activeMs',
    showActions: false,
    emptyState,
    formatDuration: TabPulseFormat.formatDuration,
    focusedTimeTitle: TabPulseFormat.focusedTimeTitle,
  });
}

function last7DayKeys(referenceDate = new Date()) {
  const end = new Date(
    referenceDate.getFullYear(),
    referenceDate.getMonth(),
    referenceDate.getDate(),
  );
  const start = new Date(end);
  start.setDate(start.getDate() - 6);
  return TabPulseStore.dateRangeKeys(start, end);
}

function renderActiveTrend(data, session = null) {
  const svg = document.getElementById('activeTrendChart');
  if (!svg) return;
  const ns = 'http://www.w3.org/2000/svg';
  svg.innerHTML = '';

  const today = TabPulseStore.todayKey();
  const liveDomain = session && session.domain;
  const liveActive =
    liveDomain && !TabPulseStore.isDomainExcluded(data, liveDomain)
      ? session.liveActiveMs || 0
      : 0;

  const keys = last7DayKeys();
  const days = keys.map((key) => {
    const summary = TabPulseStore.aggregate(data, [key]);
    let activeMs = sumSiteField(summary, 'activeMs');
    if (key === today) activeMs += liveActive;
    return {
      date: key,
      activeMs,
    };
  });

  const width = 760;
  const height = 220;
  const padding = { top: 16, bottom: 24, left: 10, right: 10 };
  const plotW = width - padding.left - padding.right;
  const plotH = height - padding.top - padding.bottom;
  const max = Math.max(1, ...days.map((d) => d.activeMs));

  const n = days.length;
  const gap = 10;
  const rawBarW = (plotW - gap * (n - 1)) / n;
  const barW = Math.max(12, Math.min(rawBarW, 64));
  const groupW = barW * n + gap * Math.max(0, n - 1);
  const startX = padding.left + Math.max(0, (plotW - groupW) / 2);

  days.forEach((d, i) => {
    const x = startX + i * (barW + gap);
    const barH = (d.activeMs / max) * plotH;

    const track = document.createElementNS(ns, 'rect');
    track.setAttribute('x', x);
    track.setAttribute('y', padding.top);
    track.setAttribute('width', barW);
    track.setAttribute('height', plotH);
    track.setAttribute('class', 'bar-track');
    track.setAttribute('rx', 2);
    svg.appendChild(track);

    const bar = document.createElementNS(ns, 'rect');
    bar.setAttribute('x', x);
    bar.setAttribute('y', padding.top + plotH - barH);
    bar.setAttribute('width', barW);
    bar.setAttribute('height', Math.max(barH, d.activeMs > 0 ? 2 : 0));
    bar.setAttribute('class', 'bar');
    bar.setAttribute('rx', 2);
    const title = document.createElementNS(ns, 'title');
    title.textContent = `${shortDateLabel(d.date)}: ${TabPulseFormat.formatDuration(d.activeMs)} active`;
    bar.appendChild(title);
    svg.appendChild(bar);

    if (d.activeMs > 0) {
      const valueLabel = document.createElementNS(ns, 'text');
      valueLabel.setAttribute('x', x + barW / 2);
      valueLabel.setAttribute('y', Math.max(14, padding.top + plotH - barH - 6));
      valueLabel.setAttribute('class', 'bar-value-label');
      valueLabel.textContent = TabPulseFormat.formatDurationShort(d.activeMs);
      svg.appendChild(valueLabel);
    }

    const label = document.createElementNS(ns, 'text');
    label.setAttribute('x', x + barW / 2);
    label.setAttribute('y', height - 6);
    label.setAttribute('class', 'axis-label');
    label.textContent = shortDateLabel(d.date);
    svg.appendChild(label);
  });
}

function renderWeekInsights(data) {
  const container = document.getElementById('weekInsightBody');
  const comparison = TabPulseInsights.weekOverWeek(data, { topN: 5 });

  if (!comparison.hasLastWeekData) {
    container.innerHTML =
      '<div class="empty-inline">Week comparisons appear after you have data from the previous 7 days.</div>';
    return;
  }

  const summaryLine = comparison.totalDelta === 0
    ? 'Active time is flat vs last week.'
    : `Active time: ${TabPulseInsights.formatDelta(comparison.totalDelta)} vs last week (${TabPulseFormat.formatDuration(comparison.thisWeekTotal)} this week · ${TabPulseFormat.formatDuration(comparison.lastWeekTotal)} last week)`;

  const rows = comparison.topMovers.map((mover) => {
    const deltaClass = mover.delta > 0 ? 'is-up' : mover.delta < 0 ? 'is-down' : '';
    return `
      <div class="week-row">
        <span class="week-row__domain">${TabPulseUI.escapeHtml(mover.domain)}</span>
        <span class="week-row__values">
          <span>${TabPulseFormat.formatDuration(mover.thisMs)}</span>
          <span class="week-row__delta ${deltaClass}">${TabPulseInsights.formatDelta(mover.delta)}</span>
        </span>
      </div>`;
  }).join('');

  container.innerHTML = `
    <p class="week-summary">${TabPulseUI.escapeHtml(summaryLine)}</p>
    <div class="week-rows">${rows || '<div class="empty-inline">No site changes vs last week.</div>'}</div>`;
}

async function renderStalePanel(staleDays) {
  const snapshot = await fetchStaleTabs(staleDays);
  const body = document.getElementById('stalePanelBody');
  const meta = document.getElementById('stalePanelMeta');
  const closeAllBtn = document.getElementById('closeAllStaleBtn');

  meta.textContent = `Not opened in ${snapshot.staleDays}+ days`;

  if (!snapshot.totalStale) {
    body.innerHTML = '<div class="empty-inline">No stale tabs right now — nice and tidy.</div>';
    closeAllBtn.hidden = true;
    return;
  }

  body.innerHTML = snapshot.domains
    .map((entry) => {
      const domain = TabPulseUI.escapeHtml(entry.domain);
      const tabLabel = entry.count === 1 ? '1 tab' : `${entry.count} tabs`;
      return `
        <div class="stale-row">
          <div class="stale-row__info">
            <span class="stale-row__domain">${domain}</span>
            <span class="stale-row__meta">${tabLabel} · oldest ${entry.oldestDays}d</span>
          </div>
          <button class="row-action" data-action="close-stale-domain" data-domain="${domain}">Close stale</button>
        </div>`;
    })
    .join('');

  closeAllBtn.hidden = false;
  closeAllBtn.textContent = `Close all ${snapshot.totalStale} stale tabs`;
}

/**
 * Match category patterns accurately.
 * - "amazon." matches amazon.com / smile.amazon.com / amazon.co.uk
 * - "github.com" matches github.com and subdomains
 * - bare tokens like "bank" still use substring match
 */
function domainMatchesPattern(domain, pattern) {
  const d = (domain || '').toLowerCase();
  const p = (pattern || '').toLowerCase();
  if (!d || !p) return false;

  if (p.endsWith('.')) {
    // Prefix-style brand match: "amazon." → amazon.com, amazon.co.uk, *.amazon.*
    const base = p.slice(0, -1);
    return (
      d === base ||
      d.startsWith(p) ||
      d.includes(`.${base}.`) ||
      d.endsWith(`.${base}`)
    );
  }

  if (p.includes('.')) {
    return d === p || d.endsWith(`.${p}`);
  }

  return d === p || d.includes(p);
}

function categoryForDomain(domain) {
  const normalized = (domain || '').toLowerCase();
  const rule = CATEGORY_RULES.find((category) =>
    category.match.some((pattern) => domainMatchesPattern(normalized, pattern)),
  );
  return rule ? rule.name : 'Other';
}

async function renderBudgetPanel() {
  const panel = document.getElementById('budgetPanel');
  if (!panel) return;

  const status = await fetchTabBudgetStatus();
  if (!status || !status.enabled) {
    panel.hidden = true;
    return;
  }

  const open = status.open || 0;
  const limit = status.limit || TabPulseStore.DEFAULT_TAB_BUDGET_LIMIT;
  const pct = Math.min(100, Math.round((open / Math.max(limit, 1)) * 100));

  panel.hidden = false;
  panel.classList.toggle('is-near', !!status.near);
  panel.classList.toggle('is-over', !!status.over);

  document.getElementById('budgetPanelCount').textContent = `${open} / ${limit}`;
  document.getElementById('budgetPanelFill').style.width =
    `${Math.max(pct, open > 0 ? 4 : 0)}%`;
  document.getElementById('budgetPanelMeta').textContent =
    `${open} open · limit ${limit}`;

  const statusEl = document.getElementById('budgetPanelStatus');
  const copyEl = document.getElementById('budgetPanelCopy');
  if (status.over) {
    statusEl.textContent = 'Over budget';
    copyEl.textContent =
      'You are over your open-tab budget. Close tabs you do not need — nothing is closed automatically.';
  } else if (status.near) {
    statusEl.textContent = 'Near limit';
    copyEl.textContent =
      'Approaching your budget. The toolbar badge turns amber as a gentle nudge.';
  } else {
    statusEl.textContent = 'Within budget';
    copyEl.textContent =
      'The toolbar badge shows open tabs vs your limit. Colors shift as you near or pass it.';
  }
}

function categorySummary(summary) {
  const categories = {};
  Object.entries(summary.sites).forEach(([domain, stats]) => {
    const site = TabPulseStore.ensureSiteStats(stats);
    const name = categoryForDomain(domain);
    if (!categories[name]) {
      categories[name] = {
        name,
        sites: 0,
        visits: 0,
        focusedMs: 0,
        activeMs: 0,
      };
    }
    categories[name].sites += 1;
    categories[name].visits += site.visits || 0;
    categories[name].focusedMs += site.focusedMs || 0;
    categories[name].activeMs += site.activeMs || 0;
  });
  return Object.values(categories).sort((a, b) => {
    const aScore = a.activeMs || a.focusedMs || a.visits;
    const bScore = b.activeMs || b.focusedMs || b.visits;
    return bScore - aScore;
  });
}

function sumTabsForKeys(data, keys) {
  return keys.reduce((sum, key) => {
    const day = data.days[key];
    return sum + (day ? day.tabsOpened || 0 : 0);
  }, 0);
}

function renderInsights(summary, numDays, data) {
  const busiestDay = summary.days.reduce(
    (best, day) => (day.tabsOpened > best.tabsOpened ? day : best),
    { date: '', tabsOpened: 0 },
  );
  const weekdayCounts = new Array(7).fill(0);
  summary.days.forEach((day) => {
    const [y, m, d] = day.date.split('-').map(Number);
    weekdayCounts[new Date(y, m - 1, d).getDay()] += day.tabsOpened || 0;
  });
  const busiestWeekday = weekdayCounts.reduce(
    (best, value, day) => (value > best.value ? { day, value } : best),
    { day: 0, value: 0 },
  );
  const weekdayNames = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  const busiestHour = summary.hourly.reduce(
    (best, value, hour) => (value > best.value ? { hour, value } : best),
    { hour: 0, value: 0 },
  );
  const recordDay = Object.entries(data.days || {}).reduce(
    (best, entry) => {
      const tabsOpened = entry[1].tabsOpened || 0;
      return tabsOpened > best.tabsOpened
        ? { date: entry[0], tabsOpened }
        : best;
    },
    { date: '', tabsOpened: 0 },
  );
  const today = new Date();
  const thisWeekKeys = TabPulseStore.dateRangeKeys(
    new Date(today.getFullYear(), today.getMonth(), today.getDate() - 6),
    today,
  );
  const previousWeekKeys = TabPulseStore.dateRangeKeys(
    new Date(today.getFullYear(), today.getMonth(), today.getDate() - 13),
    new Date(today.getFullYear(), today.getMonth(), today.getDate() - 7),
  );
  const weekDelta = sumTabsForKeys(data, thisWeekKeys) - sumTabsForKeys(data, previousWeekKeys);
  const topSite = TabPulseStore.topSites(summary, 1, 'activeMs')[0];
  const totalActiveMs = sumSiteField(summary, 'activeMs');
  const avgActiveMs = numDays ? totalActiveMs / numDays : 0;
  const insights = [
    {
      label: 'Busiest day',
      value: busiestDay.tabsOpened
        ? `${shortDateLabel(busiestDay.date)} · ${busiestDay.tabsOpened} tabs`
        : 'No tabs yet',
      numeric: false,
    },
    {
      label: 'Busiest hour',
      value: busiestHour.value ? `${busiestHour.hour}:00 · ${busiestHour.value} tabs` : 'No tabs yet',
      numeric: true,
    },
    {
      label: 'Busiest weekday',
      value: busiestWeekday.value
        ? `${weekdayNames[busiestWeekday.day]} · ${busiestWeekday.value} tabs`
        : 'No tabs yet',
      numeric: false,
    },
    {
      label: 'Most active site',
      value: topSite
        ? `${topSite.domain} · ${TabPulseFormat.formatDuration(topSite.activeMs)}`
        : 'No active time yet',
      numeric: false,
    },
    {
      label: 'Avg active / day',
      value: TabPulseFormat.formatDurationShort(avgActiveMs),
      numeric: true,
    },
    {
      label: 'Record day',
      value: recordDay.tabsOpened
        ? `${shortDateLabel(recordDay.date)} · ${recordDay.tabsOpened} tabs`
        : 'No tabs yet',
      numeric: false,
    },
    {
      label: '7-day change',
      value: `${weekDelta >= 0 ? '+' : ''}${weekDelta} tabs`,
      numeric: true,
    },
  ];
  document.getElementById('insightRow').innerHTML = insights
    .map(
      (item) => `
        <div class="insight">
          <div class="insight__label">${TabPulseUI.escapeHtml(item.label)}</div>
          <div class="insight__value${item.numeric ? ' is-num' : ''}" title="${TabPulseUI.escapeHtml(item.value)}">${TabPulseUI.escapeHtml(item.value)}</div>
        </div>`,
    )
    .join('');
}

function renderKPIs(summary, numDays) {
  document.getElementById('kpiTabsOpened').textContent = summary.tabsOpened;
  document.getElementById('kpiPeak').textContent = summary.maxConcurrent;
  document.getElementById('kpiAvgPerDay').textContent = numDays
    ? Math.round(summary.tabsOpened / numDays)
    : 0;
}

function renderBarChart(summary) {
  const svg = document.getElementById('barChart');
  const ns = 'http://www.w3.org/2000/svg';
  svg.innerHTML = '';

  const days = summary.days;
  const width = 760;
  const height = 220;
  const padding = { top: 10, bottom: 24, left: 10, right: 10 };
  const plotW = width - padding.left - padding.right;
  const plotH = height - padding.top - padding.bottom;
  const max = Math.max(1, ...days.map((d) => d.tabsOpened));

  const n = days.length;
  const gap = n > 40 ? 1 : n > 20 ? 3 : 6;
  const rawBarW = (plotW - gap * (n - 1)) / n;
  const barW = Math.max(2, Math.min(rawBarW, n <= 1 ? 42 : n <= 7 ? 54 : 90));
  const groupW = barW * n + gap * Math.max(0, n - 1);
  const startX = padding.left + Math.max(0, (plotW - groupW) / 2);

  days.forEach((d, i) => {
    const x = startX + i * (barW + gap);
    const barH = (d.tabsOpened / max) * plotH;

    if (n > 1) {
      const track = document.createElementNS(ns, 'rect');
      track.setAttribute('x', x);
      track.setAttribute('y', padding.top);
      track.setAttribute('width', barW);
      track.setAttribute('height', plotH);
      track.setAttribute('class', 'bar-track');
      track.setAttribute('rx', 2);
      svg.appendChild(track);
    }

    const bar = document.createElementNS(ns, 'rect');
    bar.setAttribute('x', x);
    bar.setAttribute('y', padding.top + plotH - barH);
    bar.setAttribute('width', barW);
    bar.setAttribute('height', Math.max(barH, d.tabsOpened > 0 ? 2 : 0));
    bar.setAttribute('class', 'bar');
    bar.setAttribute('rx', 2);
    const title = document.createElementNS(ns, 'title');
    title.textContent = `${shortDateLabel(d.date)}: ${d.tabsOpened} tabs`;
    bar.appendChild(title);
    svg.appendChild(bar);

    if (d.tabsOpened > 0) {
      const valueLabel = document.createElementNS(ns, 'text');
      valueLabel.setAttribute('x', x + barW / 2);
      valueLabel.setAttribute('y', Math.max(12, padding.top + plotH - barH - 6));
      valueLabel.setAttribute('class', 'bar-value-label');
      valueLabel.textContent = d.tabsOpened;
      svg.appendChild(valueLabel);
    }

    const labelEvery = Math.max(1, Math.ceil(n / 10));
    if (i % labelEvery === 0 || i === n - 1) {
      const label = document.createElementNS(ns, 'text');
      label.setAttribute('x', x + barW / 2);
      label.setAttribute('y', height - 6);
      label.setAttribute('class', 'axis-label');
      label.textContent = shortDateLabel(d.date);
      svg.appendChild(label);
    }
  });
}

function renderCategoryChart(summary) {
  const container = document.getElementById('categoryChart');
  const categories = categorySummary(summary);
  if (categories.length === 0) {
    container.innerHTML = '<div class="empty-state">No categorized activity for this range yet.</div>';
    return;
  }
  const maxValue = Math.max(
    1,
    ...categories.map((category) => category.activeMs || category.focusedMs || category.visits),
  );
  container.innerHTML = categories
    .map((category) => {
      const value = category.activeMs || category.focusedMs || category.visits;
      const pct = Math.max(4, Math.round((value / maxValue) * 100));
      return `
        <div class="category-row">
          <div class="category-row__head">
            <span class="category-row__name">${TabPulseUI.escapeHtml(category.name)}</span>
            <span class="category-row__meta">
              <span>${category.sites} sites</span>
              <span>${category.visits} visits</span>
              <span>${TabPulseFormat.formatDuration(category.activeMs)} active</span>
            </span>
          </div>
          <div class="category-row__track">
            <div class="category-row__fill" style="width:${pct}%"></div>
          </div>
        </div>`;
    })
    .join('');
}

function renderHourChart(summary) {
  const svg = document.getElementById('hourChart');
  const ns = 'http://www.w3.org/2000/svg';
  svg.innerHTML = '';

  const width = 360;
  const height = 220;
  const padding = { top: 10, bottom: 20, left: 6, right: 6 };
  const plotW = width - padding.left - padding.right;
  const plotH = height - padding.top - padding.bottom;
  const max = Math.max(1, ...summary.hourly);
  const gap = 2;
  const barW = (plotW - gap * 23) / 24;

  summary.hourly.forEach((val, h) => {
    const x = padding.left + h * (barW + gap);
    const barH = (val / max) * plotH;

    const track = document.createElementNS(ns, 'rect');
    track.setAttribute('x', x);
    track.setAttribute('y', padding.top);
    track.setAttribute('width', barW);
    track.setAttribute('height', plotH);
    track.setAttribute('class', 'hour-track');
    track.setAttribute('rx', 1.5);
    svg.appendChild(track);

    const bar = document.createElementNS(ns, 'rect');
    bar.setAttribute('x', x);
    bar.setAttribute('y', padding.top + plotH - barH);
    bar.setAttribute('width', barW);
    bar.setAttribute('height', Math.max(barH, val > 0 ? 1.5 : 0));
    bar.setAttribute('class', 'hour-bar');
    bar.setAttribute('rx', 1.5);
    const title = document.createElementNS(ns, 'title');
    title.textContent = `${h}:00 — ${val} tabs`;
    bar.appendChild(title);
    svg.appendChild(bar);

    if (h % 6 === 0) {
      const label = document.createElementNS(ns, 'text');
      label.setAttribute('x', x + barW / 2);
      label.setAttribute('y', height - 6);
      label.setAttribute('class', 'axis-label');
      label.textContent = `${h}h`;
      svg.appendChild(label);
    }
  });
}

function renderSiteTable(summary) {
  const tbody = document.getElementById('siteTableBody');
  const emptyState = document.getElementById('dashEmptyState');
  const sites = TabPulseStore.topSites(summary, 50, currentSort);

  if (sites.length === 0) {
    tbody.innerHTML = '';
    emptyState.hidden = false;
    return;
  }
  emptyState.hidden = true;

  const maxVal = sites[0][currentSort] || 1;

  tbody.innerHTML = sites
    .map((s) => {
      const pct = Math.max(3, Math.round(((s[currentSort] || 0) / maxVal) * 100));
      const domain = TabPulseUI.escapeHtml(s.domain);
      return `
        <tr>
          <td><span class="favicon-fallback">${TabPulseUI.domainInitial(s.domain)}</span></td>
          <td class="domain-cell" title="${domain}">${domain}</td>
          <td class="num-cell">${s.visits}</td>
          <td class="num-cell" title="${TabPulseUI.escapeHtml(TabPulseFormat.activeTimeTitle(s.activeMs || 0))}">${TabPulseFormat.formatDuration(s.activeMs || 0)}</td>
          <td class="num-cell num-cell--dim" title="${TabPulseUI.escapeHtml(TabPulseFormat.focusedTimeTitle(s.focusedMs || 0))}">${TabPulseFormat.formatDuration(s.focusedMs || 0)}</td>
          <td class="bar-cell">
            <div class="mini-bar-track"><div class="mini-bar-fill" style="width:${pct}%"></div></div>
          </td>
          <td class="action-cell">
            <button class="row-action" data-action="close-domain" data-domain="${domain}" title="Close open tabs for this domain">Close tabs</button>
            <button class="row-action" data-action="exclude-domain" data-domain="${domain}" title="Exclude this domain from tracking">Exclude</button>
          </td>
        </tr>`;
    })
    .join('');
}

function renderExclusions(data) {
  const list = document.getElementById('excludeList');
  const excluded = data.settings.excludedDomains || [];
  if (excluded.length === 0) {
    list.innerHTML = '<span class="empty-inline">No excluded sites.</span>';
    return;
  }
  list.innerHTML = excluded
    .map((domain) => {
      const safeDomain = TabPulseUI.escapeHtml(domain);
      return `<span class="exclude-chip">${safeDomain}<button data-remove-exclude="${safeDomain}" title="Remove excluded site">x</button></span>`;
    })
    .join('');
}

function renderSettings(data) {
  const idleSelect = document.getElementById('idleThresholdSelect');
  const idleValue = String(TabPulseStore.getIdleThresholdSeconds(data));
  if ([...idleSelect.options].some((option) => option.value === idleValue)) {
    idleSelect.value = idleValue;
  }

  document.getElementById('viewModeSelect').value = TabPulseStore.getViewMode(data);

  const staleSelect = document.getElementById('staleTabDaysSelect');
  const staleValue = String(TabPulseStore.getStaleTabDays(data));
  if ([...staleSelect.options].some((option) => option.value === staleValue)) {
    staleSelect.value = staleValue;
  }

  const budgetEnabled = TabPulseStore.isTabBudgetEnabled(data);
  const budgetLimit = TabPulseStore.getTabBudgetLimit(data);
  const enabledEl = document.getElementById('tabBudgetEnabled');
  const limitEl = document.getElementById('tabBudgetLimit');
  if (enabledEl) enabledEl.checked = budgetEnabled;
  if (limitEl) {
    limitEl.value = String(budgetLimit);
    limitEl.disabled = !budgetEnabled;
  }
}

async function saveSetting(key, value) {
  const data = await TabPulseStore.getAllData();
  data.settings[key] = value;
  await TabPulseStore.setAllData(data);
  cachedData = data;
  loadAndRender();
}

function removeDomainStats(data, domain) {
  for (const day of Object.values(data.days || {})) {
    if (day.sites) delete day.sites[domain];
  }
}

async function addExcludedDomain(rawDomain) {
  const domain = TabPulseStore.normalizeDomain(rawDomain);
  if (!domain) return;
  const data = await TabPulseStore.getAllData();
  const excluded = new Set(data.settings.excludedDomains || []);
  excluded.add(domain);
  data.settings.excludedDomains = Array.from(excluded).sort();
  removeDomainStats(data, domain);
  await TabPulseStore.setAllData(data);
  cachedData = data;
  loadAndRender();
}

async function removeExcludedDomain(domain) {
  const normalized = TabPulseStore.normalizeDomain(domain);
  if (!normalized) return;
  const data = await TabPulseStore.getAllData();
  data.settings.excludedDomains = (data.settings.excludedDomains || []).filter(
    (item) => item !== normalized,
  );
  await TabPulseStore.setAllData(data);
  cachedData = data;
  loadAndRender();
}

function closeDomainTabs(domain) {
  chrome.runtime.sendMessage({ type: 'closeDomainTabs', domain }, () => {
    setTimeout(() => {
      cachedData = null;
      loadAndRender();
    }, 200);
  });
}

function downloadText(filename, text, type) {
  const blob = new Blob([text], { type });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.click();
  URL.revokeObjectURL(url);
}

function exportJson() {
  const keys = getSelectedRangeKeys();
  if (!keys || !cachedData) return;
  const days = {};
  keys.forEach((key) => {
    if (cachedData.days[key]) days[key] = cachedData.days[key];
  });
  downloadText(
    `tab-pulse-${currentRange}-${TabPulseStore.todayKey()}.json`,
    JSON.stringify({ days, settings: cachedData.settings }, null, 2),
    'application/json',
  );
}

function csvCell(value) {
  const text = value === null || value === undefined ? '' : String(value);
  return /[",\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

function exportCsv() {
  const keys = getSelectedRangeKeys();
  if (!keys || !cachedData) return;
  const rows = [
    ['date', 'domain', 'visits', 'focusedMs', 'activeMs', 'tabsOpened', 'tabsClosed', 'maxConcurrent'],
  ];
  keys.forEach((key) => {
    const day = cachedData.days[key] || TabPulseStore.emptyDay();
    const sites = Object.entries(day.sites || {});
    if (sites.length === 0) {
      rows.push([key, '', 0, 0, 0, day.tabsOpened || 0, day.tabsClosed || 0, day.maxConcurrent || 0]);
      return;
    }
    sites.forEach(([domain, stats]) => {
      const site = TabPulseStore.ensureSiteStats(stats);
      rows.push([
        key,
        domain,
        site.visits || 0,
        site.focusedMs || 0,
        site.activeMs || 0,
        day.tabsOpened || 0,
        day.tabsClosed || 0,
        day.maxConcurrent || 0,
      ]);
    });
  });
  downloadText(
    `tab-pulse-${currentRange}-${TabPulseStore.todayKey()}.csv`,
    rows.map((row) => row.map(csvCell).join(',')).join('\n'),
    'text/csv',
  );
}

function setupRangeTabs() {
  const tabs = document.querySelectorAll('.range-tab');
  const customRange = document.getElementById('customRange');
  tabs.forEach((tab) => {
    tab.addEventListener('click', () => {
      tabs.forEach((t) => t.classList.remove('is-active'));
      tab.classList.add('is-active');
      currentRange = tab.dataset.range;
      customRange.hidden = currentRange !== 'custom';
      if (currentRange === 'custom') {
        const today = TabPulseStore.todayKey();
        if (!document.getElementById('customFrom').value) {
          document.getElementById('customFrom').value = today;
          document.getElementById('customTo').value = today;
        }
      }
      loadAndRender();
    });
  });

  document.getElementById('applyCustomRange').addEventListener('click', loadAndRender);
}

function setupSortToggle() {
  const buttons = document.querySelectorAll('.sort-toggle__btn');
  buttons.forEach((btn) => {
    btn.addEventListener('click', () => {
      buttons.forEach((b) => b.classList.remove('is-active'));
      btn.classList.add('is-active');
      currentSort = btn.dataset.sort;
      loadAndRender();
    });
  });
}

function setupClearData() {
  const modal = document.getElementById('clearDataModal');
  document.getElementById('clearDataBtn').addEventListener('click', () => {
    modal.hidden = false;
  });
  document.getElementById('cancelClearData').addEventListener('click', () => {
    modal.hidden = true;
  });
  modal.addEventListener('click', (e) => {
    if (e.target === modal) modal.hidden = true;
  });
  document.getElementById('confirmClearData').addEventListener('click', async () => {
    await TabPulseStore.clearAllData();
    cachedData = null;
    modal.hidden = true;
    loadAndRender();
  });
}

function setupExports() {
  document.getElementById('exportJsonBtn').addEventListener('click', exportJson);
  document.getElementById('exportCsvBtn').addEventListener('click', exportCsv);
}

function setupExclusions() {
  const input = document.getElementById('excludeDomainInput');
  document.getElementById('addExcludeBtn').addEventListener('click', () => {
    addExcludedDomain(input.value);
    input.value = '';
  });
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      addExcludedDomain(input.value);
      input.value = '';
    }
  });
  document.getElementById('excludeList').addEventListener('click', (e) => {
    const domain = e.target.dataset.removeExclude;
    if (domain) removeExcludedDomain(domain);
  });
}

function setupSettings() {
  document.getElementById('idleThresholdSelect').addEventListener('change', async (e) => {
    await saveSetting('idleThresholdSeconds', Number(e.target.value));
  });
  document.getElementById('viewModeSelect').addEventListener('change', async (e) => {
    await saveSetting('viewMode', e.target.value);
  });
  document.getElementById('staleTabDaysSelect').addEventListener('change', async (e) => {
    await saveSetting('staleTabDays', Number(e.target.value));
  });

  const enabledEl = document.getElementById('tabBudgetEnabled');
  const limitEl = document.getElementById('tabBudgetLimit');
  if (enabledEl) {
    enabledEl.addEventListener('change', async (e) => {
      await saveSetting('tabBudgetEnabled', !!e.target.checked);
    });
  }
  if (limitEl) {
    const commitLimit = async () => {
      const raw = Number(limitEl.value);
      const clamped = Number.isFinite(raw)
        ? Math.min(
          TabPulseStore.MAX_TAB_BUDGET_LIMIT,
          Math.max(TabPulseStore.MIN_TAB_BUDGET_LIMIT, Math.floor(raw)),
        )
        : TabPulseStore.DEFAULT_TAB_BUDGET_LIMIT;
      limitEl.value = String(clamped);
      await saveSetting('tabBudgetLimit', clamped);
    };
    limitEl.addEventListener('change', commitLimit);
    limitEl.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        commitLimit();
      }
    });
  }
}

function setupStaleActions() {
  document.getElementById('stalePanelBody').addEventListener('click', (e) => {
    const action = e.target.dataset.action;
    const domain = e.target.dataset.domain;
    if (action !== 'close-stale-domain' || !domain) return;
    closeStaleTabs(domain);
  });

  document.getElementById('closeAllStaleBtn').addEventListener('click', () => {
    closeStaleTabs();
  });
}

function closeStaleTabs(domain) {
  const staleDays = cachedData ? TabPulseStore.getStaleTabDays(cachedData) : 7;
  chrome.runtime.sendMessage({
    type: 'closeStaleTabs',
    domain,
    staleDays,
  }, () => {
    setTimeout(loadAndRender, 200);
  });
}

function setupSiteActions() {
  document.getElementById('siteTableBody').addEventListener('click', (e) => {
    const action = e.target.dataset.action;
    const domain = e.target.dataset.domain;
    if (!action || !domain) return;
    if (action === 'close-domain') closeDomainTabs(domain);
    if (action === 'exclude-domain') addExcludedDomain(domain);
  });
}

function applyInitialRangeFromUrl() {
  const params = new URLSearchParams(window.location.search);
  const range = params.get('range');
  const fromPopup = params.get('from') === 'popup';

  if (fromPopup) {
    document.getElementById('sidebarFromPopup').hidden = false;
  }

  if (!range) return;
  const tab = document.querySelector(`.range-tab[data-range="${range}"]`);
  if (!tab) return;

  document.querySelectorAll('.range-tab').forEach((el) => el.classList.remove('is-active'));
  tab.classList.add('is-active');
  currentRange = range;
  document.getElementById('customRange').hidden = currentRange !== 'custom';
}

function scrollToHashTarget() {
  const hash = window.location.hash;
  if (hash === '#stale') {
    const panel = document.getElementById('stalePanel');
    if (panel) panel.scrollIntoView({ behavior: 'smooth', block: 'start' });
    return;
  }
  if (hash === '#settings') {
    const panel = document.getElementById('settingsPanel');
    if (panel) {
      panel.open = true;
      panel.scrollIntoView({ behavior: 'smooth', block: 'start' });
      const budgetBlock = document.getElementById('tabBudgetSettings');
      if (budgetBlock) {
        setTimeout(() => {
          budgetBlock.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
        }, 120);
      }
    }
  }
}

setupRangeTabs();
setupSortToggle();
setupClearData();
setupExports();
setupExclusions();
setupSettings();
setupStaleActions();
setupSiteActions();
applyInitialRangeFromUrl();
loadAndRender().then(scrollToHashTarget);