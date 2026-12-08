// Mark bold text that acts as a label, e.g. "**原因**：..." or "✅ **包含了**：...",
// so it can be styled differently from inline emphasis. A label must start its
// block (only whitespace or emoji before it) and be directly followed by "：" or ":".

// Left nav: the open / collapsed state of each section as the reader last saw it.
// Kept in mem only, so it survives instant navigation between pages but is gone
// after a refresh.
const navChoice = new Map();

// Expandable figure: ![…](x.svg){ width="100%" .expandable } gets a framed box with an
// expand button (top right); the button shows the image full screen. Esc, a click on the
// backdrop, or ✕ closes it. On GitHub the image just shows as a normal image.
const EXPAND_ICON = `<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M15 3h6v6M9 21H3v-6M21 3l-7 7M3 21l7-7"/></svg>`;
function openExpanded(img) {
  const ov = document.createElement("div");
  ov.className = "doc-expand-overlay";
  const big = document.createElement("img");
  big.src = img.currentSrc || img.src;
  big.alt = img.alt;
  big.className = "doc-expand-full";
  const ratio = (img.naturalWidth || img.width) / (img.naturalHeight || img.height);
  big.style.width = Math.min(innerWidth * 0.96, innerHeight * 0.92 * ratio) + "px";
  const close = document.createElement("button");
  close.type = "button";
  close.className = "doc-expand-close";
  close.setAttribute("aria-label", "關閉");
  close.textContent = "✕";
  ov.append(big, close);
  const onKey = (e) => { if (e.key === "Escape") shut(); };
  const shut = () => { ov.remove(); document.body.style.overflow = ""; document.removeEventListener("keydown", onKey); };
  ov.addEventListener("click", (e) => { if (e.target !== big) shut(); });
  document.addEventListener("keydown", onKey);
  document.body.style.overflow = "hidden";
  document.body.append(ov);
}

