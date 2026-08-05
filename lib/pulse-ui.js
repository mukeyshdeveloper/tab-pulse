/**
 * pulse-ui.js — shared rings chart and top-sites list used by popup and dashboard
 */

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

function domainInitial(domain) {
  return (domain || '?').charAt(0).toUpperCase();
}

function arcPath(cx, cy, r, startDeg, endDeg) {
  const toRad = (d) => (d * Math.PI) / 180;
  const x1 = cx + r * Math.cos(toRad(startDeg));
  const y1 = cy + r * Math.sin(toRad(startDeg));
  const x2 = cx + r * Math.cos(toRad(endDeg));
  const y2 = cy + r * Math.sin(toRad(endDeg));
  const largeArc = endDeg - startDeg > 180 ? 1 : 0;
  return `M ${x1} ${y1} A ${r} ${r} 0 ${largeArc} 1 ${x2} ${y2}`;
}

function renderRingsChart(svg, hourly, options = {}) {
  const ns = 'http://www.w3.org/2000/svg';
  const cx = options.cx ?? 100;
  const cy = options.cy ?? 100;
  const radius = options.radius ?? 78;
  const trackWidth = options.trackWidth ?? 10;
  const sliceAngle = 360 / 24;
  const gap = options.gap ?? 2.2;
  const max = Math.max(1, ...hourly);

  svg.innerHTML = '';
  for (let h = 0; h < 24; h++) {
    const startAngle = h * sliceAngle + gap / 2 - 90;
    const fullSweep = sliceAngle - gap;

    const track = document.createElementNS(ns, 'path');
    track.setAttribute('d', arcPath(cx, cy, radius, startAngle, startAngle + fullSweep));
    track.setAttribute('class', 'ring-track');
    track.setAttribute('stroke-width', trackWidth);
    svg.appendChild(track);

    const value = hourly[h] || 0;
    if (value > 0) {
      const sweep = Math.max(fullSweep * 0.12, fullSweep * (value / max));
      const fill = document.createElementNS(ns, 'path');
      fill.setAttribute('d', arcPath(cx, cy, radius, startAngle, startAngle + sweep));
      fill.setAttribute('class', 'ring-fill');
      fill.setAttribute('stroke-width', trackWidth);
      svg.appendChild(fill);
    }
  }
}

function renderTopSitesList(container, sites, options = {}) {
  const {
    limit = 6,
    sortBy = 'activeMs',
    showActions = false,
    emptyState = null,
    formatDuration = (ms) => String(ms),
    focusedTimeTitle = () => '',
  } = options;

  const sorted = normalizeSiteList(sites)
    .sort((a, b) => (b[sortBy] || 0) - (a[sortBy] || 0))
    .slice(0, limit);

  if (sorted.length === 0) {
    container.innerHTML = '';
    if (emptyState) emptyState.hidden = false;
    return [];
  }

  if (emptyState) emptyState.hidden = true;
  const maxMs = sorted[0][sortBy] || 1;
  container.innerHTML = sorted
    .map((site) => {
      const pct = Math.max(4, Math.round(((site[sortBy] || 0) / maxMs) * 100));
      const domain = escapeHtml(site.domain);
      // Primary display is always active time; tooltip shows time-in-front.
      const time = formatDuration(site.activeMs || 0);
      const title = focusedTimeTitle(site.focusedMs || 0);
      const action = showActions
        ? `<button class="site-row__action" data-domain="${domain}" title="Close open tabs for this domain">Close</button>`
        : '';
      return `
        <li class="site-row">
          <span class="site-row__favicon">${domainInitial(site.domain)}</span>
          <span class="site-row__name" title="${domain}">${domain}</span>
          <span class="site-row__bar-track"><span class="site-row__bar-fill" style="width:${pct}%"></span></span>
          <span class="site-row__time" title="${escapeHtml(title)}">${time}</span>
          ${action}
        </li>`;
    })
    .join('');
  return sorted;
}

function normalizeSiteList(sites) {
  if (Array.isArray(sites)) return sites;
  if (sites && typeof sites === 'object') {
    return Object.entries(sites).map(([domain, stats]) => ({
      domain,
      focusedMs: 0,
      activeMs: 0,
      ...(typeof TabPulseStore !== 'undefined'
        ? TabPulseStore.ensureSiteStats(stats)
        : stats || {}),
    }));
  }
  return [];
}

function sumFocusedMs(sites) {
  return normalizeSiteList(sites).reduce(
    (sum, site) => sum + (site.focusedMs || 0),
    0,
  );
}

function sumActiveMs(sites) {
  return normalizeSiteList(sites).reduce(
    (sum, site) => sum + (site.activeMs || 0),
    0,
  );
}

const TabPulseUI = {
  escapeHtml,
  domainInitial,
  renderRingsChart,
  renderTopSitesList,
  sumFocusedMs,
  sumActiveMs,
};

if (typeof module !== 'undefined') {
  module.exports = TabPulseUI;
} else {
  self.TabPulseUI = TabPulseUI;
}