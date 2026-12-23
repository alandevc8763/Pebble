//Chrome opens the panel itself, so a click never waits for this worker to wake up
chrome.runtime.onInstalled.addListener(() => {
  void chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true })
})
