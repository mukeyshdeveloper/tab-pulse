/**
 * insights.js — week-over-week and comparison helpers
 * Requires TabPulseStore (load storage.js first).
 */

function rollingWeekKeys(referenceDate, weekOffset) {
  const end = new Date(
    referenceDate.getFullYear(),
    referenceDate.getMonth(),
    referenceDate.getDate() - weekOffset * 7,
  );
  const start = new Date(end);
  start.setDate(start.getDate() - 6);
  return TabPulseStore.dateRangeKeys(start, end);
}

function sumSummaryActiveMs(summary) {
  return Object.values(summary.sites || {}).reduce(
    (sum, site) => sum + (TabPulseStore.ensureSiteStats(site).activeMs || 0),
    0,
  );
}

function weekOverWeek(data, options = {}) {
  const topN = options.topN || 3;
  const today = options.referenceDate || new Date();
  const thisKeys = rollingWeekKeys(today, 0);
  const lastKeys = rollingWeekKeys(today, 1);
  const thisWeek = TabPulseStore.aggregate(data, thisKeys);
  const lastWeek = TabPulseStore.aggregate(data, lastKeys);

  const domains = new Set([
    ...Object.keys(thisWeek.sites || {}),
    ...Object.keys(lastWeek.sites || {}),
  ]);

  // Week-over-week compares active time only (keyboard/mouse while tab is focused).
  const movers = [];
  domains.forEach((domain) => {
    const thisMs = TabPulseStore.ensureSiteStats(thisWeek.sites[domain]).activeMs || 0;
    const lastMs = TabPulseStore.ensureSiteStats(lastWeek.sites[domain]).activeMs || 0;
    const delta = thisMs - lastMs;
    if (delta === 0 && thisMs === 0) return;
    movers.push({ domain, thisMs, lastMs, delta });
  });

  movers.sort((a, b) => Math.abs(b.delta) - Math.abs(a.delta));

  const thisWeekTotal = sumSummaryActiveMs(thisWeek);
  const lastWeekTotal = sumSummaryActiveMs(lastWeek);

  return {
    thisWeekTotal,
    lastWeekTotal,
    totalDelta: thisWeekTotal - lastWeekTotal,
    hasLastWeekData: lastWeekTotal > 0,
    topMovers: movers.slice(0, topN),
    topIncreases: movers.filter((m) => m.delta > 0).slice(0, topN),
    topDecreases: movers.filter((m) => m.delta < 0).slice(0, topN),
  };
}

function formatDelta(ms) {
  if (!ms) return '0s';
  const sign = ms > 0 ? '+' : '−';
  const abs = Math.abs(ms);
  const totalSec = Math.floor(abs / 1000);
  if (totalSec < 60) return `${sign}${totalSec}s`;
  const minutes = Math.floor(abs / 60000);
  if (minutes < 60) return `${sign}${minutes}m`;
  const hours = Math.floor(minutes / 60);
  const rem = minutes % 60;
  return rem ? `${sign}${hours}h ${rem}m` : `${sign}${hours}h`;
}

function popupInsightLines(comparison) {
  if (!comparison.hasLastWeekData) {
    return ['Keep browsing — week comparisons appear after a few days of use.'];
  }

  const lines = [];
  if (comparison.totalDelta !== 0) {
    lines.push(
      `This week: ${formatDelta(comparison.totalDelta)} active time vs last week`,
    );
  }

  const top = comparison.topMovers[0];
  if (top && top.delta !== 0) {
    const direction = top.delta > 0 ? 'up' : 'down';
    lines.push(
      `${top.domain} is ${direction} ${formatDelta(top.delta)} active vs last week`,
    );
  }

  if (lines.length === 0) {
    lines.push('Your active time is steady compared to last week.');
  }

  return lines.slice(0, 2);
}

const TabPulseInsights = {
  rollingWeekKeys,
  weekOverWeek,
  formatDelta,
  popupInsightLines,
};

if (typeof module !== 'undefined') {
  module.exports = TabPulseInsights;
} else {
  self.TabPulseInsights = TabPulseInsights;
}