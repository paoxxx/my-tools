// Markdown Parser & Live Inline/Block Formatter for RedBook Notes (iPhone Notes style)

export function escapeHTML(str) {
  return String(str)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

/**
 * Converts inline Markdown syntax in a plain-text string into clean safe HTML.
 * Supports: **bold**, __bold__, *italic*, ~~strike~~, ==highlight==, `code`
 */
export function parseInlineMarkdown(plainText) {
  if (!plainText) return "";
  let s = escapeHTML(plainText);

  // Protect inline code spans first so symbols inside backticks aren't parsed
  const codeTokens = [];
  s = s.replace(/`([^`\n]+?)`/g, (_, inner) => {
    const idx = codeTokens.length;
    codeTokens.push(`<code class="md-inline-code">${inner}</code>`);
    return `\uE000CODE${idx}\uE001`;
  });

  // Bold: **text** or __text__
  s = s.replace(/\*\*([^\n*](?:[^\n]*?[^\n*])?)\*\*/g, "<b>$1</b>");
  s = s.replace(/__([^\n_](?:[^\n]*?[^\n_])?)__/g, "<b>$1</b>");

  // Strikethrough: ~~text~~
  s = s.replace(/~~([^\n~](?:[^\n]*?[^\n~])?)~~/g, "<s>$1</s>");

  // Highlight: ==text==
  s = s.replace(/==([^\n=](?:[^\n]*?[^\n=])?)==/g, '<mark class="md-highlight">$1</mark>');

  // Italic: *text* (single asterisk, not inside bold)
  s = s.replace(/(^|[^*])\*([^\s*\n](?:[^\n*]*?[^\s*\n])?)\*(?!\*)/g, "$1<i>$2</i>");

  // Restore inline code spans
  s = s.replace(/\uE000CODE(\d+)\uE001/g, (_, idx) => codeTokens[Number(idx)] || "");
  return s;
}

/**
 * Parses a single plain-text line into a structured note block descriptor
 * (title / heading / quote / checklist / body) with inline Markdown applied.
 */
export function parseMarkdownLine(rawLine, uidFn) {
  const line = String(rawLine ?? "");

  // Horizontal rule (--- or ***) -> clean empty spacing line
  if (/^\s*([-*_])\1{2,}\s*$/.test(line)) {
    return { id: uidFn(), type: "text", style: "body", html: "" };
  }

  // Task checklist: - [ ] or - [x] or * [ ]
  const taskMatch = line.match(/^\s*[-*+]\s+\[([ xX])\]\s*(.*)$/);
  if (taskMatch) {
    return {
      id: uidFn(),
      type: "checklist",
      checked: taskMatch[1].toLowerCase() === "x",
      html: parseInlineMarkdown(taskMatch[2])
    };
  }

  // Title: # Heading 1
  const h1Match = line.match(/^\s*#\s+(.+)$/);
  if (h1Match) {
    return {
      id: uidFn(),
      type: "text",
      style: "title",
      html: parseInlineMarkdown(h1Match[1])
    };
  }

  // Subheading: ## to ######
  const h2Match = line.match(/^\s*#{2,6}\s+(.+)$/);
  if (h2Match) {
    return {
      id: uidFn(),
      type: "text",
      style: "heading",
      html: parseInlineMarkdown(h2Match[1])
    };
  }

  // Blockquote: > text
  const quoteMatch = line.match(/^\s*>\s?(.*)$/);
  if (quoteMatch) {
    return {
      id: uidFn(),
      type: "text",
      style: "quote",
      html: parseInlineMarkdown(quoteMatch[1])
    };
  }

  // Unordered list: - item or * item -> clean iOS bullet "• item"
  const ulMatch = line.match(/^(\s*)[-*+]\s+(.+)$/);
  if (ulMatch) {
    const indent = ulMatch[1].length >= 2 ? "　" : "";
    return {
      id: uidFn(),
      type: "text",
      style: "body",
      html: `${indent}• ${parseInlineMarkdown(ulMatch[2])}`
    };
  }

  // Normal paragraph with inline Markdown formatting
  return {
    id: uidFn(),
    type: "text",
    style: "body",
    html: parseInlineMarkdown(line)
  };
}

/**
 * Checks whether a pasted plain-text string contains Markdown syntax worth transforming.
 */
export function containsMarkdownSyntax(text) {
  if (!text) return false;
  return (
    /(^|\n)\s*#{1,6}\s+\S/.test(text) ||
    /(^|\n)\s*[-*+]\s+\[[ xX]\]/.test(text) ||
    /(^|\n)\s*[-*+]\s+\S/.test(text) ||
    /(^|\n)\s*>\s+\S/.test(text) ||
    /\*\*[^\n*]+\*\*/.test(text) ||
    /__[^\n_]+__/.test(text) ||
    /~~[^\n~]+~~/.test(text) ||
    /==[^\n=]+==/.test(text) ||
    /`[^`\n]+`/.test(text) ||
    /(^|[^*])\*[^\s*\n][^\n*]*\*(?!\*)/.test(text)
  );
}

