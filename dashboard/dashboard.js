/**
 * dashboard.js — full stats view: day/week/month/custom ranges,
 * tabs-opened bar chart, hour-of-day chart, and a sortable site table.
 */

let currentRange = 'day';
let currentSort = 'activeMs';
let cachedData = null;

const CATEGORY_RULES = [
  {
    name: 'Social',
    match: ['facebook.com', 'instagram.com', 'x.com', 'twitter.com', 'linkedin.com', 'reddit.com', 'tiktok.com', 'threads.net', 'snapchat.com'],
  },
  {
    name: 'Productive',
    match: ['docs.google.com', 'drive.google.com', 'calendar.google.com', 'notion.so', 'slack.com', 'trello.com', 'asana.com', 'figma.com', 'canva.com', 'linear.app'],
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

function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, (char) => {
    const entities = {
      '&': '&amp;',
      '<': '&lt;',
      '>': '&gt;',
      '"': '&quot;',
      "'": '&#39;',
    };
    return entities[char];
  });
}

function formatDuration(ms) {
  const totalMin = Math.round(ms / 60000);
  if (totalMin < 1) return '<1m';
  if (totalMin < 60) return `${totalMin}m`;
  const h = Math.floor(totalMin / 60);
  const m = totalMin % 60;
  return m ? `${h}h ${m}m` : `${h}h`;
}

function formatDurationShort(ms) {
  const totalHr = ms / 3600000;
  if (totalHr < 1) return `${Math.round(ms / 60000)}m`;
  return `${totalHr.toFixed(1)}h`;
}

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
  return null; // custom handled separately
}

function getSelectedRangeKeys() {
  if (currentRange === 'custom') {
    const from = document.getElementById('customFrom').value;
    const to = document.getElementById('customTo').value;
    if (!from || !to) return null;
    return TabPulseStore.dateRangeKeys(new Date(from), new Date(to));
  }
  return getRangeKeys(currentRange);
}

function shortDateLabel(key) {
  const [y, m, d] = key.split('-').map(Number);
  const date = new Date(y, m - 1, d);
  return date.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
}

function domainInitial(domain) {
  return (domain || '?').charAt(0).toUpperCase();
}

async function loadAndRender() {
  cachedData = cachedData || (await TabPulseStore.getAllData());
  const data = cachedData;

  const keys = getSelectedRangeKeys();
  if (!keys) return;

  const summary = TabPulseStore.aggregate(data, keys);
  renderKPIs(summary, keys.length);
  renderInsights(summary, keys.length, data);
  renderBarChart(summary);
  renderCategoryChart(summary);
  renderHourChart(summary);
  renderSiteTable(summary);
  renderExclusions(data);
}

function categoryForDomain(domain) {
  const normalized = (domain || '').toLowerCase();
  const rule = CATEGORY_RULES.find((category) =>
    category.match.some((pattern) => normalized.includes(pattern)),
  );
  return rule ? rule.name : 'Other';
}

