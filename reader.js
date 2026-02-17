document.addEventListener("DOMContentLoaded", async () => {
  const titleEl = document.getElementById("articleTitle");
  const contentEl = document.getElementById("articleContent");
  const statusEl = document.getElementById("status");
  const siteNameEl = document.getElementById("siteName");
  const sourceLinkEl = document.getElementById("sourceLink");

  const { _articleData: data } = await chrome.storage.local.get("_articleData");
  if (!data) {
    showError("記事データが見つかりません。記事ページでアイコンをクリックしてください。");
    return;
  }

  chrome.storage.local.remove("_articleData");

  siteNameEl.textContent = data.siteName || "";
  sourceLinkEl.href = data.sourceUrl || "#";
  titleEl.textContent = data.title || "無題";
  document.title = `翻訳: ${data.title || "記事"}`;

  const { apiKey } = await chrome.storage.sync.get("apiKey");
  if (!apiKey) {
    showError("APIキーが設定されていません。拡張機能の設定ページでAnthropic APIキーを入力してください。");
    const link = document.createElement("a");
    link.href = chrome.runtime.getURL("options.html");
    link.target = "_blank";
    link.textContent = "設定ページを開く";
    link.style.cssText = "display:block;margin-top:12px;color:#4a90d9;";
    statusEl.appendChild(link);
    return;
  }

  // Render original blocks as placeholders, then translate
  renderBlocks(data.blocks, contentEl);

  try {
    await translateBlocks(data.blocks, apiKey, contentEl, statusEl);
  } catch (err) {
    showError(`翻訳エラー: ${err.message}`);
  }
});

function showError(message) {
  const statusEl = document.getElementById("status");
  statusEl.className = "reader-status error";
  statusEl.innerHTML = `<span>${message}</span>`;
}

/**
 * Render extracted blocks as HTML elements with loading state
 */
function renderBlocks(blocks, container) {
  container.innerHTML = "";
  blocks.forEach((block, i) => {
    const el = createBlockElement(block);
    el.dataset.blockIndex = i;
    el.classList.add("block-loading");
    container.appendChild(el);
  });
}

function createBlockElement(block) {
  const tagMap = {
    h1: "h1", h2: "h2", h3: "h3", h4: "h4", h5: "h5", h6: "h6",
    p: "p",
    blockquote: "blockquote",
    li: "li",
    pre: "pre",
    figcaption: "p",
  };
  const tag = tagMap[block.type] || "p";
  const el = document.createElement(tag);
  el.textContent = block.text;

  if (block.type === "figcaption") {
    el.style.fontSize = "0.85em";
    el.style.color = "#666";
    el.style.textAlign = "center";
  }

  return el;
}

/**
 * Build a plain text representation for translation.
 * Use numbered markers so we can map translated lines back to blocks.
 * Format: "[0] text\n[1] text\n..."
 */
function buildTranslationText(blocks) {
  return blocks
    .filter((b) => b.type !== "pre") // Don't translate code blocks
    .map((b, i) => `[${i}] ${b.text}`)
    .join("\n");
}

/**
 * Translate all blocks in a single API call using streaming.
 * Sends plain text with numbered markers, parses response to update each block.
 */
async function translateBlocks(blocks, apiKey, contentEl, statusEl) {
  // Filter out code blocks from translation
  const translatableIndices = [];
  blocks.forEach((b, i) => {
    if (b.type !== "pre") translatableIndices.push(i);
  });

  const translationInput = translatableIndices
    .map((i) => `[${i}] ${blocks[i].text}`)
    .join("\n");

  const response = await fetch("https://api.anthropic.com/v1/messages", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "x-api-key": apiKey,
      "anthropic-version": "2023-06-01",
      "anthropic-dangerous-direct-browser-access": "true",
    },
    body: JSON.stringify({
      model: "claude-sonnet-4-5-20250929",
      max_tokens: 8192,
      stream: true,
      messages: [
        {
          role: "user",
          content: `以下のテキストを日本語に翻訳してください。

ルール:
- 各行は [番号] に続くテキストです。番号マーカーはそのまま保持してください
- テキスト部分のみを自然な日本語に翻訳してください
- 固有名詞は適切にカタカナ表記してください
- 技術用語は一般的な日本語訳がある場合はそれを使い、ない場合はそのまま残してください
- 翻訳結果のみを出力してください。説明や前置きは不要です
- 各翻訳行のフォーマット: [番号] 翻訳テキスト

${translationInput}`,
        },
      ],
    }),
  });

  if (!response.ok) {
    const errorData = await response.json().catch(() => ({}));
    throw new Error(errorData.error?.message || `API Error: ${response.status}`);
  }

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  let fullText = "";

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;

    buffer += decoder.decode(value, { stream: true });

    const lines = buffer.split("\n");
    buffer = lines.pop() || "";

    for (const line of lines) {
      if (!line.startsWith("data: ")) continue;
      const data = line.slice(6);
      if (data === "[DONE]") continue;

      try {
        const event = JSON.parse(data);

        if (event.type === "content_block_delta" && event.delta?.text) {
          fullText += event.delta.text;
          // Parse completed lines and update blocks in real-time
          applyTranslations(fullText, contentEl);
        }

        if (event.type === "message_stop") {
          statusEl.className = "reader-status hidden";
        }
      } catch {
        // Skip malformed JSON
      }
    }
  }

  // Final apply
  applyTranslations(fullText, contentEl);
  statusEl.className = "reader-status hidden";

  // Remove loading state from any remaining blocks
  contentEl.querySelectorAll(".block-loading").forEach((el) => {
    el.classList.remove("block-loading");
  });
}

/**
 * Parse the streamed translation text and update DOM blocks in place.
 */
function applyTranslations(text, contentEl) {
  // Match lines like "[0] translated text"
  const lineRegex = /\[(\d+)\]\s*(.*)/g;
  let match;

  while ((match = lineRegex.exec(text)) !== null) {
    const index = parseInt(match[1], 10);
    const translated = match[2].trim();

    if (!translated) continue;

    const blockEl = contentEl.querySelector(`[data-block-index="${index}"]`);
    if (blockEl) {
      blockEl.textContent = translated;
      blockEl.classList.remove("block-loading");
    }
  }
}
