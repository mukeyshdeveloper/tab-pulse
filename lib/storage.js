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
 *     staleTabDays: 7,
 *     reviewPromptDismissed: false,
 *     tabBudgetEnabled: false,
 *     tabBudgetLimit: 25
 *   }
 */

const STORAGE_KEY = 'tabPulseData';
const DEFAULT_IDLE_THRESHOLD_SECONDS = 300;
const VIEW_MODES = ['time', 'tabs', 'minimal'];
const DEFAULT_VIEW_MODE = 'time';
const DEFAULT_STALE_TAB_DAYS = 7;
const REVIEW_PROMPT_MIN_ACTIVE_DAYS = 7;
const DEFAULT_TAB_BUDGET_ENABLED = false;
const DEFAULT_TAB_BUDGET_LIMIT = 25;
const MIN_TAB_BUDGET_LIMIT = 5;
const MAX_TAB_BUDGET_LIMIT = 200;

const DOMAIN_ALIASES = {
  'app.slack.com': 'slack.com',
  'sheets.google.com': 'docs.google.com',
  'slides.google.com': 'docs.google.com',
  'docs.google.com': 'docs.google.com',
  'drive.google.com': 'drive.google.com',
  'mail.google.com': 'mail.google.com',
  'calendar.google.com': 'calendar.google.com',
  'meet.google.com': 'meet.google.com',
  'chat.google.com': 'chat.google.com',
  'www.notion.so': 'notion.so',
  'www.figma.com': 'figma.com',
  'www.github.com': 'github.com',
  'gist.github.com': 'github.com',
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
    reviewPromptDismissed: false,
    tabBudgetEnabled: DEFAULT_TAB_BUDGET_ENABLED,
    tabBudgetLimit: DEFAULT_TAB_BUDGET_LIMIT,
  };
}

function canonicalDomain(hostname) {
  if (!hostname) return null;
  const normalized = hostname.replace(/^www\./, '').toLowerCase();
  if (DOMAIN_ALIASES[normalized]) return DOMAIN_ALIASES[normalized];

  // Product surfaces that use many subdomains — roll up to one brand domain.
  if (normalized === 'slack.com' || normalized.endsWith('.slack.com')) {
    return 'slack.com';
  }
  if (normalized === 'notion.so' || normalized.endsWith('.notion.so')) {
    return 'notion.so';
  }
  if (normalized === 'figma.com' || normalized.endsWith('.figma.com')) {
    return 'figma.com';
  }
  if (normalized === 'github.com' || normalized.endsWith('.github.com')) {
    return 'github.com';
  }
  if (normalized === 'linear.app' || normalized.endsWith('.linear.app')) {
    return 'linear.app';
  }
  if (normalized === 'vercel.com' || normalized.endsWith('.vercel.com')) {
    return 'vercel.com';
  }
  if (normalized === 'atlassian.net' || normalized.endsWith('.atlassian.net')) {
    return 'atlassian.net';
  }
  if (
    normalized === 'docs.google.com' ||
    normalized === 'sheets.google.com' ||
    normalized === 'slides.google.com'
  ) {
    return 'docs.google.com';
  }

  return normalized;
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

  normalized.reviewPromptDismissed = !!normalized.reviewPromptDismissed;
  normalized.tabBudgetEnabled = !!normalized.tabBudgetEnabled;

  const budgetLimit = Number(normalized.tabBudgetLimit);
  if (!Number.isFinite(budgetLimit)) {
    normalized.tabBudgetLimit = DEFAULT_TAB_BUDGET_LIMIT;
  } else {
    normalized.tabBudgetLimit = Math.min(
      MAX_TAB_BUDGET_LIMIT,
      Math.max(MIN_TAB_BUDGET_LIMIT, Math.floor(budgetLimit)),
    );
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
  if (typeof d.tabsOpened !== 'number') d.tabsOpened = 0;
  if (typeof d.tabsClosed !== 'number') d.tabsClosed = 0;
  // Ensure each site row has numeric time fields (old installs may lack focusedMs).
  for (const domain of Object.keys(d.sites)) {
    d.sites[domain] = ensureSiteStats(d.sites[domain]);
  }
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

function isReviewPromptDismissed(data) {
  return !!normalizeData(data).settings.reviewPromptDismissed;
}

function isTabBudgetEnabled(data) {
  return !!normalizeData(data).settings.tabBudgetEnabled;
}

function getTabBudgetLimit(data) {
  return normalizeData(data).settings.tabBudgetLimit;
}

/** Parse an HTML date input (YYYY-MM-DD) as a local calendar date. */
function parseLocalDateInput(value) {
  if (!value || typeof value !== 'string') return null;
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value.trim());
  if (!match) return null;
  const y = Number(match[1]);
  const m = Number(match[2]);
  const d = Number(match[3]);
  if (!y || m < 1 || m > 12 || d < 1 || d > 31) return null;
  return new Date(y, m - 1, d);
}

/** Count calendar days that have any recorded activity. */
function countActiveDays(data) {
  const days = normalizeData(data).days || {};
  let count = 0;
  for (const day of Object.values(days)) {
    const hasTabs = (day.tabsOpened || 0) > 0 || (day.tabsClosed || 0) > 0;
    const hasSites = day.sites && Object.keys(day.sites).length > 0;
    if (hasTabs || hasSites) count += 1;
  }
  return count;
}

function shouldShowReviewPrompt(data) {
  if (isReviewPromptDismissed(data)) return false;
  return countActiveDays(data) >= REVIEW_PROMPT_MIN_ACTIVE_DAYS;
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

function topSites(summary, n = 10, sortBy = 'activeMs') {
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
  REVIEW_PROMPT_MIN_ACTIVE_DAYS,
  DEFAULT_TAB_BUDGET_ENABLED,
  DEFAULT_TAB_BUDGET_LIMIT,
  MIN_TAB_BUDGET_LIMIT,
  MAX_TAB_BUDGET_LIMIT,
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
  isReviewPromptDismissed,
  isTabBudgetEnabled,
  getTabBudgetLimit,
  parseLocalDateInput,
  countActiveDays,
  shouldShowReviewPrompt,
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