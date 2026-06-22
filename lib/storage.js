/**
 * storage.js — shared data layer for Tab Pulse
 *
 * Data model (all in chrome.storage.local):
 *
 *   days: {
 *     "2026-06-22": {
 *       tabsOpened: 14,            // count of tabs created that day
 *       tabsClosed: 11,
 *       maxConcurrent: 23,         // highest concurrent tab count seen that day
 *       sites: {
 *         "github.com": { visits: 5, activeMs: 1234000 },
 *         "youtube.com": { visits: 2, activeMs: 800000 }
 *       },
 *       hourly: [0,0,1,3,0,...]    // 24 entries, tabsOpened per hour (for the rings chart)
 *     },
 *     ...
 *   },
 *   settings: {
 *     excludedDomains: ["example.com"]
 *   }
 *
 * Everything is keyed by local calendar date (YYYY-MM-DD), so day/week/month/custom
 * rollups are just range-filtered aggregations over `days`.
 */

const STORAGE_KEY = 'tabPulseData';

function todayKey(date = new Date()) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function emptyDay() {
  return {
    tabsOpened: 0,
    tabsClosed: 0,
    maxConcurrent: 0,
    sites: {},
    hourly: new Array(24).fill(0),
  };
}

async function getAllData() {
  const result = await chrome.storage.local.get(STORAGE_KEY);
  return normalizeData(result[STORAGE_KEY]);
}

async function setAllData(data) {
  await chrome.storage.local.set({ [STORAGE_KEY]: normalizeData(data) });
}

async function clearAllData() {
  await chrome.storage.local.remove(STORAGE_KEY);
}

function emptySettings() {
  return {
    excludedDomains: [],
  };
}

function normalizeData(data) {
  const normalized = data || {};
  if (!normalized.days) normalized.days = {};
  if (!normalized.settings) normalized.settings = emptySettings();
  if (!Array.isArray(normalized.settings.excludedDomains)) {
    normalized.settings.excludedDomains = [];
  }
  normalized.settings.excludedDomains = Array.from(
    new Set(
      normalized.settings.excludedDomains
        .map(normalizeDomain)
        .filter(Boolean),
    ),
  ).sort();
  return normalized;
}

/** Get (creating if needed) the bucket for a given day, mutating `data` in place. */
function ensureDay(data, key) {
  if (!data.days[key]) data.days[key] = emptyDay();
  // backfill in case of older/partial records
  const d = data.days[key];
  if (!d.sites) d.sites = {};
  if (!d.hourly) d.hourly = new Array(24).fill(0);
  if (typeof d.maxConcurrent !== 'number') d.maxConcurrent = 0;
  return d;
}

function extractDomain(url) {
  try {
    const u = new URL(url);
    if (!u.hostname) return null;
    if (
      ['chrome:', 'chrome-extension:', 'about:', 'edge:', 'devtools:'].includes(
        u.protocol,
      )
    ) {
      return null;
    }
    return u.hostname.replace(/^www\./, '');
  } catch (e) {
    return null;
  }
}

function normalizeDomain(value) {
  if (!value || typeof value !== 'string') return null;
  let raw = value.trim().toLowerCase();
  if (!raw) return null;
  if (!raw.includes('://')) raw = `https://${raw}`;
  const domain = extractDomain(raw);
  return domain ? domain.replace(/\.$/, '') : null;
}

function isDomainExcluded(data, domain) {
  const normalized = normalizeDomain(domain);
  if (!normalized) return false;
  const settings = normalizeData(data).settings;
  return settings.excludedDomains.includes(normalized);
}

/** Returns array of YYYY-MM-DD keys between start and end (inclusive), both Date objects. */
function dateRangeKeys(start, end) {
  const keys = [];
  const cur = new Date(start.getFullYear(), start.getMonth(), start.getDate());
  const last = new Date(end.getFullYear(), end.getMonth(), end.getDate());
  while (cur <= last) {
    keys.push(todayKey(cur));
    cur.setDate(cur.getDate() + 1);
  }
  return keys;
}

function startOfWeek(date) {
  const d = new Date(date);
  const day = d.getDay(); // 0 = Sunday
  d.setDate(d.getDate() - day);
  return d;
}

function startOfMonth(date) {
  return new Date(date.getFullYear(), date.getMonth(), 1);
}

/** Aggregate a list of day-keys into a single summary object. */
function aggregate(data, keys) {
  const excluded = new Set(normalizeData(data).settings.excludedDomains);
  const summary = {
    tabsOpened: 0,
    tabsClosed: 0,
    maxConcurrent: 0,
    sites: {}, // domain -> { visits, activeMs }
    hourly: new Array(24).fill(0),
    days: [], // [{date, tabsOpened}]
  };
  for (const key of keys) {
    const d = data.days[key];
    if (!d) {
      summary.days.push({ date: key, tabsOpened: 0 });
      continue;
    }
    summary.tabsOpened += d.tabsOpened || 0;
    summary.tabsClosed += d.tabsClosed || 0;
    summary.maxConcurrent = Math.max(
      summary.maxConcurrent,
      d.maxConcurrent || 0,
    );
    summary.days.push({ date: key, tabsOpened: d.tabsOpened || 0 });
    for (let h = 0; h < 24; h++) {
      summary.hourly[h] += (d.hourly && d.hourly[h]) || 0;
    }
    for (const [domain, stats] of Object.entries(d.sites || {})) {
      if (excluded.has(domain)) continue;
      if (!summary.sites[domain])
        summary.sites[domain] = { visits: 0, activeMs: 0 };
      summary.sites[domain].visits += stats.visits || 0;
      summary.sites[domain].activeMs += stats.activeMs || 0;
    }
  }
  return summary;
}

function topSites(summary, n = 10, sortBy = 'activeMs') {
  return Object.entries(summary.sites)
    .map(([domain, stats]) => ({ domain, ...stats }))
    .sort((a, b) => b[sortBy] - a[sortBy])
    .slice(0, n);
}

// Expose on self (works in both service worker and regular page contexts)
const TabPulseStore = {
  STORAGE_KEY,
  todayKey,
  emptyDay,
  emptySettings,
  normalizeData,
  getAllData,
  setAllData,
  clearAllData,
  ensureDay,
  extractDomain,
  normalizeDomain,
  isDomainExcluded,
  dateRangeKeys,
  startOfWeek,
  startOfMonth,
  aggregate,
  topSites,
};

if (typeof module !== 'undefined') {
  module.exports = TabPulseStore;
} else {
  self.TabPulseStore = TabPulseStore;
}
