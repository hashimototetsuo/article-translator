chrome.action.onClicked.addListener(async (tab) => {
  if (!tab.url || tab.url.startsWith("chrome://") || tab.url.startsWith("chrome-extension://")) {
    return;
  }

  try {
    await chrome.scripting.executeScript({
      target: { tabId: tab.id },
      files: ["lib/Readability.js", "content.js"],
    });

    const results = await chrome.tabs.sendMessage(tab.id, { action: "extract" });

    if (!results || !results.blocks || results.blocks.length === 0) {
      await chrome.scripting.executeScript({
        target: { tabId: tab.id },
        func: () => {
          alert("記事の本文を抽出できませんでした。記事ページで実行してください。");
        },
      });
      return;
    }

    await chrome.storage.local.set({
      _articleData: {
        title: results.title,
        blocks: results.blocks,
        siteName: results.siteName,
        sourceUrl: tab.url,
      },
    });

    chrome.tabs.create({
      url: chrome.runtime.getURL("reader.html"),
    });
  } catch (err) {
    console.error("Article Translator error:", err);
  }
});