/**
 * Checks if the beginning of an editable text block matches a live block-level Markdown shortcut
 * (triggered when user types a space after #, ##, -, *, >, [ ], - [ ], etc.).
 * Returns null or { type, style, checked, prefixLength, replacePrefix }
 */
export function detectLiveBlockShortcut(plainText, caretOffset) {
  if (!plainText) return null;
  const beforeCaret = plainText.slice(0, caretOffset);

  // Order matters: check longer prefixes first!
  const rules = [
    { re: /^-\s+\[\s\]\s$/, type: "checklist", checked: false },
    { re: /^-\s+\[[xX]\]\s$/, type: "checklist", checked: true },
    { re: /^\*\s+\[\s\]\s$/, type: "checklist", checked: false },
    { re: /^\*\s+\[[xX]\]\s$/, type: "checklist", checked: true },
    { re: /^\[\s\]\s$/, type: "checklist", checked: false },
    { re: /^\[[xX]\]\s$/, type: "checklist", checked: true },
    { re: /^#\s$/, type: "text", style: "title" },
    { re: /^#{2,6}\s$/, type: "text", style: "heading" },
    { re: /^>\s$/, type: "text", style: "quote" },
    { re: /^[-*]\s$/, type: "text", style: "body", replacePrefix: "• " }
  ];

  for (const r of rules) {
    if (r.re.test(beforeCaret)) {
      return {
        type: r.type,
        style: r.style,
        checked: r.checked,
        prefixLength: beforeCaret.length,
        replacePrefix: r.replacePrefix || ""
      };
    }
  }
  return null;
}

/**
 * Live inline Markdown transform right at the current cursor inside a Text node.
 * Triggers when the user finishes typing closing delimiters: **bold**, __bold__, ~~strike~~, ==mark==, `code`, *italic*
 * Returns true if a DOM replacement was performed.
 */
export function tryLiveInlineMarkdownAtSelection(editableEl) {
  const sel = window.getSelection();
  if (!sel || !sel.rangeCount || !sel.isCollapsed) return false;
  const range = sel.getRangeAt(0);
  const node = range.startContainer;
  if (node.nodeType !== Node.TEXT_NODE || !editableEl.contains(node)) return false;

  const text = node.nodeValue || "";
  const offset = range.startOffset;
  const before = text.slice(0, offset);
  const after = text.slice(offset);

  const patterns = [
    { re: /\*\*([^\n*]+?)\*\*$/, tag: "b", className: "" },
    { re: /__([^\n_]+?)__$/, tag: "b", className: "" },
    { re: /~~([^\n~]+?)~~$/, tag: "s", className: "" },
    { re: /==([^\n=]+?)==$/, tag: "mark", className: "md-highlight" },
    { re: /`([^`\n]+?)`$/, tag: "code", className: "md-inline-code" },
    // Single *italic* (only match when preceded by start or non-asterisk)
    { re: /(?:^|[^*])(\*([^\s*\n](?:[^\n*]*?[^\s*\n])?)\*)$/, tag: "i", className: "", groupIndex: 2, fullMatchGroup: 1 }
  ];

  for (const p of patterns) {
    const m = before.match(p.re);
    if (!m) continue;

    const fullToken = p.fullMatchGroup ? m[p.fullMatchGroup] : m[0];
    const innerText = p.groupIndex ? m[p.groupIndex] : m[1];
    if (!innerText) continue;

    const tokenStart = before.length - fullToken.length;
    const prefixText = before.slice(0, tokenStart);

    const parent = node.parentNode;
    if (!parent) return false;

    const frag = document.createDocumentFragment();
    if (prefixText) {
      frag.appendChild(document.createTextNode(prefixText));
    }

    const formattedEl = document.createElement(p.tag);
    if (p.className) formattedEl.className = p.className;
    formattedEl.textContent = innerText;
    frag.appendChild(formattedEl);

    // Insert a trailing text node (zero-width space if empty after) so next keystrokes exit the bold/italic tag cleanly
    const trailingText = after.length > 0 ? after : "\u200B";
    const afterNode = document.createTextNode(trailingText);
    frag.appendChild(afterNode);

    parent.replaceChild(frag, node);

    const newRange = document.createRange();
    const caretPos = after.length > 0 ? 0 : 1;
    newRange.setStart(afterNode, caretPos);
    newRange.collapse(true);
    sel.removeAllRanges();
    sel.addRange(newRange);
    return true;
  }

  return false;
}
