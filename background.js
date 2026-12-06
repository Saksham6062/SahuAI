// SahuAI - open the full app in a new browser tab when the toolbar icon is clicked.
chrome.action.onClicked.addListener(function () {
  chrome.tabs.create({ url: chrome.runtime.getURL('index.html') });
});
