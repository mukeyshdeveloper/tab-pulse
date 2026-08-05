/**
 * format.js — shared duration formatting for popup and dashboard
 */

function formatDuration(ms) {
  if (!ms || ms <= 0) return '0s';
  const totalSec = Math.floor(ms / 1000);
  if (totalSec < 60) return `${totalSec}s`;
  const totalMin = Math.floor(ms / 60000);
  if (totalMin < 60) return `${totalMin}m`;
  const h = Math.floor(totalMin / 60);
  const m = totalMin % 60;
  return m ? `${h}h ${m}m` : `${h}h`;
}

function formatDurationShort(ms) {
  if (!ms || ms <= 0) return '0m';
  if (ms < 60000) return `${Math.floor(ms / 1000)}s`;
  const totalHr = ms / 3600000;
  if (totalHr < 1) return `${Math.floor(ms / 60000)}m`;
  return `${totalHr.toFixed(1)}h`;
}

function formatDurationPair(focusedMs, activeMs) {
  // Active time is primary; focused is secondary when it diverges.
  const active = activeMs || 0;
  const focused = focusedMs || 0;
  const primary = formatDuration(active);
  if (!focused || focused <= active * 1.05) return primary;
  return `${primary} (${formatDuration(focused)} in front)`;
}

function activeTimeTitle(activeMs) {
  return `${formatDuration(activeMs || 0)} active (with keyboard/mouse input)`;
}

function focusedTimeTitle(focusedMs) {
  return `${formatDuration(focusedMs || 0)} in front (includes idle time)`;
}

const TabPulseFormat = {
  formatDuration,
  formatDurationShort,
  formatDurationPair,
  activeTimeTitle,
  focusedTimeTitle,
};

if (typeof module !== 'undefined') {
  module.exports = TabPulseFormat;
} else {
  self.TabPulseFormat = TabPulseFormat;
}