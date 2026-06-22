document.getElementById('openDashboardBtn').addEventListener('click', () => {
  chrome.tabs.create({
    url: chrome.runtime.getURL('dashboard/dashboard.html'),
  });
});