function categorySummary(summary) {
  const categories = {};
  Object.entries(summary.sites).forEach(([domain, stats]) => {
    const name = categoryForDomain(domain);
    if (!categories[name]) {
      categories[name] = {
        name,
        sites: 0,
        visits: 0,
        activeMs: 0,
      };
    }
    categories[name].sites += 1;
    categories[name].visits += stats.visits || 0;
    categories[name].activeMs += stats.activeMs || 0;
  });
  return Object.values(categories).sort((a, b) => {
    const aScore = a.activeMs || a.visits;
    const bScore = b.activeMs || b.visits;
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
  const totalActiveMs = Object.values(summary.sites).reduce(
    (sum, site) => sum + site.activeMs,
    0,
  );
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
      label: 'Longest site',
      value: topSite ? `${topSite.domain} · ${formatDuration(topSite.activeMs)}` : 'No site time yet',
      numeric: false,
    },
    {
      label: 'Avg active / day',
      value: formatDurationShort(avgActiveMs),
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
          <div class="insight__label">${escapeHtml(item.label)}</div>
          <div class="insight__value${item.numeric ? ' is-num' : ''}" title="${escapeHtml(item.value)}">${escapeHtml(item.value)}</div>
        </div>`,
    )
    .join('');
}

function renderKPIs(summary, numDays) {
  document.getElementById('kpiTabsOpened').textContent = summary.tabsOpened;
  document.getElementById('kpiPeak').textContent = summary.maxConcurrent;
  document.getElementById('kpiSites').textContent = Object.keys(
    summary.sites,
  ).length;
  const totalActiveMs = Object.values(summary.sites).reduce(
    (s, v) => s + v.activeMs,
    0,
  );
  document.getElementById('kpiActiveTime').textContent =
    formatDurationShort(totalActiveMs);
  document.getElementById('kpiAvgPerDay').textContent = numDays
    ? Math.round(summary.tabsOpened / numDays)
    : 0;
}

function renderBarChart(summary) {
  const svg = document.getElementById('barChart');
  const ns = 'http://www.w3.org/2000/svg';
  svg.innerHTML = '';

  const days = summary.days;
  const width = 760,
    height = 220;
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
    ...categories.map((category) => category.activeMs || category.visits),
  );
  container.innerHTML = categories
    .map((category) => {
      const value = category.activeMs || category.visits;
      const pct = Math.max(4, Math.round((value / maxValue) * 100));
      return `
        <div class="category-row">
          <div class="category-row__head">
            <span class="category-row__name">${escapeHtml(category.name)}</span>
            <span class="category-row__meta">
              <span>${category.sites} sites</span>
              <span>${category.visits} visits</span>
              <span>${formatDuration(category.activeMs)}</span>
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

  const width = 360,
    height = 220;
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
      const pct = Math.max(3, Math.round((s[currentSort] / maxVal) * 100));
      const domain = escapeHtml(s.domain);
      return `
        <tr>
          <td><span class="favicon-fallback">${domainInitial(s.domain)}</span></td>
          <td class="domain-cell" title="${domain}">${domain}</td>
          <td class="num-cell">${s.visits}</td>
          <td class="num-cell">${formatDuration(s.activeMs)}</td>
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
      const safeDomain = escapeHtml(domain);
      return `<span class="exclude-chip">${safeDomain}<button data-remove-exclude="${safeDomain}" title="Remove excluded site">x</button></span>`;
    })
    .join('');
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
    // The background worker owns the tab operation; dashboard stats refresh after it settles.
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
    ['date', 'domain', 'visits', 'activeMs', 'tabsOpened', 'tabsClosed', 'maxConcurrent'],
  ];
  keys.forEach((key) => {
    const day = cachedData.days[key] || TabPulseStore.emptyDay();
    const sites = Object.entries(day.sites || {});
    if (sites.length === 0) {
      rows.push([key, '', 0, 0, day.tabsOpened || 0, day.tabsClosed || 0, day.maxConcurrent || 0]);
      return;
    }
    sites.forEach(([domain, stats]) => {
      rows.push([
        key,
        domain,
        stats.visits || 0,
        stats.activeMs || 0,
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
        loadAndRender();
      } else {
        loadAndRender();
      }
    });
  });

  document
    .getElementById('applyCustomRange')
    .addEventListener('click', loadAndRender);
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
  document
    .getElementById('confirmClearData')
    .addEventListener('click', async () => {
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

function setupSiteActions() {
  document.getElementById('siteTableBody').addEventListener('click', (e) => {
    const action = e.target.dataset.action;
    const domain = e.target.dataset.domain;
    if (!action || !domain) return;
    if (action === 'close-domain') closeDomainTabs(domain);
    if (action === 'exclude-domain') addExcludedDomain(domain);
  });
}

setupRangeTabs();
setupSortToggle();
setupClearData();
setupExports();
setupExclusions();
setupSiteActions();
loadAndRender();
