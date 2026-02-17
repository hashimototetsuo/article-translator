document.addEventListener("DOMContentLoaded", async () => {
  const apiKeyInput = document.getElementById("apiKey");
  const saveBtn = document.getElementById("saveBtn");
  const messageEl = document.getElementById("message");

  // Load saved key
  const { apiKey } = await chrome.storage.sync.get("apiKey");
  if (apiKey) {
    apiKeyInput.value = apiKey;
  }

  saveBtn.addEventListener("click", async () => {
    const key = apiKeyInput.value.trim();

    if (!key) {
      showMessage("APIキーを入力してください。", "error");
      return;
    }

    if (!key.startsWith("sk-ant-")) {
      showMessage("Anthropic APIキーは sk-ant- で始まります。正しいキーを入力してください。", "error");
      return;
    }

    await chrome.storage.sync.set({ apiKey: key });
    showMessage("保存しました。", "success");
  });

  function showMessage(text, type) {
    messageEl.textContent = text;
    messageEl.className = `message ${type}`;
    setTimeout(() => {
      messageEl.className = "message";
    }, 3000);
  }
});
