/**
 * popup.js — renders today's snapshot: rings chart of hourly tab opens,
 * quick stats, and top sites by active time.
 */

function formatDuration(ms) {
  const totalMin = Math.round(ms / 60000);
  if (totalMin < 1) return '<1m';
  if (totalMin < 60) return `${totalMin}m`;
  const h = Math.floor(totalMin / 60);
  const m = totalMin % 60;
  return m ? `${h}h ${m}m` : `${h}h`;
}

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

/**
 * Draws 24 hourly arcs around a circle. Each arc's stroke length
 * (within its slice) maps to that hour's tab-open count relative to the day's max.
 */
function renderRingsChart(svg, hourly) {
  const ns = 'http://www.w3.org/2000/svg';
  svg.innerHTML = '';
  const cx = 100, cy = 100;
  const radius = 78;
  const trackWidth = 10;
  const max = Math.max(1, ...hourly);
  const sliceAngle = 360 / 24;
  const gap = 2.2; // degrees of gap between slices

  for (let h = 0; h < 24; h++) {
    const startAngle = h * sliceAngle + gap / 2 - 90;
    const fullSweep = sliceAngle - gap;

    // track (full slice, dim)
    const track = document.createElementNS(ns, 'path');
    track.setAttribute('d', arcPath(cx, cy, radius, startAngle, startAngle + fullSweep));
    track.setAttribute('class', 'ring-track');
    track.setAttribute('stroke-width', trackWidth);
    svg.appendChild(track);

    // fill (proportional to this hour's count)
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

function arcPath(cx, cy, r, startDeg, endDeg) {
  const toRad = (d) => (d * Math.PI) / 180;
  const x1 = cx + r * Math.cos(toRad(startDeg));
  const y1 = cy + r * Math.sin(toRad(startDeg));
  const x2 = cx + r * Math.cos(toRad(endDeg));
  const y2 = cy + r * Math.sin(toRad(endDeg));
  const largeArc = endDeg - startDeg > 180 ? 1 : 0;
  return `M ${x1} ${y1} A ${r} ${r} 0 ${largeArc} 1 ${x2} ${y2}`;
}

async function init() {
  const data = await TabPulseStore.getAllData();
  const key = TabPulseStore.todayKey();
  const day = data.days[key] || TabPulseStore.emptyDay();

  document.getElementById('todayTabCount').textContent = day.tabsOpened;
  document.getElementById('statMaxConcurrent').textContent = day.maxConcurrent || 0;

  const sites = Object.entries(day.sites || {}).map(([domain, stats]) => ({ domain, ...stats }));
  document.getElementById('statSitesVisited').textContent = sites.length;

  const totalActiveMs = sites.reduce((sum, s) => sum + (s.activeMs || 0), 0);
  document.getElementById('statActiveTime').textContent = formatDuration(totalActiveMs);

  renderRingsChart(document.getElementById('ringsChart'), day.hourly || new Array(24).fill(0));

  const top = sites.sort((a, b) => b.activeMs - a.activeMs).slice(0, 6);
  const list = document.getElementById('topSitesList');
  const emptyState = document.getElementById('emptyState');

  if (top.length === 0) {
    emptyState.hidden = false;
  } else {
    const maxMs = top[0].activeMs || 1;
    list.innerHTML = top
      .map((s) => {
        const pct = Math.max(4, Math.round((s.activeMs / maxMs) * 100));
        const domain = escapeHtml(s.domain);
        return `
          <li class="site-row">
            <span class="site-row__favicon">${domainInitial(s.domain)}</span>
            <span class="site-row__name" title="${domain}">${domain}</span>
            <span class="site-row__bar-track"><span class="site-row__bar-fill" style="width:${pct}%"></span></span>
            <span class="site-row__time">${formatDuration(s.activeMs)}</span>
            <button class="site-row__action" data-domain="${domain}" title="Close open tabs for this domain">Close</button>
          </li>`;
      })
      .join('');
  }

  document.getElementById('openDashboard').addEventListener('click', openDashboard);
  document.getElementById('openDashboardFooter').addEventListener('click', openDashboard);
  list.addEventListener('click', (e) => {
    const domain = e.target.dataset.domain;
    if (!domain) return;
    chrome.runtime.sendMessage({ type: 'closeDomainTabs', domain }, () => {
      window.close();
    });
  });
}

function openDashboard() {
  chrome.tabs.create({ url: chrome.runtime.getURL('dashboard/dashboard.html') });
}

init();