document$.subscribe(() => {
  // External links: not this host, and not the published site either (so a link
  // to https://megleet.github.io/tech-docs/ stays internal on localhost too).
  // Checked in JS, because the theme rewrites every href to a full URL at runtime.
  const siteURL = "https://megleet.github.io/tech-docs/";
  document.querySelectorAll(".md-typeset a[href]").forEach((a) => {
    const ext = a.host !== "" && a.host !== location.host && !a.href.startsWith(siteURL);
    a.classList.toggle("doc-ext-link", ext);
  });

  // Expandable figures (see openExpanded above)
  document.querySelectorAll(".md-typeset img.expandable").forEach((img) => {
    if (img.closest(".doc-expand")) return;
    const p = img.parentElement;
    const box = document.createElement("div");
    box.className = "doc-expand";
    p.parentNode.insertBefore(box, p);
    box.append(img);
    if (!p.textContent.trim() && !p.children.length) p.remove();
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "doc-expand-btn";
    btn.title = "展開";
    btn.setAttribute("aria-label", "展開");
    btn.innerHTML = EXPAND_ICON;
    btn.addEventListener("click", () => openExpanded(img));
    box.append(btn);
    // the whole image opens too, and a caption tells the reader it can be enlarged;
    // caption text = the image title: ![alt](x.svg "本章mindmap"){ .expandable }
    img.addEventListener("click", () => openExpanded(img));
    const cap = document.createElement("div");
    cap.className = "doc-expand-cap";
    cap.textContent = (img.title ? `🗺️ ${img.title} · ` : "") + "點圖放大";
    box.append(cap);
  });

  // Figure next to the 目錄 list: ![…](x.svg){ .toc-side } right after the list puts the
  // list on the left and the figure on the right; the 目錄 label stays above both, so
  // the figure's top lines up with the first list item
  document.querySelectorAll(".md-typeset img.toc-side").forEach((img) => {
    if (img.closest(".doc-toc-row")) return;
    const fig = img.closest(".doc-expand") || img.closest("p");
    const list = fig && fig.previousElementSibling;
    if (!list || !/^(UL|OL)$/.test(list.tagName)) return;
    const row = document.createElement("div");
    row.className = "doc-toc-row";
    const col = document.createElement("div");
    col.className = "doc-toc-col";
    const label = list.previousElementSibling;
    if (label && label.tagName === "P" && label.textContent.trim() === "目錄") label.classList.add("doc-toc-label");
    list.parentNode.insertBefore(row, list);
    col.append(list);
    row.append(col, fig);
  });

  // Move the page icon (rendered hidden by overrides/main.html) in front of the h1.
  const icon = document.querySelector(".md-content .doc-page-icon");
  const h1 = document.querySelector(".md-content .md-typeset h1");
  if (icon && h1 && !h1.querySelector(".doc-page-icon")) {
    icon.hidden = false;
    h1.prepend(icon);
  }

  // Tables / images that belong to a bullet: the editor breaks block content
  // indented under a bullet, so the Markdown keeps it at top level right after
  // the list, and JS moves it into the list's last item.
  // - Table: put <span class="in-bullet"></span> in any cell.
  // - Image: add .in-bullet to its attr list, ![...](x.svg){ width="100%" .in-bullet }.
  // - Note (> [!NOTE] etc.): put <span class="in-bullet"></span> anywhere in its text.
  // - Bullet in the middle of a list: end the list after that bullet, put the
  //   table / image / note, then continue the list. The two lists are joined back into one.
  document.querySelectorAll(".md-typeset .in-bullet").forEach((mark) => {
    const wrap = mark.tagName === "IMG" ? mark.closest("p") || mark
      : mark.closest(".md-typeset__scrollwrap") || mark.closest(".md-typeset__table") || mark.closest("table")
        || mark.closest(".admonition");
    if (!wrap) return;
    const list = wrap.previousElementSibling;
    if (!list || !/^(UL|OL)$/.test(list.tagName) || !list.lastElementChild) return;
    const item = list.lastElementChild;
    item.append(wrap);
    wrap.classList.add("doc-in-bullet");
    // .in-sub: indent the image to the sub-bullets' text (bullet has a nested list)
    if (mark.classList.contains("in-sub")) {
      const sub = item.querySelector(":scope > ul > li, :scope > ol > li");
      if (sub) {
        const px = sub.getBoundingClientRect().left - item.getBoundingClientRect().left;
        wrap.style.marginLeft = (px / parseFloat(getComputedStyle(item).fontSize)) + "em";
      }
    }
    const rest = list.nextElementSibling;
    if (rest && rest.tagName === list.tagName) {
      list.append(...rest.children);
      rest.remove();
    }
  });

  // Short columns: <span class="col-fit"></span> in a header cell makes that
  // column only as wide as its content (CSS .doc-col-fit), so long columns get the space
  document.querySelectorAll(".md-typeset th .col-fit").forEach((mark) => {
    const th = mark.closest("th");
    const table = th.closest("table");
    const i = th.cellIndex;
    table.querySelectorAll("tr").forEach((tr) => {
      if (tr.cells[i]) tr.cells[i].classList.add("doc-col-fit");
    });
  });

  // Grouped tables: a tag with "doc-group" starts a group. Every group-column
  // cell of that group gets the tag's background color (as a CSS var, so dark
  // mode still works); cells after the first hide their top line.
  document.querySelectorAll(".md-typeset table").forEach((table) => {
    if (!table.querySelector(".doc-group")) return;
    let bg = null;
    let fg = null;
    table.querySelectorAll("tbody tr").forEach((tr) => {
      const cell = tr.cells[0];
      if (!cell) return;
      const tag = cell.querySelector(".doc-group");
      if (tag) {
        const color = [...tag.classList].find((c) => c.startsWith("doc-tag-"));
        bg = color ? `var(--${color}-bg)` : null;
        fg = color ? `var(--${color})` : null;
      } else if (bg) {
        cell.classList.add("doc-group-cont");
      }
      if (bg) cell.style.backgroundColor = bg;
      // The item name in the second column takes the group's color
      const item = tr.cells[1];
      if (fg && item && !item.querySelector(".doc-group-item")) {
        const box = document.createElement("span");
        box.className = "doc-group-item";
        box.style.setProperty("--doc-group-fg", fg);
        box.append(...item.childNodes);
        item.append(box);
      }
    });
  });

  // Analogy: turn a leading "比喻：" in <span class="analogy"> into a small tag.
  document.querySelectorAll(".md-typeset .analogy").forEach((el) => {
    const first = el.firstChild;
    if (!first || first.nodeType !== Node.TEXT_NODE || !first.data.startsWith("比喻：")) return;
    first.data = first.data.slice(3);
    const tag = document.createElement("span");
    tag.className = "analogy-tag";
    tag.textContent = "比喻";
    el.prepend(tag);
  });

  // On the home page, give each link to a site page that page's nav icon.
  if (document.querySelector(".md-content [data-link-icons]")) {
    const iconByPath = new Map();
    document.querySelectorAll(".md-nav--primary a.md-nav__link[href]").forEach((a) => {
      const svg = a.querySelector(":scope > svg");
      if (svg) iconByPath.set(new URL(a.href).pathname, svg);
    });
    document.querySelectorAll(".md-content .md-typeset a[href]").forEach((a) => {
      const path = new URL(a.href).pathname;
      if (path === location.pathname) return; // skip ¶ permalinks and other same-page links
      const svg = iconByPath.get(path);
      if (!svg || a.querySelector(".doc-link-icon")) return;
      const icon = document.createElement("span");
      icon.className = "doc-link-icon";
      icon.append(svg.cloneNode(true));
      a.prepend(icon);
    });
  }

  // Show the code block language (from its "language-xxx" class) as a small label,
  // unless the block already has a title bar.
  document.querySelectorAll('.md-typeset div.highlight[class*="language-"]').forEach((block) => {
    const lang = [...block.classList].find((c) => c.startsWith("language-"));
    if (lang && lang !== "language-text" && !block.querySelector(".filename")) {
      block.dataset.lang = lang.slice(9);
    }
  });

  // Shell blocks: Pygments leaves commands as plain text, so color them here.
  // On each line the first word is the command (blue), the rest are arguments
  // (green), stopping at a comment.
  const shellLangs = new Set(["bash", "sh", "shell", "zsh", "console"]);
  document.querySelectorAll(".md-typeset div.highlight[data-lang]").forEach((block) => {
    if (!shellLangs.has(block.dataset.lang) || block.dataset.shColored) return;
    block.dataset.shColored = "true";
    block.querySelectorAll('code > span[id^="__span"]').forEach((line) => {
      let first = true;
      for (const node of [...line.childNodes]) {
        if (node.nodeType === Node.ELEMENT_NODE) {
          if (node.tagName === "A") continue; // line anchor
          if (/^c/.test(node.className)) break; // comment
        }
        const text = node.textContent;
        if (!text.trim()) continue;
        const frag = document.createDocumentFragment();
        for (const part of text.split(/(\s+)/)) {
          if (!part) continue;
          if (!part.trim()) {
            frag.append(part);
            continue;
          }
          const span = document.createElement("span");
          span.className = first ? "doc-sh-cmd" : "doc-sh-arg";
          span.textContent = part;
          frag.append(span);
          first = false;
        }
        node.replaceWith(frag);
      }
    });
  });

  // C / C++: Pygments leaves calls, parameters and #define parts uncategorized.
  // Split "#define NAME value" (directive purple, macro blue, numbers teal),
  // mark names followed by "(" as calls, and names in a function definition's
  // parameter list (followed by "," or ")") as parameters.
  const cLangs = new Set(["c", "cpp", "c++", "h", "hpp"]);
  const isBlank = (n) => n && n.nodeType === Node.ELEMENT_NODE ? n.classList.contains("w") : n && !n.textContent.trim();
  const nextToken = (n) => {
    let s = n.nextSibling;
    while (s && isBlank(s)) s = s.nextSibling;
    return s;
  };
  document.querySelectorAll(".md-typeset div.highlight[data-lang]").forEach((block) => {
    if (!cLangs.has(block.dataset.lang) || block.dataset.cColored) return;
    block.dataset.cColored = "true";

    block.querySelectorAll(".cp").forEach((cp) => {
      const m = cp.textContent.match(/^(#\s*define)(\s+)(\w+)(.*)$/s);
      if (!m) return;
      const [, directive, gap, macro, rest] = m;
      const macroSpan = document.createElement("span");
      macroSpan.className = "doc-hl-macro";
      macroSpan.textContent = macro;
      const restFrag = document.createDocumentFragment();
      for (const part of rest.split(/(\b\d+\b)/)) {
        if (!part) continue;
        if (/^\d+$/.test(part)) {
          const num = document.createElement("span");
          num.className = "mi";
          num.textContent = part;
          restFrag.append(num);
        } else {
          restFrag.append(part);
        }
      }
      cp.textContent = directive;
      cp.after(gap, macroSpan, restFrag);
    });

    block.querySelectorAll(".n").forEach((name) => {
      const next = nextToken(name);
      if (next && next.textContent.trimStart().startsWith("(")) name.classList.add("doc-hl-call");
    });

    block.querySelectorAll(".nf").forEach((fn) => {
      let tok = nextToken(fn);
      if (!tok || !tok.textContent.trimStart().startsWith("(")) return;
      let depth = 0;
      for (; tok; tok = tok.nextSibling) {
        for (const ch of tok.textContent) {
          if (ch === "(") depth++;
          if (ch === ")") depth--;
        }
        if (tok.classList?.contains("n") && depth === 1) {
          const after = nextToken(tok);
          if (after && /^[,)]/.test(after.textContent.trimStart())) {
            tok.classList.remove("doc-hl-call");
            tok.classList.add("doc-hl-param");
          }
        }
        if (depth <= 0) break;
      }
    });
  });

  // Directory trees (any code block drawn with ├ └ │): gray branches,
  // blue directories (ending in "/"), gray "<-- ..." and "(...)" notes;
  // notes on a directory line are teal, so they stand out from file notes.
  document.querySelectorAll(".md-typeset div.highlight").forEach((block) => {
    if (block.dataset.treeColored || !/[├└│]/.test(block.textContent)) return;
    block.dataset.treeColored = "true";
    const span = (cls, text) => {
      const el = document.createElement("span");
      el.className = cls;
      el.textContent = text;
      return el;
    };
    block.querySelectorAll('code > span[id^="__span"]').forEach((line) => {
      const anchor = line.querySelector(":scope > a");
      let text = [...line.childNodes].filter((n) => n !== anchor).map((n) => n.textContent).join("");
      const newline = text.endsWith("\n") ? "\n" : "";
      text = text.replace(/\n$/, "");
      const noteAt = text.search(/\s+(<--|[(（])/);
      const body = noteAt === -1 ? text : text.slice(0, noteAt);
      const note = noteAt === -1 ? "" : text.slice(noteAt);
      line.replaceChildren(...(anchor ? [anchor] : []));
      // Walk the line piece by piece so side-by-side trees color correctly too.
      // A bare "/" is the root directory only at the start or right after a branch;
      // elsewhere (e.g. "mnt / pid") it is just a separator.
      let atNodeStart = true;
      let lastIsDir = false;
      for (const [piece, branch, word] of body.matchAll(/([│├└─]+)|(\S+)|\s+/g)) {
        if (branch) {
          line.append(span("doc-tree-branch", piece));
          atNodeStart = true;
        } else if (word) {
          const isDir = word === "/" ? atNodeStart : word.endsWith("/");
          line.append(span(isDir ? "doc-tree-dir" : "doc-tree-file", piece));
          atNodeStart = false;
          lastIsDir = isDir;
        } else {
          line.append(piece);
          if (piece.length >= 2) atNodeStart = true; // a wide gap starts a new column
        }
      }
      if (note) line.append(span(lastIsDir ? "doc-tree-note doc-tree-dir-note" : "doc-tree-note", note));
      line.append(newline);
    });
  });

  const onlyEmojiOrSpace = /^[\s\p{Extended_Pictographic}️]*$/u;
  // A label is bold text at the start of a list item, followed by a colon,
  // optionally with a "（…）" note in between. Bold lead-ins of plain paragraphs stay black.
  document.querySelectorAll(".md-typeset li strong").forEach((el) => {
    let after = "";
    for (let n = el.nextSibling; n && after.length < 80; n = n.nextSibling) after += n.textContent;
    if (!/^\s*(（[^）]*）)?\s*[：:]/.test(after)) return;
    let before = "";
    for (let n = el.previousSibling; n; n = n.previousSibling) before = n.textContent + before;
    if (onlyEmojiOrSpace.test(before)) el.classList.add("doc-label");
  });

  // A bullet whose label starts with a circled number ("- **① GC pause**：") already
  // has its own marker, so hide the bullet dot
  document.querySelectorAll(".md-typeset li > strong:first-child, .md-typeset li > p:first-child > strong:first-child").forEach((el) => {
    const prev = el.previousSibling;
    if (prev && prev.textContent.trim()) return;
    // also a label that starts with <span class="doc-circ">2.1</span> (maybe inside a color span)
    const c = el.querySelector(".doc-circ");
    const circ = c && el.textContent.trim().startsWith(c.textContent);
    if (/^[①-⑳]/.test(el.textContent.trim()) || circ) el.closest("li").classList.add("doc-numbered");
  });

  // *Italic with **bold** inside*: the em also has its own text, so it is a small
  // reminder (italic + yellow underline), not ***bold italic***
  document.querySelectorAll(".md-typeset em").forEach((el) => {
    if (!el.querySelector(":scope > strong")) return;
    const ownText = [...el.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim());
    if (ownText) el.classList.add("doc-em-mixed");
  });

  // Step names: bold at the start of a paragraph that begins with a circled number, like "**① Preflight Checks**"
  document.querySelectorAll(".md-typeset p > strong:first-child").forEach((el) => {
    const prev = el.previousSibling;
    if (prev && prev.textContent.trim()) return;
    if (/^[①-⑳]/.test(el.textContent.trim())) el.classList.add("doc-label");
  });

  // Long code blocks (COLLAPSE_MIN lines or more): show only the first
  // COLLAPSE_SHOW lines, fade out the rest, and add a button to expand / collapse.
  const COLLAPSE_MIN = 20;
  const COLLAPSE_SHOW = 12;
  document.querySelectorAll(".md-typeset div.highlight").forEach((block) => {
    if (block.dataset.collapseReady) return;
    block.dataset.collapseReady = "true";
    const pre = block.querySelector("pre");
    const lines = block.querySelectorAll('code > span[id^="__span"]');
    if (!pre || lines.length < COLLAPSE_MIN) return;
    const cut = lines[COLLAPSE_SHOW];
    const height = cut.getBoundingClientRect().top - pre.getBoundingClientRect().top;
    const button = document.createElement("button");
    button.type = "button";
    button.className = "doc-code-toggle";
    const collapse = (on) => {
      block.classList.toggle("doc-code-collapsed", on);
      pre.style.maxHeight = on ? height + "px" : "";
      button.textContent = on ? `展開全部（共${lines.length}行）` : "收起";
    };
    button.addEventListener("click", () => {
      const on = !block.classList.contains("doc-code-collapsed");
      collapse(on);
      if (on) block.scrollIntoView({ block: "nearest" });
    });
    block.after(button);
    collapse(true);
  });

  // A numbered list split by a callout (1. 2. 3. 4. > [!NOTE] 5. 6.) keeps counting:
  // Python-Markdown restarts the second list at 1, so continue from the first one.
  document.querySelectorAll(".md-typeset ol").forEach((ol) => {
    if (ol.dataset.numberReady || ol.hasAttribute("start")) return;
    ol.dataset.numberReady = "true";
    const box = ol.previousElementSibling;
    const prev = box && box.matches("div.admonition") ? box.previousElementSibling : null;
    if (!prev || prev.tagName !== "OL") return;
    ol.start = (prev.start || 1) + prev.children.length;
  });

  // Long callouts (NOTE / TIP / WARNING taller than BOX_MIN px): show only the
  // first BOX_SHOW px, fade out the rest, and add the same expand / collapse button.
  // Images inside a box may still be loading, so measure again after each one loads.
  const BOX_MIN = 420;
  const BOX_SHOW = 280;
  const setupBox = (box) => {
    if (box.dataset.collapseReady) return;
    if (box.getBoundingClientRect().height < BOX_MIN) return;
    box.dataset.collapseReady = "true";
    const button = document.createElement("button");
    button.type = "button";
    button.className = "doc-code-toggle";
    const collapse = (on) => {
      box.classList.toggle("doc-box-collapsed", on);
      box.style.maxHeight = on ? BOX_SHOW + "px" : "";
      button.textContent = on ? "展開全部" : "收起";
    };
    button.addEventListener("click", () => {
      const on = !box.classList.contains("doc-box-collapsed");
      collapse(on);
      if (on) box.scrollIntoView({ block: "nearest" });
    });
    box.after(button);
    collapse(true);
  };
  document.querySelectorAll(".md-typeset div.admonition").forEach((box) => {
    setupBox(box);
    box.querySelectorAll("img").forEach((img) => {
      if (!img.complete) img.addEventListener("load", () => setupBox(box), { once: true });
    });
  });

  // Right-side TOC: items with a sub-list get a toggle; all collapsed by default,
  // so only the first level (h2) shows until the reader expands one.
  document.querySelectorAll('.md-nav--secondary [data-md-component="toc"] .md-nav__item').forEach((item) => {
    if (item.dataset.tocReady) return;
    item.dataset.tocReady = "true";
    const sub = item.querySelector(":scope > .md-nav");
    if (!sub || getComputedStyle(sub).display === "none") return;
    item.classList.add("doc-toc-parent", "doc-toc-collapsed");
    const button = document.createElement("button");
    button.type = "button";
    button.className = "doc-toc-toggle";
    button.innerHTML = '<svg viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M9 6l6 6-6 6"/></svg>';
    button.setAttribute("aria-label", "展開或收起");
    button.addEventListener("click", (e) => {
      e.preventDefault();
      item.classList.toggle("doc-toc-collapsed");
    });
    item.prepend(button);
  });

  // Left nav: every section (e.g. "K8S Deep Dive") is collapsible. Default:
  //   - home page: all collapsed
  //   - only one section: open
  //   - several sections: only the one holding the current page is open
  // These defaults apply only on a fresh load (first visit or refresh). Moving
  // between pages keeps every section as the reader last saw it (navChoice),
  // whether it was opened by hand or automatically. The section holding the
  // current page is always open.
  // Desktop only: on narrow screens the drawer already drills into sections.
  if (window.matchMedia("(min-width: 76.25em)").matches) {
    const sections = document.querySelectorAll(".md-nav--primary .md-nav__item--section");
    const isHome = !!document.querySelector(".md-content [data-link-icons]");
    sections.forEach((item) => {
      const label = item.querySelector(":scope > .md-nav__link");
      if (!label) return;
      if (!item.dataset.navReady) {
        item.dataset.navReady = "true";
        item.classList.add("doc-nav-collapsible");
        const arrow = document.createElement("span");
        arrow.className = "doc-nav-arrow";
        arrow.innerHTML = '<svg viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M9 6l6 6-6 6"/></svg>';
        label.append(arrow);
        label.addEventListener("click", (e) => {
          e.preventDefault();
          const collapsed = item.classList.toggle("doc-nav-collapsed");
          navChoice.set(label.textContent.trim(), collapsed);
        });
      }
      // Re-applied on every page (also after instant navigation).
      const active = !!item.querySelector(".md-nav__link--active");
      const name = label.textContent.trim();
      let collapsed = isHome || (sections.length > 1 && !active);
      if (navChoice.has(name)) collapsed = navChoice.get(name);
      if (active) collapsed = false;
      item.classList.toggle("doc-nav-collapsed", collapsed);
      navChoice.set(name, collapsed);
    });
  }

  // Highlight lines from an HTML comment right before the code block:
  //   <!-- hl: 2 10 11 | hl2: 14 15 -->
  // hl = yellow (.hll), hl2 = teal (.doc-hl-2). A comment is used instead of
  // ```{.yaml hl_lines="..."} because the editor strips text after the fence language.
  document.querySelectorAll(".md-typeset .highlight").forEach((block) => {
    if (block.dataset.hlReady) return;
    block.dataset.hlReady = "true";
    let node = block.previousSibling;
    while (node && node.nodeType === Node.TEXT_NODE && !node.textContent.trim()) node = node.previousSibling;
    if (!node || node.nodeType !== Node.COMMENT_NODE) return;
    const lines = (key) => {
      const m = node.textContent.match(new RegExp("(?:^|\\|)\\s*" + key + ":\\s*([\\d\\s]+)"));
      return new Set(m ? m[1].trim().split(/\s+/).map(Number) : []);
    };
    const hl = lines("hl"), hl2 = lines("hl2");
    if (!hl.size && !hl2.size) return;
    block.querySelectorAll('code > span[id^="__span-"]').forEach((span) => {
      const n = Number(span.id.split("-").pop());
      if (hl.has(n)) span.classList.add("hll");
      if (hl2.has(n)) span.classList.add("doc-hl-2");
    });
  });
  // Placeholders the reader must replace, like <you> in github.com/<you>/…, get a
  // bright marker. The text may be split across syntax-highlight spans, so match on
  // the joined text and wrap each overlapping piece.
  const PLACEHOLDER = /<you>/g;
  document.querySelectorAll(".md-typeset code").forEach((code) => {
    if (code.dataset.placeholderReady) return;
    code.dataset.placeholderReady = "true";
    const walker = document.createTreeWalker(code, NodeFilter.SHOW_TEXT);
    const nodes = [];
    let pos = 0;
    while (walker.nextNode()) {
      nodes.push({ node: walker.currentNode, start: pos });
      pos += walker.currentNode.length;
    }
    const text = nodes.map((x) => x.node.data).join("");
    const ranges = [...text.matchAll(PLACEHOLDER)].map((m) => [m.index, m.index + m[0].length]);
    if (!ranges.length) return;
    nodes.forEach(({ node, start }) => {
      const end = start + node.length;
      const cuts = ranges.filter(([a, b]) => a < end && b > start);
      if (!cuts.length) return;
      const frag = document.createDocumentFragment();
      let at = start;
      cuts.forEach(([a, b]) => {
        const from = Math.max(a, start), to = Math.min(b, end);
        if (from > at) frag.append(node.data.slice(at - start, from - start));
        const mark = document.createElement("span");
        mark.className = "doc-placeholder";
        mark.textContent = node.data.slice(from - start, to - start);
        frag.append(mark);
        at = to;
      });
      if (at < end) frag.append(node.data.slice(at - start));
      node.replaceWith(frag);
    });
  });
});
