/* ==========================================================================
   CP2K 学习手册 — 应用逻辑
   纯前端、离线、hash 路由。依赖 window.CONTENT / window.DEMOS
   ========================================================================== */
(function () {
  "use strict";

  /* ---------------- 基础工具 ---------------- */
  const $ = (s, r) => (r || document).querySelector(s);
  const $$ = (s, r) => Array.from((r || document).querySelectorAll(s));
  const ESC_MAP = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };
  const esc = (s) => String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ESC_MAP[c]);
  const clamp = (n, a, b) => Math.max(a, Math.min(b, n));
  const BUILD = "20261225";
  const CHAPTERS = Object.values(window.CONTENT || {}).sort((a, b) => a.num - b.num);
  const PARTS = ["起步", "输入与体系", "电子结构", "结构与振动", "动力学与自由能", "后处理", "实战"];
  const store = {
    get(k, d) {
      try { const v = localStorage.getItem(k); return v ? JSON.parse(v) : d; } catch (e) { return d; }
    },
    set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} },
  };
  const state = {
    theme: store.get("cp2k.theme", null) || (window.matchMedia && matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light"),
    visited: store.get("cp2k.visited", {}),
    quiz: store.get("cp2k.quiz", {}),
    route: { path: "", anchor: "" },
    manual: window.MANUAL || null,
    keywords: null,
    kwLoading: false,
  };
  const CHAPTER_IDS = new Set(CHAPTERS.map((c) => c.id));
  const CHAPTER_INDEX = new Map(CHAPTERS.map((c, i) => [c.id, i]));
  const CHAPTER_BY_ID = new Map(CHAPTERS.map((c) => [c.id, c]));
  const PART_GROUPS = PARTS.map((p) => ({ p, list: CHAPTERS.filter((c) => c.part === p) })).filter((g) => g.list.length);
  const SECTION_COUNT = CHAPTERS.reduce((n, c) => n + (c.sections || []).length, 0);
  const CODE_COUNT = CHAPTERS.reduce((n, c) => n + (c.sections || []).reduce((m, s) => m + (s.blocks || []).filter((b) => b.type === "code").length, 0), 0);
  const TERM_COUNT = CHAPTERS.reduce((n, c) => n + (c.terms || []).length, 0);
  function countDone() {
    let n = 0;
    Object.keys(state.visited).forEach((k) => { if (CHAPTER_IDS.has(k)) n++; });
    return n;
  }

  /* ---------------- 行内格式 ---------------- */
  const GREEK = {
    alpha: "α", beta: "β", gamma: "γ", delta: "δ", epsilon: "ε", varepsilon: "ε", zeta: "ζ", eta: "η",
    theta: "θ", kappa: "κ", lambda: "λ", mu: "μ", nu: "ν", xi: "ξ", pi: "π", rho: "ρ", sigma: "σ",
    tau: "τ", phi: "φ", chi: "χ", psi: "ψ", omega: "ω", Gamma: "Γ", Delta: "Δ", Sigma: "Σ", Omega: "Ω",
    hbar: "ℏ", partial: "∂", nabla: "∇", infty: "∞", pm: "±", times: "×", cdot: "·", approx: "≈",
    sim: "∼", leq: "≤", geq: "≥", neq: "≠", rightarrow: "→", to: "→", leftarrow: "←", sum: "∑", int: "∫",
  };
  const CALLOUT_ICONS = { tip: "💡", warn: "⚠️", danger: "⛔", info: "ℹ️", key: "🔑" };

  function texify(src) {
    let s = String(src);
    // \frac{a}{b}（允许简单嵌套）
    for (let i = 0; i < 6; i++) {
      const next = s.replace(/\\frac\s*\{([^{}]*)\}\s*\{([^{}]*)\}/g, '<span class="fr"><span class="nu">$1</span><span class="de">$2</span></span>');
      if (next === s) break;
      s = next;
    }
    s = s.replace(/\\mathrm\s*\{([^{}]*)\}/g, "$1")
      .replace(/\\text\s*\{([^{}]*)\}/g, "$1")
      .replace(/\\mathbf\s*\{([^{}]*)\}/g, "<b>$1</b>")
      .replace(/\\([A-Za-z]+)/g, (m, g) => GREEK[g] || g)
      .replace(/\^\{([^{}]*)\}/g, "<sup>$1</sup>")
      .replace(/_\{([^{}]*)\}/g, "<sub>$1</sub>")
      .replace(/\^([A-Za-z0-9+\-])/g, "<sup>$1</sup>")
      .replace(/_([A-Za-z0-9+\-])/g, "<sub>$1</sub>")
      .replace(/\\[,;! ]/g, " ")
      .replace(/[{}]/g, "");
    return s;
  }

  function fmt(text) {
    let s = esc(text);
    s = s.replace(/`([^`]+)`/g, "<code>$1</code>");
    s = s.replace(/\[([^\]]+)\]\((https?:[^)\s]+)\)/g, '<a href="$2" target="_blank" rel="noopener">$1</a>');
    s = s.replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>");
    s = s.replace(/==([^=]+)==/g, '<mark class="hl">$1</mark>');
    s = s.replace(/\*([^*\n]+)\*/g, "<em>$1</em>");
    s = s.replace(/\$([^$]+)\$/g, (m, g) => "<span class=\"math\">" + texify(g) + "</span>");
    return s;
  }

  /* ---------------- 代码高亮 ---------------- */
  function hlValues(rest) {
    // Tokenize source text BEFORE escaping; styling digits inside "&#39;"
    // corrupts both the displayed quotes and copied scientific input.
    const tokens = /#[^\n]*|"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|(?<![\w.])[-+]?(?:\d+(?:\.\d*)?|\.\d+)(?:[Ee][+-]?\d+)?(?![\w.])/g;
    let out = "", last = 0, match;
    while ((match = tokens.exec(rest)) !== null) {
      const token = match[0];
      const kind = token[0] === "#" ? "com" : token[0] === '"' || token[0] === "'" ? "str" : "num";
      out += esc(rest.slice(last, match.index)) + '<span class="tok-' + kind + '">' + esc(token) + "</span>";
      last = match.index + token.length;
    }
    return out + esc(rest.slice(last));
  }

  function hlCp2k(src) {
    return String(src).split("\n").map((line) => {
      let m = line.match(/^(\s*)(&[A-Za-z_][A-Za-z0-9_]*)(.*)$/);
      if (m) return esc(m[1]) + '<span class="tok-sec">' + esc(m[2]) + "</span>" + hlValues(m[3]);
      if (/^\s*#/.test(line)) return '<span class="tok-com">' + esc(line) + "</span>";
      m = line.match(/^(\s*)([A-Z][A-Z0-9_\-]*)(.*)$/);
      if (m) return esc(m[1]) + '<span class="tok-key">' + esc(m[2]) + "</span>" + hlValues(m[3]);
      return hlValues(line);
    }).join("\n");
  }

  function hlBash(src) {
    return String(src).split("\n").map((line) => {
      if (/^\s*#/.test(line)) return '<span class="tok-com">' + esc(line) + "</span>";
      const m = line.match(/^(\s*)([\w.\/\[\]~$-]+)(.*)$/);
      if (!m) return esc(line);
      let out = esc(m[1]);
      if (/^(mpirun|mpiexec|cp2k|srun|sbatch|export|cd|python3?|tar|wget|curl|module|source|make|cmake|\.\/)/.test(m[2])) {
        out += '<span class="tok-cmd">' + esc(m[2]) + "</span>";
      } else out += esc(m[2]);
      return out + hlValues(m[3]);
    }).join("\n");
  }

  function highlight(code, lang) {
    if (lang === "cp2k" || lang === "inp") return hlCp2k(code);
    if (lang === "bash" || lang === "sh" || lang === "shell") return hlBash(code);
    if (lang === "python" || lang === "py") return hlBash(code);
    return esc(code);
  }

  /* ---------------- 块渲染 ---------------- */
  function renderBlocks(blocks) {
    return (blocks || []).map(renderBlock).join("");
  }

  function renderBlock(b) {
    if (!b || !b.type) return "";
    switch (b.type) {
      case "p": return '<p>' + fmt(b.text) + "</p>";
      case "h3": return "<h3>" + fmt(b.text) + "</h3>";
      case "list": {
        const tag = b.ordered ? "ol" : "ul";
        return "<" + tag + ">" + (b.items || []).map((i) => "<li>" + fmt(i) + "</li>").join("") + "</" + tag + ">";
      }
      case "code": {
        const code = Array.isArray(b.text) ? b.text.join("\n") : String(b.text || "");
        return '<div class="code">' +
          '<div class="code-head"><span class="lang">' + esc(b.lang || "text") + "</span>" +
          (b.title ? '<span class="file">' + esc(b.title) + "</span>" : "") +
          '<span class="spacer"></span><button class="copy-btn" type="button">复制</button></div>' +
          "<pre><code>" + highlight(code, b.lang) + "</code></pre>" +
          (b.note ? '<div class="code-note">' + fmt(b.note) + "</div>" : "") +
          "</div>";
      }
      case "callout": {
        return '<div class="callout ' + esc(b.kind || "info") + '"><span class="ci">' + (CALLOUT_ICONS[b.kind] || "ℹ️") + "</span>" +
          (b.title ? '<b class="t">' + fmt(b.title) + "</b>" : "") + "<p>" + fmt(b.text) + "</p></div>";
      }
      case "table": {
        const head = (b.head || []).map((h) => "<th>" + fmt(h) + "</th>").join("");
        const rows = (b.rows || []).map((r) => "<tr>" + r.map((c) => "<td>" + fmt(c) + "</td>").join("") + "</tr>").join("");
        return '<div class="table-wrap"><table class="tbl">' +
          (b.caption ? "<caption>" + fmt(b.caption) + "</caption>" : "") +
          "<thead><tr>" + head + "</tr></thead><tbody>" + rows + "</tbody></table></div>";
      }
      case "key":
        return '<div class="keys">' + (b.items || []).map((i) =>
          '<div class="keycard"><span class="k">' + esc(i.k) + '</span><span class="v">' + fmt(i.v) + "</span>" +
          (i.tag ? '<span class="tag">' + esc(i.tag) + "</span>" : "") + "</div>").join("") + "</div>";
      case "keypoints":
        return '<div class="keypoints"><h4>本节小结</h4><ul>' + (b.items || []).map((i) => "<li>" + fmt(i) + "</li>").join("") + "</ul></div>";
      case "steps":
        return '<ol class="steps">' + (b.items || []).map((i) =>
          "<li><b>" + fmt(i.t) + "</b><span>" + fmt(i.d || "") + "</span></li>").join("") + "</ol>";
      case "compare":
        return '<div class="compare">' +
          '<div class="good"><h4>' + fmt((b.left || {}).title || "") + "</h4><ul>" + ((b.left || {}).items || []).map((i) => "<li>" + fmt(i) + "</li>").join("") + "</ul></div>" +
          '<div class="bad"><h4>' + fmt((b.right || {}).title || "") + "</h4><ul>" + ((b.right || {}).items || []).map((i) => "<li>" + fmt(i) + "</li>").join("") + "</ul></div></div>";
      case "quote":
        return '<blockquote class="quote">' + fmt(b.text) + (b.who ? '<span class="who">— ' + fmt(b.who) + "</span>" : "") + "</blockquote>";
      case "formula":
        return '<div class="formula">' + texify(esc(b.tex || "")) + (b.caption ? '<div class="cap">' + fmt(b.caption) + "</div>" : "") + "</div>";
      case "figure":
        return '<figure class="fig">' + (b.svg || "") + (b.caption ? "<figcaption>" + fmt(b.caption) + "</figcaption>" : "") + "</figure>";
      case "demo":
        return '<div class="demo" data-demo="' + esc(b.id) + '">' +
          '<div class="demo-head"><span class="badge">交互演示</span><div><h4>' + fmt(b.title || (window.DEMOS && window.DEMOS[b.id] && window.DEMOS[b.id].title) || "演示") + "</h4>" +
          (b.desc ? "<p>" + fmt(b.desc) + "</p>" : "") + '</div></div><div class="demo-body"></div></div>';
      default:
        return "";
    }
  }

  /* ---------------- 文件夹与笔记列表 ---------------- */
  const APPENDIX_PAGES = [
    { id: "reference", n: "A", t: "关键词速查", d: "3402 条关键词：类型、默认值、取值与所在节" },
    { id: "map", n: "B", t: "手册地图", d: "3093 个官方手册页面的分组索引" },
    { id: "units", n: "C", t: "单位与常数", d: "能量、长度、时间、压力与常用常数" },
    { id: "glossary", n: "D", t: "术语表", d: "全书 " + TERM_COUNT + " 条术语，按章节聚合" },
    { id: "tools", n: "E", t: "工具箱", d: "5 个可以上手拖动的交互演示" },
    { id: "scripts", n: "F", t: "脚本与样本", d: "课程配套脚本与四份真实输出" },
  ];
  const BOOK_TOTAL = CHAPTERS.length || 15;
  function folderForRoute(r) {
    if (!r.path || r.path === "board") return "课程";
    if (CHAPTER_BY_ID.has(r.path)) return CHAPTER_BY_ID.get(r.path).part;
    return "资料";
  }

  function renderSidebar() {
    const sidebar = $("#sidebar");
    const r = state.route;
    const activePart = CHAPTER_BY_ID.get(r.path)?.part;
    const opened = new Set($$("details.nav-group[open]", sidebar).map((el) => el.dataset.part));
    if (!opened.size && !activePart) opened.add(PART_GROUPS[0]?.p);
    const link = (id, title, num, done = false) => {
      const active = r.path === id;
      return '<a class="course-link' + (active ? ' active' : '') + (done ? ' done' : '') + '" href="#/' + esc(id) + '"' +
        (active ? ' aria-current="page"' : '') + '><span class="nav-num">' + esc(num) + '</span><span class="nav-title">' + esc(title) + '</span>' +
        (done ? '<span class="nav-check" aria-label="已读">✓</span>' : '') + '</a>';
    };
    const done = countDone();
    let h = '<div class="sidebar-intro"><span class="eyeline">学习空间</span><button id="nav-close" type="button" class="icon-button" aria-label="关闭课程导航">×</button></div>';
    h += '<nav aria-label="课程与附录"><div class="nav-section nav-overview">' + link("", "学习路线", "⌂") + link("board", "学习看板", "▦") + '</div>';
    h += '<div class="nav-progress"><div><span>学习进度</span><b>' + done + ' / ' + BOOK_TOTAL + '</b></div><progress aria-label="已阅读章节" max="' + BOOK_TOTAL + '" value="' + done + '"></progress><small>仅保存在本浏览器</small></div>';
    h += '<div class="nav-label">课程章节 · ' + BOOK_TOTAL + '</div>';
    PART_GROUPS.forEach((g, i) => {
      const isCurrent = activePart === g.p;
      h += '<details class="nav-group" data-part="' + esc(g.p) + '"' + (isCurrent || opened.has(g.p) ? ' open' : '') + '><summary><span class="group-index">' + String(i + 1).padStart(2, "0") +
        '</span><span>' + esc(g.p) + '</span><span class="nav-chevron" aria-hidden="true">⌄</span></summary><div class="nav-chapters">' +
        g.list.map((c) => link(c.id, c.title, String(c.num).padStart(2, "0"), !!state.visited[c.id])).join("") + '</div></details>';
    });
    h += '<div class="nav-label">附录与工具</div><div class="nav-section">' +
      APPENDIX_PAGES.map((p) => link(p.id, p.t, p.n)).join("") + link("about", "关于本站", "·") + '</div></nav>';
    h += '<footer class="nav-footer">离线课程 · CP2K 官方手册对照</footer>';
    const scroll = sidebar.scrollTop;
    sidebar.innerHTML = h;
    sidebar.scrollTop = scroll;
    const current = $(".course-link.active", sidebar);
    if (current && (current.offsetTop < sidebar.scrollTop || current.offsetTop > sidebar.scrollTop + sidebar.clientHeight - 40)) {
      sidebar.scrollTop = Math.max(0, current.offsetTop - 120);
    }
  }

  let tocObserver = null;
  function setDrawer(kind, open, restore = false) {
    const key = kind === "nav" ? "nav-open" : "toc-open";
    if (open && kind === "nav") setDrawer("toc", false);
    if (open && kind === "toc") setDrawer("nav", false);
    document.body.classList.toggle(key, open);
    const button = $(kind === "nav" ? "#menu-btn" : "#toc-btn");
    if (button) {
      button.setAttribute("aria-expanded", String(open));
      if (restore) button.focus();
    }
  }

  /* ---------------- 章节视图 ---------------- */
  function chapterHTML(c) {
    const main = CHAPTER_INDEX.get(c.id);
    const prev = CHAPTERS[main - 1], next = CHAPTERS[main + 1];
    const sections = c.sections || [];
    let h = '<article class="chapter">';
    h += '<header class="chapter-head"><div class="part">' + esc(c.part) + " · 第 " + c.num + " 章</div>" +
      "<h1>" + esc(c.title) + "</h1><p class=\"sub\">" + fmt(c.subtitle || "") + "</p>" +
      '<div class="chapter-meta"><span>约 ' + (c.hours || 1) + " 小时</span><span>" + sections.length + " 节</span>" +
      "<span>" + esc(c.level || "入门") + "</span></div></header>";
    if (c.goals && c.goals.length) {
      h += '<div class="goals"><h2>学完这一章，你会</h2><ul>' + c.goals.map((g) => "<li>" + fmt(g) + "</li>").join("") + "</ul></div>";
    }
    h += '<div class="chapter-layout"><div class="chapter-body">';
    sections.forEach((s, i) => {
      h += '<section class="sec" id="' + esc(s.id.replace(/\./g, "-")) + '" data-sec="' + esc(s.id) + '">' +
        '<h2><span class="sn">' + esc(s.id) + "</span>" + fmt(s.title) + "</h2>" + renderBlocks(s.blocks) + "</section>";
    });
    if (c.quiz && c.quiz.length) {
      h += '<div class="quiz" id="quiz"><h2>自测：' + esc(c.title) + '</h2><p class="qsub">点击选项立即判分，不记录分数。</p>';
      c.quiz.forEach((q, i) => {
        h += '<div class="q" data-q="' + i + '"><div class="qt"><span class="qn">Q' + (i + 1) + "</span>" + fmt(q.q) + '</div><div class="opts">';
        (q.options || []).forEach((o, j) => {
          h += '<button class="opt" type="button" data-opt="' + j + '">' + String.fromCharCode(65 + j) + ". " + fmt(o) + "</button>";
        });
        h += '</div><div class="explain">' + fmt(q.explain || "") + "</div></div>";
      });
      h += '<div class="quiz-score"></div></div>';
    }
    if (c.terms && c.terms.length) {
      h += '<div class="terms"><h2>本章术语</h2><div class="term-grid">' + c.terms.map((t) =>
        '<div class="term-item"><b>' + esc(t.t) + '</b><span class="en">' + esc(t.en || "") + "</span><p>" + fmt(t.d) + "</p></div>").join("") + "</div></div>";
    }
    if (c.sources && c.sources.length) {
      h += '<div class="sources"><h2>手册来源</h2><ul>' + c.sources.map((s) =>
        '<li><a href="' + esc(s.url) + '" target="_blank" rel="noopener">' + esc(s.t) + '</a><span class="ext">manual.cp2k.org ↗</span></li>').join("") + "</ul></div>";
    }
    h += '<nav class="pager">';
    h += prev ? '<a href="#/' + prev.id + '"><div class="dir">← 上一章</div><div class="ttl">' + esc(prev.title) + "</div></a>" : "<span></span>";
    h += next ? '<a class="next" href="#/' + next.id + '"><div class="dir">下一章 →</div><div class="ttl">' + esc(next.title) + "</div></a>" : "<span></span>";
    h += "</nav></div>";
    h += '<aside class="toc" id="chapter-toc" aria-label="本章目录"><div class="toc-title"><h2>本章目录</h2><button class="icon-button toc-close" type="button" id="toc-close" aria-label="关闭本章目录">×</button></div>' + sections.map((s) =>
      '<a href="#/' + c.id + "/" + s.id.replace(/\./g, "-") + '" data-toc="' + esc(s.id) + '">' + esc(s.id) + " " + esc(s.title) + "</a>").join("") + "</aside>";
    h += "</div></article>";
    return h;
  }

  function initChapter(c) {
    state.visited[c.id] = Date.now();
    store.set("cp2k.visited", state.visited);
    // TOC 高亮
    const links = $$(".toc a");
    const secs = $$(".sec");
    if ("IntersectionObserver" in window && secs.length) {
      tocObserver = new IntersectionObserver((entries) => {
        entries.forEach((e) => {
          if (e.isIntersecting) {
            links.forEach((l) => l.classList.toggle("on", l.dataset.toc === e.target.dataset.sec));
          }
        });
      }, { rootMargin: "-90px 0px -70% 0px", threshold: 0 });
      secs.forEach((s) => tocObserver.observe(s));
    }
    // 测验
    const qEls = $$(".q");
    const qOpts = new WeakMap();
    const quizScore = $(".quiz-score");
    qEls.forEach((q) => {
      const idx = +q.dataset.q;
      const data = c.quiz[idx];
      q.addEventListener("click", (e) => {
        const btn = e.target.closest(".opt");
        if (!btn || q.classList.contains("answered")) return;
        const pick = +btn.dataset.opt;
        q.classList.add("answered");
        const opts = $$(".opt", q);
        qOpts.set(q, opts);
        opts.forEach((b) => {
          const j = +b.dataset.opt;
          if (j === data.answer) b.classList.add("right");
          else if (j === pick) b.classList.add("wrong");
        });
        const total = c.quiz.length;
        let answered = 0, right = 0;
        qEls.forEach((el) => {
          if (!el.classList.contains("answered")) return;
          answered++;
          const elOpts = qOpts.get(el) || [];
          if (elOpts.some((b) => b.classList.contains("right")) && !elOpts.some((b) => b.classList.contains("wrong"))) right++;
        });
        if (quizScore) quizScore.textContent = "已答 " + answered + "/" + total + " 题 · 答对 " + right + " 题" + (answered === total ? (right === total ? " · 全对，可以进入下一章了。" : " · 回看错题所在小节。") : "");
      });
    });
    // 演示挂载
    $$("[data-demo]").forEach((el) => {
      const id = el.dataset.demo;
      const d = window.DEMOS && window.DEMOS[id];
      const body = $(".demo-body", el);
      if (d && d.mount && body) {
        try { d.mount(body); } catch (err) {
          body.innerHTML = '<div class="empty">演示加载失败：' + esc(err.message) + "</div>";
          console.error(err);
        }
      } else if (body) {
        body.innerHTML = '<div class="empty">演示「' + esc(id) + '」尚未加载。</div>';
      }
    });
  }

  /* ---------------- 首页 ---------------- */
  function heroCode() {
    return [
      "&GLOBAL",
      "  PROJECT h2o",
      "  RUN_TYPE ENERGY_FORCE",
      "&END GLOBAL",
      "",
      "&FORCE_EVAL",
      "  METHOD Quickstep",
      "  &DFT",
      "    BASIS_SET_FILE_NAME BASIS_MOLOPT",
      "    POTENTIAL_FILE_NAME GTH_POTENTIALS",
      "    &MGRID",
      "      CUTOFF 400",
      "      REL_CUTOFF 50",
      "    &END MGRID",
      "    &SCF",
      "      EPS_SCF 1.0E-6",
      "      MAX_SCF 50",
      "    &END SCF",
      "    &XC",
      "      &XC_FUNCTIONAL PBE",
      "      &END XC_FUNCTIONAL",
      "    &END XC",
      "  &END DFT",
      "  &SUBSYS",
      "    &CELL",
      "      ABC 10.0 10.0 10.0",
      "      PERIODIC NONE",
      "    &END CELL",
      "    &COORD",
      "      O  5.0000  5.0000  5.0000",
      "      H  5.7586  5.0000  5.5043",
      "      H  4.2414  5.0000  5.5043",
      "    &END COORD",
      "  &END SUBSYS",
      "&END FORCE_EVAL",
    ].join("\n");
  }

  function homeHTML() {
    const done = countDone();
    const pages = (window.STATS && window.STATS.pages) || 3093;
    const kws = (window.STATS && window.STATS.keywords) || 3402;
    const lastRead = CHAPTERS.filter((c) => state.visited[c.id]).sort((a,b) => state.visited[b.id] - state.visited[a.id])[0];
    const resume = lastRead || CHAPTERS[0];
    const stageDescriptions = ["搭好环境，理解 AIMD", "读懂输入结构与数值控制", "泛函、SCF 与电子结构", "优化结构与振动计算", "分子动力学及自由能", "从轨迹与输出提取物理量", "真实案例与科研工作流"];
    const rows = PART_GROUPS.map((g, i) =>
      '<section class="route-card"><div class="route-title"><span class="route-index">' + String(i + 1).padStart(2, "0") + '</span><h3>' + esc(g.p) + '</h3><span class="route-count">' + g.list.length +
      ' 章</span></div><p>' + esc(stageDescriptions[i] || "") + '</p><div class="route-links">' +
      g.list.map((c) => '<a href="#/' + c.id + '"><span>' + String(c.num).padStart(2, "0") + '</span><b>' + esc(c.title) + '</b><i aria-hidden="true">' + (state.visited[c.id] ? "✓" : "↗") + '</i></a>').join("") + '</div></section>'
    ).join("");
    let h = '<article class="page-note home-page"><header class="home-hero"><p class="eyeline">计算化学 · 分子模拟 · AIMD</p>' +
      '<h1>CP2K 学习手册</h1><p class="home-subtitle">从第一行输入文件，到科研计算</p>' +
      '<p class="lede">按 ' + PART_GROUPS.length + ' 个模块系统学习 CP2K。每章有目标、输入实例、自测与官方手册链接，适合表面、水与电催化模拟。无需联网即可阅读课程与使用工具。</p>' +
      '<div class="home-actions"><a class="primary-action" href="#/' + resume.id + '">' + (lastRead ? '继续阅读 · 第 ' + resume.num + ' 章' : '开始学习 · 第 1 章') + ' <span aria-hidden="true">→</span></a><a class="secondary-action" href="#/board">学习看板</a></div>' +
      '<div class="home-meta">' + BOOK_TOTAL + ' 章 · ' + SECTION_COUNT + ' 节 · ' + CODE_COUNT + ' 段代码 · ' + done + ' 章已读</div></header>';
    h += '<section class="home-section"><div class="section-heading"><div><p class="eyeline">课程目录</p><h2>循序渐进的学习路线</h2></div><a href="#/board">查看进度 →</a></div><div class="home-route">' + rows + '</div></section>';
    h += '<section class="home-section"><div class="section-heading"><div><p class="eyeline">随手可用</p><h2>科研工具与参考</h2></div></div><div class="home-tools">' +
      '<a href="#/tools/inputbuilder"><b>输入生成器</b><small>选体系与方法，生成输入</small></a>' +
      '<a href="#/tools/grid"><b>CUTOFF 网格</b><small>多层网格与格点分配</small></a>' +
      '<a href="#/tools/scf"><b>SCF 收敛</b><small>DIIS、混合与 OT 的残差曲线</small></a>' +
      '<a href="#/reference"><b>关键词速查</b><small>' + kws + ' 条关键词与默认值</small></a>' +
      '<a href="#/scripts"><b>脚本与样本</b><small>后处理脚本与真实输出</small></a>' +
      '<a href="#/map"><b>手册地图</b><small>' + pages + ' 页官方索引</small></a></div></section>';
    h += '<section class="home-section"><div class="section-heading"><div><p class="eyeline">快速开始</p><h2>跑通第一个计算</h2></div></div><div class="goals"><h2>开始之前，先确认三件事</h2><ul>' +
      '<li>你有 Linux 环境（Windows 走 WSL）和可用的 <code>cp2k.psmp</code>；没有就先看第 3 章。</li>' +
      '<li>课程练习以周期性体系（表面、液体、晶体）为主，孤立分子同样适用。</li>' +
      '<li>按「输入 → 运行 → 读输出 → 改参数」的节奏练习，而不是先背关键词。</li></ul></div>' +
      '<p>将下方输入存为 <code>h2o.inp</code>，运行 <code>cp2k.psmp -i h2o.inp -o h2o.out</code>，然后在输出里搜 <code>ENERGY|</code>。第 4 章逐层拆解各行输入。</p>' +
      '<div class="code"><div class="code-head"><span class="lang">cp2k</span><span class="code-title">h2o.inp</span><button class="copy-btn" type="button">复制</button></div><pre><code>' + hlCp2k(heroCode()) + '</code></pre></div></section>';
    h += '<p class="home-footer">内容来自课程讲义与 CP2K 官方手册 · 学习进度仅保存在当前浏览器</p></article>';
    return h;
  }

  /* ---------------- 附录页 ---------------- */
  function bcard(c) {
    const done = !!state.visited[c.id];
    const n = (c.sections || []).length;
    return '<a class="bcard' + (done ? " done" : "") + '" href="#/' + c.id + '" data-done="' + (done ? 1 : 0) + '">' +
      '<span class="bc-num">' + String(c.num).padStart(2, "0") + "</span>" +
      '<span class="bc-body"><b>' + esc(c.title) + "</b><small>" + n + " 节 · 约 " + (c.hours || 1) + " 小时</small></span>" +
      '<span class="bc-state">' + (done ? "已读" : "未读") + "</span></a>";
  }

  function boardHTML() {
    const done = CHAPTERS.filter((c) => state.visited[c.id]).length;
    const cols = PART_GROUPS.map((g) => {
      const d = g.list.filter((c) => state.visited[c.id]).length;
      return '<section class="bcol" data-part="' + esc(g.p) + '"><header class="bcol-h"><span>' + esc(g.p) + "</span><em>" + d + "/" + g.list.length + "</em></header>" +
        '<div class="bcards">' + g.list.map(bcard).join("") + "</div></section>";
    }).join("");
    return pageHead("学习看板", "按 " + PART_GROUPS.length + " 个模块整理 " + BOOK_TOTAL + " 章课程：点章节直接阅读，也可按已读、未读筛选。") +
      '<div class="board-bar"><div class="board-stat"><b>' + done + "</b><span>/ " + CHAPTERS.length + " 章已读</span></div>" +
      '<div class="board-progress"><i style="width:' + Math.round((done / Math.max(1, CHAPTERS.length)) * 100) + '%"></i></div>' +
      '<div class="board-filter" id="board-filter"><button class="on" data-f="all" type="button">全部</button>' +
      '<button data-f="todo" type="button">未读</button><button data-f="done" type="button">已读</button></div></div>' +
      '<div class="board" id="board">' + cols + "</div>";
  }

  function initBoard() {
    const box = $("#board"), bar = $("#board-filter");
    if (!box || !bar) return;
    bar.addEventListener("click", (e) => {
      const b = e.target.closest("button[data-f]");
      if (!b) return;
      bar.querySelectorAll("button").forEach((x) => x.classList.toggle("on", x === b));
      const f = b.dataset.f;
      box.querySelectorAll(".bcard").forEach((card) => {
        const isDone = card.dataset.done === "1";
        card.classList.toggle("hide", f === "todo" ? isDone : f === "done" ? !isDone : false);
      });
      box.querySelectorAll(".bcol").forEach((col) => {
        const cards = col.querySelectorAll(".bcard");
        const vis = Array.from(cards).filter((c) => !c.classList.contains("hide")).length;
        col.classList.toggle("empty", vis === 0);
        const em = col.querySelector(".bcol-h em");
        if (em) em.textContent = vis + "/" + cards.length;
      });
    });
  }

  function pn(html) { return '<div class="page-note">' + html + "</div>"; }
  function pageHead(title, desc) {
    return '<div class="page-head"><h1>' + esc(title) + "</h1><p>" + desc + "</p></div>";
  }

  function referenceHTML() {
    return pageHead("CP2K 关键词速查", "官方手册 Input Reference 的全量关键词，带类型、默认值与说明。共 " + ((window.STATS && window.STATS.keywords) || "数千") + " 条，输入即筛选。") +
      '<div class="toolbar"><input type="search" id="refq" placeholder="输入关键词，如 CUTOFF、EPS_SCF、MD、BASIS_SET…" autocomplete="off">' +
      '<select id="refpage"><option value="">全部章节</option></select>' +
      '<span class="count" id="refcount"></span></div><div class="ref-results" id="refres"></div>';
  }

  function initReference() {
    const q = $("#refq"), sel = $("#refpage"), box = $("#refres"), cnt = $("#refcount");
    if (!q) return;
    q.value = new URLSearchParams(state.route.query || "").get("q") || "";
    const ensure = () => {
      const data = state.keywords || (Array.isArray(window.KEYWORDS) ? window.KEYWORDS : null);
      if (data && data.length) { state.keywords = data; fill(); return; }
      box.innerHTML = '<div class="empty">正在载入关键词数据（首次约 1–2 秒）…</div>';
      loadKeywords(() => { fill(); });
    };
    let shown = 120;
    let items = [];
    function fill() {
      if (!q.isConnected) return;
      const all = state.keywords || [];
      items = all.map((k) => ({
        k,
        page: k.page,
        name: k.name.toLowerCase(),
        hay: (k.name + " " + k.path + " " + (k.desc || "")).toLowerCase(),
      }));
      const pages = Array.from(new Set(all.map((k) => k.page))).sort();
      sel.innerHTML = '<option value="">全部章节（' + pages.length + "）</option>" + pages.map((p) => '<option value="' + esc(p) + '">' + esc(p) + "</option>").join("");
      render();
      q.addEventListener("input", () => { shown = 120; render(); });
      sel.addEventListener("change", () => { shown = 120; render(); });
    }
    function render() {
      const term = (q.value || "").trim().toLowerCase();
      const page = sel.value;
      let list = items;
      if (page) list = list.filter((x) => x.page === page);
      if (term) {
        list = list.filter((x) => x.hay.includes(term));
        list.sort((a, b) => (a.name.startsWith(term) ? 0 : 1) - (b.name.startsWith(term) ? 0 : 1));
      }
      cnt.textContent = list.length + " 条";
      if (!list.length) { box.innerHTML = '<div class="empty">没有匹配的关键词。</div>'; return; }
      const slice = list.slice(0, shown);
      box.innerHTML = slice.map(({ k }) =>
        '<div class="ref-row"><div class="rh"><span class="rk">' + esc(k.name) + "</span>" +
        '<span class="rp">' + esc(k.path) + "</span>" + (k.type ? '<span class="rt">' + esc(k.type) + "</span>" : "") + "</div>" +
        (k.desc ? '<div class="rd">' + fmt(k.desc).slice(0, 600) + "</div>" : "") +
        (k.def ? '<div class="rv">默认：' + esc(k.def) + (k.values && k.values.length ? " · 取值：" + esc(k.values.slice(0, 8).join(" | ")) : "") + "</div>" : "") +
        "</div>").join("") +
        (list.length > shown ? '<div class="ref-more"><button class="btn btn-ghost" id="refmore">再显示 120 条（还有 ' + (list.length - shown) + " 条）</button></div>" : "");
      const more = $("#refmore");
      if (more) more.addEventListener("click", () => { shown += 120; render(); });
    }
    ensure();
  }

  function mapHTML() {
    return pageHead("手册地图", "CP2K 官方手册（trunk）全部 " + ((window.STATS && window.STATS.pages) || 3093) + " 个页面，按章节归类。点标题直达官网原文——本站内容也都能在这里找到出处。") +
      '<div class="toolbar"><input type="search" id="mapq" placeholder="筛选页面标题或路径…" autocomplete="off"><span class="count" id="mapcount"></span></div><div id="mapbox"></div>';
  }

  function initMap() {
    const box = $("#mapbox"), q = $("#mapq"), cnt = $("#mapcount");
    if (!box) return;
    let items = [];
    const indexManual = () => {
      items = (state.manual || []).map((m) => {
        const parts = m.doc.split("/");
        return { m, g0: parts[0], g1: parts[1] || "", hay: (m.title + " " + m.doc).toLowerCase() };
      });
    };
    const paint = () => {
      const term = (q.value || "").trim().toLowerCase();
      const list = term ? items.filter((x) => x.hay.includes(term)) : items;
      cnt.textContent = list.length + " 页";
      const groups = new Map();
      list.forEach(({ m, g0, g1 }) => {
        let g = g0;
        if (g === "CP2K_INPUT") g = "CP2K_INPUT / " + g1;
        if (!groups.has(g)) groups.set(g, []);
        groups.get(g).push(m);
      });
      const order = ["getting-started", "methods", "technologies", "development", "CP2K_INPUT", "releases"];
      const keys = Array.from(groups.keys()).sort((a, b) => {
        const ia = order.findIndex((o) => a.startsWith(o)), ib = order.findIndex((o) => b.startsWith(o));
        return (ia < 0 ? 99 : ia) - (ib < 0 ? 99 : ib) || a.localeCompare(b);
      });
      box.innerHTML = keys.map((g) => {
        const items = groups.get(g);
        return '<details class="map-group"' + (keys.length <= 4 ? " open" : "") + '><summary><span>' + esc(g) + '</span><span class="cnt">' + items.length + ' 页</span></summary><div class="map-links">' +
          items.map((m) => '<a href="https://manual.cp2k.org/trunk/' + esc(m.doc) + '.html" target="_blank" rel="noopener" title="' + esc(m.doc) + '">' + esc(m.title) + '</a>').join("") + "</div></details>";
      }).join("") || '<div class="empty">没有匹配的页面。</div>';
    };
    const ensure = () => {
      const data = state.manual || (Array.isArray(window.MANUAL) ? window.MANUAL : null);
      if (data && data.length) { state.manual = data; indexManual(); paint(); return; }
      box.innerHTML = '<div class="empty">正在载入手册索引…</div>';
      loadScript("js/data/manual.js", () => { state.manual = window.MANUAL || []; indexManual(); paint(); });
    };
    ensure();
    if (q) q.addEventListener("input", paint);
  }

  /* ---------------- 单位 ---------------- */
  const UNITS = [
    { name: "能量", base: "Hartree", units: [
      ["Hartree (Eh)", 1], ["eV", 27.211386245988], ["kcal/mol", 627.5094740631], ["kJ/mol", 2625.4996394799],
      ["cm⁻¹", 219474.6313705], ["Ry", 2], ["K (kB·T)", 315775.02480407],
    ] },
    { name: "长度", base: "Bohr", units: [
      ["Bohr (a₀)", 1], ["Ångström (Å)", 0.529177210903], ["nm", 0.0529177210903], ["pm", 52.9177210903],
    ] },
    { name: "时间", base: "fs", units: [
      ["fs", 1], ["ps", 1e-3], ["ns", 1e-6], ["原子时间 (a.u.)", 0.02418884326505],
    ] },
    { name: "质量", base: "amu", units: [
      ["amu (u)", 1], ["电子质量 (mₑ)", 1822.888486209], ["kg", 1.66053906660e-27],
    ] },
    { name: "压力", base: "GPa", units: [
      ["GPa", 1], ["bar", 0.01], ["atm", 0.000101325], ["MPa", 0.001],
    ] },
  ];
  const CONSTS = [
    ["Hartree", "27.211386 eV", "原子单位能量"],
    ["Bohr", "0.529177 Å", "原子单位长度"],
    ["原子时间", "0.0241888 fs", "ℏ/Eh"],
    ["kB", "3.1668116×10⁻⁶ Eh/K", "玻尔兹曼常数"],
    ["300 K", "0.025852 eV", "室温热能 kBT"],
    ["1 eV", "23.0605 kcal/mol", "能量换算"],
  ];

  function unitsHTML() {
    let h = pageHead("单位与常数", "CP2K 默认使用原子单位（a.u.）：长度 Bohr、能量 Hartree、时间原子时间。输入里写 <code>400</code> 就是 400 Ry 的截断能，不要写成 eV。");
    h += '<div class="unit-card"><div class="unit-grid">' +
      '<div class="unit-form"><label for="u-from">数值</label><input id="u-from" type="number" value="1" step="any">' +
      '<select id="u-cat">' + UNITS.map((u, i) => '<option value="' + i + '">' + u.name + "</option>").join("") + "</select></div>" +
      '<div class="eq">=</div>' +
      '<div class="unit-form"><label for="u-to">结果</label><input id="u-to" type="text" readonly><select id="u-unit"></select></div>' +
      "</div></div>";
    h += '<div class="unit-card"><div class="unit-grid">' +
      '<div class="unit-form"><label>常用常数</label></div><div></div><div></div></div>' +
      '<div class="table-wrap"><table class="tbl"><thead><tr><th>量</th><th>值</th><th>说明</th></tr></thead><tbody>' +
      CONSTS.map((c) => "<tr><td>" + esc(c[0]) + "</td><td><code>" + esc(c[1]) + "</code></td><td>" + esc(c[2]) + "</td></tr>").join("") +
      "</tbody></table></div></div>";
    return h;
  }

  function initUnits() {
    const cat = $("#u-cat"), from = $("#u-from"), to = $("#u-to"), unit = $("#u-unit");
    if (!cat) return;
    const paint = () => {
      const u = UNITS[+cat.value];
      unit.innerHTML = u.units.map((x, i) => '<option value="' + i + '">' + x[0] + "</option>").join("");
      calc();
    };
    const calc = () => {
      const u = UNITS[+cat.value];
      const val = parseFloat(from.value || "0");
      const target = u.units[+unit.value];
      const v = (val * u.units[0][1]) / target[1];
      to.value = Number(v.toPrecision(8)).toString();
    };
    from.addEventListener("input", calc);
    cat.addEventListener("change", paint);
    unit.addEventListener("change", calc);
    paint();
  }

  /* ---------------- 术语 ---------------- */
  function glossaryHTML() {
    return pageHead("术语表", "全书出现的 CP2K / DFT 术语，按中文拼音排序，附英文原文。") +
      '<div class="toolbar"><input type="search" id="gq" placeholder="搜索术语…" autocomplete="off"><span class="count" id="gcount"></span></div><div id="gbox"></div>';
  }
  function initGlossary() {
    const q = $("#gq"), box = $("#gbox"), cnt = $("#gcount");
    if (!box) return;
    const map = new Map();
    CHAPTERS.forEach((c) => (c.terms || []).forEach((t) => {
      if (!map.has(t.t)) map.set(t.t, { t: t.t, en: t.en || "", d: t.d, ch: [], hay: (t.t + (t.en || "") + t.d).toLowerCase() });
      map.get(t.t).ch.push(c.num);
    }));
    const all = Array.from(map.values()).sort((a, b) => a.t.localeCompare(b.t, "zh"));
    const paint = () => {
      const term = (q.value || "").trim().toLowerCase();
      const list = term ? all.filter((x) => x.hay.includes(term)) : all;
      cnt.textContent = list.length + " 条";
      box.innerHTML = '<div class="term-grid">' + list.map((x) =>
        '<div class="term-item"><b>' + esc(x.t) + '</b><span class="en">' + esc(x.en) + "</span><p>" + fmt(x.d) + '</p><p style="font-size:11px;color:var(--ink-3)">第 ' + x.ch.join("、") + " 章</p></div>").join("") + "</div>";
      if (!list.length) box.innerHTML = '<div class="empty">没有匹配的术语。</div>';
    };
    paint();
    q.addEventListener("input", paint);
  }

  /* ---------------- 工具箱 ---------------- */
  const TOOLS = [
    { id: "inputbuilder", t: "CP2K 输入文件生成器", d: "选任务、泛函、基组和截断能，生成一份能直接跑的输入，并逐行解释关键段落。" },
    { id: "grid", t: "CUTOFF / REL_CUTOFF 网格演示", d: "直观看到多层网格、高斯函数被分配到哪一层，以及相对截断能如何改变成本。" },
    { id: "scf", t: "SCF 收敛模拟", d: "改变混合参数、DIIS 历史和 OT，观察密度残差的收敛轨迹。" },
    { id: "md", t: "MD 与恒温器演示", d: "NVE / NVT / Langevin / Nosé–Hoover：温度、势能与总能量的实时曲线。" },
    { id: "units", t: "单位换算器", d: "Hartree、eV、kcal/mol、cm⁻¹、Bohr、Å、fs 一键互换。" },
  ];
  function toolsHTML() {
    let h = pageHead("工具箱", "五个纯前端小工具，帮你在写输入、调参数、对单位时少踩坑。全部离线运行。");
    h += '<div class="tool-grid">';
    TOOLS.forEach((t) => {
      h += '<div class="tool-card"><h3>' + esc(t.t) + "</h3><p>" + esc(t.d) + "</p>";
      h += t.id === "units" ? '<a class="btn btn-ghost" href="#/units">打开 →</a>'
        : '<a class="btn btn-ghost" href="#/tools/' + esc(t.id) + '">打开 →</a>';
      h += "</div>";
    });
    h += "</div>";
    return h;
  }

  const SCRIPTS = [
    {
      f: "cp2k2gro.py",
      t: "轨迹转 GROMACS：cp2k2gro.py",
      d: "把 cp2k-pos-1.xyz（可选速度 cp2k-vel-1.xyz、晶胞 cp2k-1.cell）转成 .gro，并顺手生成最小可用的 .mdp/.top。转换要求普通 CP2K XMOL、同一 MD 步的坐标与晶胞（速度可选），默认单位 Å 与原子单位速度；仅转换格式及单位，不做物理修正。",
      c: "python cp2k2gro.py -x cp2k-pos-1.xyz -c cp2k-1.cell -f traj.gro -a",
      n: "NVT 轨迹没有 cell 文件时，自己写两行数值的 CELL（A B C / α β γ，Å 与度），否则脚本会提示缺少晶格信息。-a 生成的 mdp/top 只够让 grompp 认出原子和质量，不能拿来直接跑 MD。旧输出不会自动删除；若晶胞未按 GRO 约定取向，须先一致旋转坐标与晶胞。",
      a: "许楠 / CP2K_scripts",
    },
    {
      f: "zdistr.py",
      t: "法向坐标提取：zdistr.py",
      d: "从普通 XMOL/XYZ 轨迹按帧抽取某一元素全部原子的 Cartesian z，写成 distance-<元素>.xyz；它不计算相对表面距离或密度。",
      c: "python zdistr.py cp2k-pos-1.xyz O",
      n: "脚本逐帧检查标准 XMOL 的原子数、注释和坐标；不支持任意 EXTXYZ 属性顺序。先处理周期边界、平衡段与界面参考面，再作密度归一。",
      a: "Jin-Cheng Liu",
    },
    {
      f: "masscenter-TiO2.py",
      t: "团簇内部距离检查：masscenter-TiO2.py",
      d: "逐帧计算选定元素原子到同一元素质心的距离，默认 Au；输出 distance.xyz。它描述团簇内部形变，不是相对 TiO₂ 载体质心的位移，也不能判断整体漂移。",
      c: "python masscenter-TiO2.py cp2k-pos-1.xyz Au",
      n: "可选第二个参数指定元素；计算使用实际匹配的原子数。输入必须事先正确解开周期边界。",
      a: "Jin-Cheng Liu",
    },
    {
      f: "gaussian.py",
      t: "HILLS 累加成自由能面：gaussian.py",
      d: "读取 cp2k-HILLS.metadynLog（或 VASP 的 HILLSPOT），把每一帧加进去的高斯按网格累加，得到 1D 或 2D 自由能面。CP2K 只支持 1D；2D 用于 VASP 的 COLVAR。",
      c: "python gaussian.py 1 1.0 3.0\n# 2D（VASP）：python gaussian.py 2 1.0 3.0 0.5 2.5",
      n: "横轴范围要覆盖整个采样区间，否则边缘的高斯被截断、自由能面出现假势垒。图只反映已采样区域，未采样的谷不是「不存在」。",
      a: "Jin-Cheng Liu",
    },
  ];
  const SAMPLES = [
    {
      f: "cuh2o-ot.out", t: "真实 OT 输出：cuh2o-ot.out（56 KB）",
      d: "Cu(100)/水 用 OT 跑的单点输出。适合练三件事：在长输出里定位 `SCF run converged`、读 `ENERGY|` 与 `Total energy`、确认 `PROGRAM ENDED AT`。也保留了完整的 timing 段，可以对照 19 章的并行分析。",
    },
    {
      f: "opt-energy.txt", t: "几何优化能量序列：opt-energy.txt（6 KB）",
      d: "GEO_OPT 每一步的能量，一行一步，形如 `i = 3, E = -3102.0176`。用来画收敛曲线、判断 BFGS 是否在最后几步还在明显下降；比在 out 文件里数 `GEOMETRY OPTIMIZATION COMPLETED` 省事。",
    },
    {
      f: "rdf-auo.dat", t: "Au–O 径向分布：rdf-auo.dat（12 KB）",
      d: "从 Au(111)/水 AIMD 算出的 g(Au–O)，两列（r/Å、g）。第一峰位置对应金表面第一水层，峰高与积分给配位数。可以和 13.3 的 TRAVIS 路线对照。",
    },
    {
      f: "hills-sample.log", t: "元动力学 HILLS：hills-sample.log（105 KB）",
      d: "cp2k-HILLS.metadynLog 原文件。每行一个高斯：时间、位置、宽度、高度。gaussian.py 直接读它；也可以自己用 numpy 累加，验证对方法的理解。",
    },
  ];
  function scriptsHTML() {
    let h = pageHead("脚本与样本",
      "课程包里真正用得上的四个脚本、四份真实输出，打包进站点——下载即用，离线可跑。");
    h += '<div class="callout note"><div class="callout-t">出处与许可</div><div class="callout-b"><p>脚本来自「庚子计算 CP2K 课程」及其配套仓库（cp2k2gro.py 作者许楠，其余为 Jin-Cheng Liu），输出样本来自课程练习目录。保留原作者署名，并对轨迹解析与错误检查作维护；用于教学时请保留文件头注释。运行前先读参数、输入格式和适用范围。</p></div></div>';
    h += '<h2 class="sec-h">四个脚本</h2><div class="script-list">';
    SCRIPTS.forEach((s) => {
      h += '<div class="script-card"><h3>' + esc(s.t) + "</h3><p>" + esc(s.d) + "</p>" +
        '<div class="code"><div class="code-head"><span class="lang">bash</span><span class="spacer"></span></div><pre><code>' + esc(s.c) + "</code></pre></div>" +
        '<p class="script-note">' + esc(s.n) + "</p>" +
        '<p class="script-foot"><span>' + esc(s.a) + '</span><a class="dl-link" href="assets/scripts/' + esc(s.f) + '" download>下载 ' + esc(s.f) + " ↓</a></p></div>";
    });
    h += '</div><h2 class="sec-h">四份真实输出</h2><div class="script-list">';
    SAMPLES.forEach((s) => {
      h += '<div class="script-card"><h3>' + esc(s.t) + "</h3><p>" + esc(s.d) + "</p>" +
        '<p class="script-foot"><span>课程练习原始输出</span><a class="dl-link" href="assets/data/' + esc(s.f) + '" download>下载 ' + esc(s.f) + " ↓</a></p></div>";
    });
    h += "</div>";
    h += '<div class="callout tip"><div class="callout-t">怎么用这些文件练手</div><div class="callout-b"><p>不要只看：把 <code>cuh2o-ot.out</code> 丢进 <code>grep -n "SCF run converged\|ENERGY|\|PROGRAM ENDED"</code>，看自己几秒能定位；用 <code>opt-energy.txt</code> 画收敛曲线，判断该不该继续；用 <code>gaussian.py</code> 重建自由能面，再改横轴范围看边缘效应。能复现，才算学会。</p></div></div>';
    return h;
  }

  function demoPage(id) {
    const t = TOOLS.find((x) => x.id === id);
    if (!t) return pageHead("找不到这个工具", "地址里的工具名不对。") + '<p><a href="#/tools">回到工具箱</a></p>';
    return pageHead(t.t, t.d) +
      '<p><a class="back-link" href="#/tools">← 工具箱</a></p>' +
      '<div class="demo demo-page" data-demo="' + esc(t.id) + '"><div class="demo-body"></div></div>';
  }

  /* ---------------- 搜索 ---------------- */
  let searchIndex = null;
  function blockText(blocks) {
    const out = [];
    const skip = { type: 1, kind: 1, lang: 1, id: 1 };
    (function walk(v, key) {
      if (typeof v === "string") { if (!skip[key]) out.push(v); return; }
      if (Array.isArray(v)) { v.forEach((x) => walk(x)); return; }
      if (v && typeof v === "object") Object.keys(v).forEach((k) => walk(v[k], k));
    })(blocks);
    return out.join(" ");
  }
  function buildSearchIndex() {
    const idx = [];
    CHAPTERS.forEach((c) => {
      idx.push({ g: "章节", t: c.title, d: c.subtitle || "", u: "#/" + c.id });
      (c.sections || []).forEach((s) => idx.push({ g: "小节", t: s.id + " " + s.title, d: c.title, u: "#/" + c.id + "/" + s.id.replace(/\./g, "-"), body: blockText(s.blocks) }));
      (c.terms || []).forEach((t) => idx.push({ g: "术语", t: t.t, d: t.d, u: "#/glossary" }));
    });
    (state.manual || []).forEach((m) => idx.push({ g: "手册", t: m.title, d: m.doc, u: "https://manual.cp2k.org/trunk/" + m.doc + ".html", ext: true }));
    if (state.keywords) (state.keywords).forEach((k) => idx.push({ g: "关键词", t: k.name, d: k.path + " · " + (k.desc || ""), u: "#/reference?q=" + encodeURIComponent(k.name) }));
    idx.forEach((x) => { x.hay = (x.t + " " + (x.d || "") + " " + (x.body || "")).toLowerCase(); x.tl = x.t.toLowerCase(); });
    searchIndex = idx;
    return idx;
  }

  function openSearch() {
    const ov = $("#search-overlay");
    if (!ov) return;
    setDrawer("nav", false);
    setDrawer("toc", false);
    ov.classList.add("open");
    const inp = $("#search-input");
    inp.value = "";
    inp.focus();
    renderSearch("");
    if (!state.keywords) loadKeywords(() => { searchIndex = null; if (inp) renderSearch(inp.value); });
    if (!state.manual) loadScript("js/data/manual.js", () => { state.manual = window.MANUAL || []; searchIndex = null; });
  }
  function closeSearch(restore = false) { const ov = $("#search-overlay"); if (ov) ov.classList.remove("open"); if (restore) $("#search-btn")?.focus(); }

  let searchSel = 0, searchHits = [];
  function renderSearch(q) {
    const box = $("#search-results");
    if (!box) return;
    const idx = searchIndex || buildSearchIndex();
    const term = (q || "").trim().toLowerCase();
    if (!term) {
      box.innerHTML = '<div class="sr-group">快捷入口</div>' + [
        ["ch03", "第一个计算：水的单点能"], ["reference", "关键词速查"], ["map", "手册地图"], ["units", "单位换算"], ["tools", "工具箱"],
      ].map((x) => '<a class="sr" href="#/' + x[0] + '"><span class="sr-t">' + x[1] + '</span><span class="sr-k">↵</span></a>').join("");
      searchHits = [];
      searchSel = 0;
      return;
    }
    const hits = idx.filter((x) => x.hay.includes(term));
    hits.sort((a, b) => (a.tl.startsWith(term) ? 0 : 1) - (b.tl.startsWith(term) ? 0 : 1));
    const topHits = hits.slice(0, 40);
    searchHits = topHits;
    searchSel = 0;
    if (!hits.length) { box.innerHTML = '<div class="sr-empty">没有找到「' + esc(q) + "」</div>"; return; }
    let html = "", lastG = "";
    topHits.forEach((x, i) => {
      if (x.g !== lastG) { html += '<div class="sr-group">' + esc(x.g) + "</div>"; lastG = x.g; }
      html += '<a class="sr' + (i === 0 ? " sel" : "") + '" href="' + esc(x.u) + '"' + (x.ext ? ' target="_blank" rel="noopener"' : "") + ' data-i="' + i + '">' +
        '<span class="sr-t">' + esc(x.t) + '</span><span class="sr-d">' + esc((x.d || "").slice(0, 80)) + "</span></a>";
    });
    box.innerHTML = html;
  }

  function moveSearch(d) {
    const els = $$("#search-results .sr");
    if (!els.length) return;
    searchSel = clamp(searchSel + d, 0, els.length - 1);
    els.forEach((e, i) => e.classList.toggle("sel", i === searchSel));
    els[searchSel].scrollIntoView({ block: "nearest" });
  }

  /* ---------------- 数据懒加载 ---------------- */
  function loadScript(src, cb) {
    if (document.querySelector('script[data-src="' + src + '"]')) return cb && cb();
    const s = document.createElement("script");
    s.src = src + (src.indexOf("?") >= 0 ? "&" : "?") + "v=" + BUILD;
    s.dataset.src = src;
    s.onload = () => cb && cb();
    s.onerror = () => cb && cb();
    document.head.appendChild(s);
  }
  let kwQueue = [];
  function loadKeywords(cb) {
    if (state.keywords && state.keywords.length) return cb && cb();
    if (cb) kwQueue.push(cb);
    if (state.kwLoading) return;
    if (Array.isArray(window.KEYWORDS) && window.KEYWORDS.length) {
      state.keywords = window.KEYWORDS; searchIndex = null;
      const q = kwQueue; kwQueue = []; q.forEach((f) => f && f());
      return;
    }
    state.kwLoading = true;
    const done = () => {
      state.keywords = window.KEYWORDS || [];
      state.kwLoading = false;
      searchIndex = null;
      const q = kwQueue; kwQueue = [];
      q.forEach((f) => f && f());
    };
    loadScript("js/data/keywords.js", done);
  }

  /* ---------------- 路由 ---------------- */
  function parseHash() {
    const h = (location.hash || "").replace(/^#\/?/, "");
    const queryAt = h.indexOf("?");
    const parts = (queryAt < 0 ? h : h.slice(0, queryAt)).split("/");
    return { path: parts[0] || "", anchor: parts[1] || "", query: queryAt < 0 ? "" : h.slice(queryAt + 1) };
  }

  function render() {
    const r = parseHash();
    state.route = r;
    if (tocObserver) { tocObserver.disconnect(); tocObserver = null; }
    const view = $("#view");
    view.innerHTML = "";
    let c = null;
    if (!r.path) {
      view.innerHTML = homeHTML();
      document.title = "CP2K 学习手册 · 从第一行输入到科研计算";
    } else if (r.path === "reference") {
      view.innerHTML = pn(referenceHTML());
      document.title = "关键词速查 · CP2K 学习手册";
      initReference();
    } else if (r.path === "map") {
      view.innerHTML = pn(mapHTML());
      document.title = "手册地图 · CP2K 学习手册";
      initMap();
    } else if (r.path === "units") {
      view.innerHTML = pn(unitsHTML());
      document.title = "单位与常数 · CP2K 学习手册";
      initUnits();
    } else if (r.path === "glossary") {
      view.innerHTML = pn(glossaryHTML());
      document.title = "术语表 · CP2K 学习手册";
      initGlossary();
    } else if (r.path === "scripts") {
      view.innerHTML = pn(scriptsHTML());
      document.title = "脚本与样本 · CP2K 学习手册";
    } else if (r.path === "tools") {
      view.innerHTML = pn(r.anchor ? demoPage(r.anchor) : toolsHTML());
      document.title = (r.anchor ? (TOOLS.find((t) => t.id === r.anchor) || {}).t || "工具箱" : "工具箱") + " · CP2K 学习手册";
      mountAllDemos();
    } else if (r.path === "board") {
      view.innerHTML = pn(boardHTML());
      const pnEl = view.firstElementChild;
      if (pnEl) pnEl.classList.add("page-wide");
      document.title = "学习看板 · CP2K 学习手册";
      initBoard();
    } else if (r.path === "about") {
      view.innerHTML = pn(pageHead("关于本站", "内容来源、演示说明与离线用法。") +
        "<h3>内容从哪来</h3><p>课程主线来自《庚子计算 · AIMD 与 CP2K》讲义 1–5（PDF 转文本后重新组织），并整合了课程资料包里的 howto、专题讲义与真实练习输入（Au-H2O、Cu(100)+水、Au/TiO₂、QM/MM 元动力学、packmol 建模）。参数、默认值与语法边界以 <a href=\"https://manual.cp2k.org/trunk/\" target=\"_blank\" rel=\"noopener\">CP2K 官方手册（trunk 版）</a>为准：抓取了其中 3093 个页面（123 个方法/安装/教程页 + 2970 个输入参考页）。全站重编为 17 章中文课程，每章末尾的「来源」列出对应的讲义与手册页；关键词速查与手册地图直接由抓取数据生成。</p>" +
        "<h3>哪些是「示意」</h3><p>交互演示里的 SCF 收敛曲线、MD 恒温器、CUTOFF 网格分配都是教学模型：它们遵循手册里的定性规律（多层网格、DIIS/OT 的收敛速度、恒温器对温度的控制），但不是真实求解器，不能用来预测具体数值。正文中凡引用具体数值，都标明来自手册示例或需要自测。</p>" +
        "<h3>使用与许可</h3><p>站点代码（HTML/CSS/JS 与构建脚本）可自由用于学习与教学；手册文本与关键词说明版权归 CP2K 项目，按其许可使用；CP2K 本身是 GPLv2。示例在 Linux + cp2k.psmp 下验证语法，但不同版本、不同基组/赝势文件可能导致结果差异——正式计算前请以官方手册为准。</p>" +
        "<h3>怎么离线用</h3><p>把整个目录拷到任何机器，双击 <code>index.html</code> 即可。不需要联网，也不依赖任何 CDN。搜索用 <code>Ctrl K</code>，打印用顶栏的打印按钮（会去掉侧栏和按钮，只留正文）。</p>" +
        "<h3>反馈</h3><p>发现错误时，先对照本章「来源」里的手册页；若确认是本站写错，请记录章节号与小节号，方便修订。</p>");
    } else {
      c = CHAPTER_BY_ID.get(r.path);
      if (c) {
        view.innerHTML = chapterHTML(c);
        document.title = c.title + " · CP2K 学习手册";
        initChapter(c);
      } else {
        view.innerHTML = pn(pageHead("页面不存在", "这个地址没有对应的内容。") + '<p><a href="#/">回到首页</a></p>');
        document.title = "页面不存在 · CP2K 学习手册";
      }
    }
    const folder = folderForRoute(r);
    renderSidebar();
    const label = c ? c.title : (!r.path ? "学习路线" : r.path === "board" ? "学习看板" : (APPENDIX_PAGES.find((p) => p.id === r.path) || {}).t || "学习手册");
    $("#doc-title").textContent = label;
    $("#doc-crumb").textContent = folder + (c ? " · 第 " + c.num + " 章" : "");
    $("#toc-btn").hidden = !c;
    setDrawer("toc", false);
    setDrawer("nav", false);
    closeSearch();
    if (r.anchor) {
      requestAnimationFrame(() => {
        const el = document.getElementById(r.anchor);
        if (el) el.scrollIntoView({ block: "start" });
        else window.scrollTo(0, 0);
      });
    } else {
      window.scrollTo(0, 0);
    }
  }

  function mountAllDemos() {
    $$("[data-demo]").forEach((el) => {
      const id = el.dataset.demo;
      const d = window.DEMOS && window.DEMOS[id];
      const body = $(".demo-body", el);
      if (d && body) { try { d.mount(body); } catch (e) { body.innerHTML = '<div class="empty">演示加载失败。</div>'; } }
    });
  }

  /* ---------------- 全局事件 ---------------- */
  function initEvents() {
    window.addEventListener("hashchange", render);

    // 主题
    const applyTheme = (t) => {
      state.theme = t;
      document.documentElement.setAttribute("data-theme", t);
      const btn = $("#theme-btn");
      if (btn) { btn.textContent = t === "dark" ? "☀︎" : "☾"; btn.setAttribute("aria-pressed", String(t === "dark")); }
      store.set("cp2k.theme", t);
    };
    applyTheme(state.theme);
    document.addEventListener("click", (e) => {
      const action = e.target.closest && e.target.closest("#theme-btn,#print-btn,#menu-btn,#nav-close,#nav-backdrop,.copy-btn,#search-btn,#search-close,#toc-btn,#toc-close,.course-link,.toc a,.skip,#search-results .sr");
      if (!action) return;
      if (action.id === "theme-btn") applyTheme(state.theme === "dark" ? "light" : "dark");
      else if (action.id === "print-btn") window.print();
      else if (action.id === "menu-btn") {
        const open = !document.body.classList.contains("nav-open");
        setDrawer("nav", open, !open);
        if (open) $("#nav-close")?.focus();
      }
      else if (action.id === "nav-close" || action.id === "nav-backdrop") setDrawer("nav", false, true);
      else if (action.id === "search-btn") { e.preventDefault(); openSearch(); }
      else if (action.id === "search-close") closeSearch(true);
      else if (action.id === "toc-btn") {
        const open = !document.body.classList.contains("toc-open");
        setDrawer("toc", open, !open);
        if (open) $("#toc-close")?.focus();
      }
      else if (action.id === "toc-close") setDrawer("toc", false, true);
      else if (action.classList.contains("course-link")) setDrawer("nav", false);
      else if (action.closest(".toc")) setDrawer("toc", false);
      else if (action.closest("#search-results")) closeSearch();
      else if (action.classList.contains("skip")) { e.preventDefault(); $("#view").focus(); }
      else if (action.classList.contains("copy-btn")) {
        const btn = action;
        const pre = btn.closest(".code")?.querySelector("pre");
        if (!pre) return;
        const text = pre.textContent;
        const done = () => { btn.textContent = "已复制"; btn.classList.add("ok"); setTimeout(() => { btn.textContent = "复制"; btn.classList.remove("ok"); }, 1600); };
        if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(text).then(done).catch(() => fallbackCopy(text, done));
        else fallbackCopy(text, done);
      }
    });
    function fallbackCopy(text, cb) {
      const ta = document.createElement("textarea");
      ta.value = text; ta.style.position = "fixed"; ta.style.opacity = "0";
      document.body.appendChild(ta); ta.select();
      try { document.execCommand("copy"); cb(); } catch (e) {}
      document.body.removeChild(ta);
    }

    // 键盘
    const searchOverlay = $("#search-overlay");
    searchOverlay?.addEventListener("click", (e) => { if (e.target === searchOverlay) closeSearch(true); });
    document.addEventListener("click", (e) => {
      if (!document.body.classList.contains("toc-open")) return;
      if (e.target.closest(".toc") || e.target.closest("#toc-btn")) return;
      setDrawer("toc", false);
    });

    document.addEventListener("keydown", (e) => {
      const open = searchOverlay && searchOverlay.classList.contains("open");
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") { e.preventDefault(); open ? closeSearch(true) : openSearch(); return; }
      if (e.key === "/" && !open && !/input|textarea|select/i.test((e.target.tagName || ""))) { e.preventDefault(); openSearch(); return; }
      if (e.key === "Escape") {
        if (open) closeSearch(true);
        else if (document.body.classList.contains("toc-open")) setDrawer("toc", false, true);
        else if (document.body.classList.contains("nav-open")) setDrawer("nav", false, true);
        return;
      }
      if (!open) return;
      if (e.key === "Tab") {
        const actions = $$('#search-overlay input, #search-overlay button, #search-results a');
        const first = actions[0], last = actions[actions.length - 1];
        if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last?.focus(); }
        else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first?.focus(); }
      }
      if (e.key === "ArrowDown") { e.preventDefault(); moveSearch(1); }
      if (e.key === "ArrowUp") { e.preventDefault(); moveSearch(-1); }
      if (e.key === "Enter" && e.target.id === "search-input") {
        e.preventDefault();
        const sel = $("#search-results .sr.sel") || $("#search-results .sr");
        if (sel) { const href = sel.getAttribute("href"); closeSearch(); if (sel.target === "_blank") { window.open(href, "_blank"); } else { location.hash = href; } }
      }
    });

    const si = $("#search-input");
    if (si) {
      si.addEventListener("input", (e) => renderSearch(e.target.value));
    }
  }

  /* ---------------- 启动 ---------------- */

  function boot() {
    initEvents();
    if (!location.hash) history.replaceState(null, "", "#/");
    render();
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", boot);
  else boot();
})();



