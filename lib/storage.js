/**
 * storage.js — shared data layer for Tab Pulse
 *
 * Data model (all in chrome.storage.local):
 *
 *   days: {
 *     "2026-06-22": {
 *       tabsOpened: 14,
 *       tabsClosed: 11,
 *       maxConcurrent: 23,
 *       sites: {
 *         "github.com": { visits: 5, focusedMs: 1500000, activeMs: 1234000 },
 *         "youtube.com": { visits: 2, focusedMs: 900000, activeMs: 800000 }
 *       },
 *       hourly: [0,0,1,3,0,...]
 *     },
 *     ...
 *   },
 *   settings: {
 *     excludedDomains: ["example.com"],
 *     idleThresholdSeconds: 300,
 *     viewMode: "time",
 *     staleTabDays: 7
 *   }
 */

const STORAGE_KEY = 'tabPulseData';
const DEFAULT_IDLE_THRESHOLD_SECONDS = 300;
const VIEW_MODES = ['time', 'tabs', 'minimal'];
const DEFAULT_VIEW_MODE = 'time';
const DEFAULT_STALE_TAB_DAYS = 7;

const DOMAIN_ALIASES = {
  'app.slack.com': 'slack.com',
  'sheets.google.com': 'docs.google.com',
};

function todayKey(date = new Date()) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function emptySiteStats() {
  return { visits: 0, focusedMs: 0, activeMs: 0 };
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
    idleThresholdSeconds: DEFAULT_IDLE_THRESHOLD_SECONDS,
    viewMode: DEFAULT_VIEW_MODE,
    staleTabDays: DEFAULT_STALE_TAB_DAYS,
  };
}

function canonicalDomain(hostname) {
  if (!hostname) return null;
  const normalized = hostname.replace(/^www\./, '');
  return DOMAIN_ALIASES[normalized] || normalized;
}

function ensureSiteStats(stats) {
  const site = stats || emptySiteStats();
  if (typeof site.visits !== 'number') site.visits = 0;
  if (typeof site.focusedMs !== 'number') site.focusedMs = 0;
  if (typeof site.activeMs !== 'number') site.activeMs = 0;
  return site;
}

function mergeSiteStats(target, source) {
  const merged = ensureSiteStats(target);
  const incoming = ensureSiteStats(source);
  merged.visits += incoming.visits || 0;
  merged.focusedMs += incoming.focusedMs || 0;
  merged.activeMs += incoming.activeMs || 0;
  return merged;
}

function migrateDaySites(day) {
  if (!day.sites) {
    day.sites = {};
    return;
  }
  const migrated = {};
  for (const [domain, stats] of Object.entries(day.sites)) {
    const canonical = canonicalDomain(domain);
    if (!canonical) continue;
    migrated[canonical] = mergeSiteStats(migrated[canonical], stats);
  }
  day.sites = migrated;
}

function normalizeSettings(settings) {
  const normalized = { ...emptySettings(), ...(settings || {}) };
  if (!Array.isArray(normalized.excludedDomains)) {
    normalized.excludedDomains = [];
  }
  normalized.excludedDomains = Array.from(
    new Set(
      normalized.excludedDomains
        .map(normalizeDomain)
        .filter(Boolean),
    ),
  ).sort();

  const idle = Number(normalized.idleThresholdSeconds);
  if (!Number.isFinite(idle) || idle < 0) {
    normalized.idleThresholdSeconds = DEFAULT_IDLE_THRESHOLD_SECONDS;
  } else {
    normalized.idleThresholdSeconds = Math.floor(idle);
  }

  if (!VIEW_MODES.includes(normalized.viewMode)) {
    normalized.viewMode = DEFAULT_VIEW_MODE;
  }

  const staleDays = Number(normalized.staleTabDays);
  if (!Number.isFinite(staleDays) || staleDays < 1) {
    normalized.staleTabDays = DEFAULT_STALE_TAB_DAYS;
  } else {
    normalized.staleTabDays = Math.min(90, Math.floor(staleDays));
  }

  return normalized;
}

function normalizeData(data) {
  const normalized = data || {};
  if (!normalized.days) normalized.days = {};
  normalized.settings = normalizeSettings(normalized.settings);
  for (const day of Object.values(normalized.days)) {
    migrateDaySites(day);
    if (!day.hourly) day.hourly = new Array(24).fill(0);
    if (typeof day.maxConcurrent !== 'number') day.maxConcurrent = 0;
  }
  return normalized;
}

/** Get (creating if needed) the bucket for a given day, mutating `data` in place. */
function ensureDay(data, key) {
  if (!data.days[key]) data.days[key] = emptyDay();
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
    return canonicalDomain(u.hostname);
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

function getIdleThresholdSeconds(data) {
  return normalizeData(data).settings.idleThresholdSeconds;
}

function getViewMode(data) {
  return normalizeData(data).settings.viewMode;
}

function getStaleTabDays(data) {
  return normalizeData(data).settings.staleTabDays;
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
  const day = d.getDay();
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
    sites: {},
    hourly: new Array(24).fill(0),
    days: [],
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
      if (!summary.sites[domain]) summary.sites[domain] = emptySiteStats();
      summary.sites[domain] = mergeSiteStats(summary.sites[domain], stats);
    }
  }
  return summary;
}

function topSites(summary, n = 10, sortBy = 'focusedMs') {
  return Object.entries(summary.sites)
    .map(([domain, stats]) => ({ domain, ...ensureSiteStats(stats) }))
    .sort((a, b) => (b[sortBy] || 0) - (a[sortBy] || 0))
    .slice(0, n);
}

const TabPulseStore = {
  STORAGE_KEY,
  DEFAULT_IDLE_THRESHOLD_SECONDS,
  VIEW_MODES,
  DEFAULT_VIEW_MODE,
  DEFAULT_STALE_TAB_DAYS,
  todayKey,
  emptyDay,
  emptySiteStats,
  emptySettings,
  normalizeData,
  getAllData,
  setAllData,
  clearAllData,
  ensureDay,
  ensureSiteStats,
  extractDomain,
  canonicalDomain,
  normalizeDomain,
  isDomainExcluded,
  getIdleThresholdSeconds,
  getViewMode,
  getStaleTabDays,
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