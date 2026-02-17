/**
 * Simplified article extractor inspired by Mozilla's Readability.js
 * Extracts the main article content from a web page.
 */
(function () {
  "use strict";

  const UNLIKELY_CANDIDATES =
    /banner|breadcrumbs|combx|comment|community|cover-wrap|disqus|extra|footer|gdpr|header|legends|menu|related|remark|replies|rss|sharedaddy|sidebar|skyscraper|social|sponsor|supplemental|ad-break|agegate|pagination|pager|popup|yom-hierarchical-breadcrumbs|share|sharing|newsletter|signup|subscribe|widget|toolbar|nav/i;

  const LIKELY_CANDIDATES =
    /and|article|body|column|content|main|shadow|entry|post|text|blog|story/i;

  const POSITIVE_SCORE =
    /article|body|content|entry|hentry|h-entry|main|page|pagination|post|text|blog|story/i;

  const NEGATIVE_SCORE =
    /hidden|banner|combx|comment|com-|contact|foot|footer|footnote|gdpr|masthead|media|meta|outbrain|promo|related|scroll|share|shoutbox|sidebar|skyscraper|sponsor|shopping|tags|tool|widget|social|newsletter|signup|subscribe/i;

  const REMOVE_SELECTORS = [
    "script", "style", "noscript", "iframe", "svg",
    "nav", "aside", "footer", "header",
    "form", "button", "input", "select", "textarea",
    ".sidebar", ".comments", ".ad", ".advertisement",
    "[role='banner']", "[role='navigation']", "[role='complementary']",
    "[role='search']", "[aria-hidden='true']",
    ".share", ".sharing", ".social", ".sns",
    ".newsletter", ".signup", ".subscribe",
    ".related", ".recommend", ".popular",
    ".breadcrumb", ".pagination", ".pager",
    ".author-bio", ".author-info",
    ".tag-list", ".tags", ".category",
  ].join(", ");

  function Readability(doc) {
    this._doc = doc;
  }

  Readability.prototype = {
    parse: function () {
      const doc = this._doc.cloneNode(true);

      this._removeNodes(doc, REMOVE_SELECTORS);

      let articleContent = this._findArticleContent(doc);
      if (!articleContent) return null;

      this._cleanContent(articleContent);

      // Extract structured text blocks instead of raw HTML
      const blocks = this._extractBlocks(articleContent);

      return {
        title: this._getTitle(this._doc),
        content: articleContent.innerHTML,
        blocks: blocks,
        siteName: this._getSiteName(this._doc),
      };
    },

    _removeNodes: function (doc, selector) {
      const nodes = doc.querySelectorAll(selector);
      for (const node of nodes) {
        node.remove();
      }
    },

    _findArticleContent: function (doc) {
      const articles = doc.querySelectorAll("article");
      if (articles.length === 1) return articles[0];

      const main = doc.querySelector('[role="main"], main');
      if (main) return main;

      const commonSelectors = [
        ".post-content", ".entry-content", ".article-content",
        ".article-body", ".post-body", ".story-body",
        "#article-body", "#article-content", "#post-content",
        ".content-body", ".article__body", ".article__content",
        "[itemprop='articleBody']",
      ];
      for (const sel of commonSelectors) {
        const el = doc.querySelector(sel);
        if (el && el.textContent.trim().length > 200) return el;
      }

      return this._scoreBased(doc);
    },

    _scoreBased: function (doc) {
      const candidates = [];
      const paragraphs = doc.querySelectorAll("p");
      if (paragraphs.length === 0) return this._findLargestTextBlock(doc);

      const scoreMap = new Map();

      for (const p of paragraphs) {
        const text = p.textContent.trim();
        if (text.length < 25) continue;

        let parent = p.parentElement;
        if (!parent) continue;
        let grandParent = parent.parentElement;

        if (!scoreMap.has(parent)) {
          scoreMap.set(parent, this._initializeScore(parent));
          candidates.push(parent);
        }
        if (grandParent && !scoreMap.has(grandParent)) {
          scoreMap.set(grandParent, this._initializeScore(grandParent));
          candidates.push(grandParent);
        }

        let score = 1;
        score += text.split(",").length;
        score += text.split("\u3001").length;
        score += Math.min(Math.floor(text.length / 100), 3);

        scoreMap.set(parent, (scoreMap.get(parent) || 0) + score);
        if (grandParent) {
          scoreMap.set(grandParent, (scoreMap.get(grandParent) || 0) + score / 2);
        }
      }

      if (candidates.length === 0) return this._findLargestTextBlock(doc);

      let bestCandidate = null;
      let bestScore = -Infinity;
      for (const candidate of candidates) {
        const score = scoreMap.get(candidate) || 0;
        if (score > bestScore) {
          bestScore = score;
          bestCandidate = candidate;
        }
      }
      return bestCandidate;
    },

    _initializeScore: function (el) {
      let score = 0;
      const tag = el.tagName;
      if (tag === "ARTICLE") score += 10;
      else if (tag === "SECTION") score += 5;
      else if (tag === "DIV") score += 5;
      else if (tag === "BLOCKQUOTE" || tag === "FIGURE") score += 3;

      const className = (el.className || "") + " " + (el.id || "");
      if (POSITIVE_SCORE.test(className)) score += 25;
      if (NEGATIVE_SCORE.test(className)) score -= 25;
      return score;
    },

    _findLargestTextBlock: function (doc) {
      const divs = doc.querySelectorAll("div, section");
      let best = null;
      let bestLen = 0;
      for (const div of divs) {
        const len = div.textContent.trim().length;
        if (len > bestLen) {
          bestLen = len;
          best = div;
        }
      }
      return best;
    },

    _cleanContent: function (el) {
      // Remove elements matching negative patterns
      const allElements = el.querySelectorAll("*");
      const toRemove = [];
      for (const node of allElements) {
        const matchString = (node.className || "") + " " + (node.id || "");
        if (
          UNLIKELY_CANDIDATES.test(matchString) &&
          !LIKELY_CANDIDATES.test(matchString) &&
          node.tagName !== "BODY" &&
          node.tagName !== "HTML"
        ) {
          toRemove.push(node);
        }
      }
      for (const node of toRemove) node.remove();

      // Remove link-only elements (e.g. SNS share buttons)
      const links = el.querySelectorAll("a");
      for (const a of links) {
        const text = a.textContent.trim();
        const parent = a.parentElement;
        if (parent && parent.children.length <= 2 && parent.textContent.trim() === text && text.length < 30) {
          // Check if parent is just a wrapper for this link (likely a button)
          const parentTag = parent.tagName;
          if (parentTag === "LI" || parentTag === "DIV" || parentTag === "SPAN") {
            const siblingText = parent.textContent.replace(text, "").trim();
            if (siblingText.length < 5) {
              // Likely a standalone link/button, not inline article text
            }
          }
        }
      }

      // Remove empty elements
      const empties = el.querySelectorAll("div, span, p, section");
      for (const node of empties) {
        if (
          node.textContent.trim() === "" &&
          !node.querySelector("img, video, picture, figure")
        ) {
          node.remove();
        }
      }

      // Remove inline styles, class, id
      const styled = el.querySelectorAll("[style]");
      for (const node of styled) node.removeAttribute("style");
      const withClass = el.querySelectorAll("[class], [id]");
      for (const node of withClass) {
        node.removeAttribute("class");
        node.removeAttribute("id");
      }
    },

    /**
     * Extract text blocks with their semantic type (h1-h6, p, li, blockquote, etc.)
     * This gives clean text without HTML noise.
     */
    _extractBlocks: function (el) {
      const blocks = [];
      const seen = new Set();

      const walk = (node) => {
        if (!node || seen.has(node)) return;

        for (const child of node.children) {
          const tag = child.tagName;
          const text = child.textContent.trim();

          if (!text) continue;
          if (seen.has(child)) continue;

          // Heading
          if (/^H[1-6]$/.test(tag)) {
            seen.add(child);
            blocks.push({ type: tag.toLowerCase(), text: text });
            continue;
          }

          // Paragraph
          if (tag === "P") {
            seen.add(child);
            blocks.push({ type: "p", text: text });
            continue;
          }

          // Blockquote
          if (tag === "BLOCKQUOTE") {
            seen.add(child);
            blocks.push({ type: "blockquote", text: text });
            continue;
          }

          // List items
          if (tag === "LI") {
            seen.add(child);
            blocks.push({ type: "li", text: text });
            continue;
          }

          // Pre/code
          if (tag === "PRE") {
            seen.add(child);
            blocks.push({ type: "pre", text: text });
            continue;
          }

          // Figure caption
          if (tag === "FIGCAPTION") {
            seen.add(child);
            blocks.push({ type: "figcaption", text: text });
            continue;
          }

          // For containers (div, section, article, ul, ol, etc.), recurse
          if (child.children && child.children.length > 0) {
            walk(child);
          } else if (text.length > 20) {
            // Leaf text node in a container
            seen.add(child);
            blocks.push({ type: "p", text: text });
          }
        }
      };

      walk(el);

      // If no blocks extracted, fall back to splitting textContent
      if (blocks.length === 0) {
        const text = el.textContent.trim();
        if (text) {
          const paragraphs = text.split(/\n\s*\n/);
          for (const p of paragraphs) {
            const trimmed = p.trim();
            if (trimmed) blocks.push({ type: "p", text: trimmed });
          }
        }
      }

      return blocks;
    },

    _getTitle: function (doc) {
      const ogTitle = doc.querySelector('meta[property="og:title"]');
      if (ogTitle && ogTitle.content) return ogTitle.content.trim();

      const h1 = doc.querySelector("h1");
      if (h1 && h1.textContent.trim().length > 0) return h1.textContent.trim();

      const title = doc.querySelector("title");
      if (title) {
        let text = title.textContent.trim();
        text = text.replace(/\s*[|\-\u2013\u2014]\s*[^|\-\u2013\u2014]*$/, "");
        return text;
      }
      return "";
    },

    _getSiteName: function (doc) {
      const meta = doc.querySelector(
        'meta[property="og:site_name"], meta[name="application-name"]'
      );
      if (meta && meta.content) return meta.content.trim();
      return doc.location ? doc.location.hostname : "";
    },
  };

  if (typeof module !== "undefined" && module.exports) {
    module.exports = Readability;
  } else {
    window.Readability = Readability;
  }
})();
