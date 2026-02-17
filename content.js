chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
  if (request.action === "extract") {
    try {
      const reader = new Readability(document);
      const article = reader.parse();

      if (article && article.blocks && article.blocks.length > 0) {
        sendResponse({
          title: article.title,
          blocks: article.blocks,
          siteName: article.siteName,
        });
      } else {
        sendResponse(null);
      }
    } catch (e) {
      console.error("Readability extraction failed:", e);
      sendResponse(null);
    }
  }
  return true;
});
