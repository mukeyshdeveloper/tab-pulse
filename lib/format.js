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
  const totalHr = ms / 3600000;
  if (totalHr < 1) return `${Math.floor(ms / 60000)}m`;
  return `${totalHr.toFixed(1)}h`;
}

function formatDurationPair(focusedMs, activeMs) {
  const primary = formatDuration(focusedMs || 0);
  const active = activeMs || 0;
  if (!active || active >= (focusedMs || 0) * 0.95) return primary;
  return `${primary} (${formatDuration(active)} active)`;
}

function activeTimeTitle(activeMs) {
  return `${formatDuration(activeMs || 0)} active (with keyboard/mouse input)`;
}

const TabPulseFormat = {
  formatDuration,
  formatDurationShort,
  formatDurationPair,
  activeTimeTitle,
};

if (typeof module !== 'undefined') {
  module.exports = TabPulseFormat;
} else {
  self.TabPulseFormat = TabPulseFormat;
}