// 字帖生成器主控制器：状态、字体探测、繁体选择弹窗、生成与打印。
import { cleanText, findAmbiguous, getTcCandidates, applyTraditional } from "./text.js";
import { renderWorkbook } from "./render.js";
import { PAPERS } from "./layout.js";

const SAMPLE = "永和九年，岁在癸丑，暮春之初，会于会稽山阴之兰亭，修禊事也。群贤毕至，少长咸集。";

// 字体表：[探测用的主字体名, 完整 css font-family 堆栈, 显示名, 是否书法字体]
// 覆盖 macOS（华文/苹方体系）、Windows（中易/微软体系）、Linux（文泉驿/AR PL 体系）。
const FONT_OPTIONS = [
  ["STKaiti", '"STKaiti","华文楷体","Kaiti SC","KaiTi","楷体","標楷體","AR PL UKai CN","DFKai-SB",serif', "华文/系统楷书（推荐）", true],
  ["STLibian", '"STLibian","隶变-简","LiSu","隶书","AR PL UKai CN",serif', "隶书（如有）", true],
  ["STXingkai", '"STXingkai","华文行楷","行楷-简",cursive', "华文行楷（如有）", true],
  ["STFangsong", '"STFangsong","华文仿宋","FangSong","仿宋","仿宋體",serif', "仿宋（硬笔风）", true],
  ["STSong", '"STSong","华文宋体","Songti SC","SimSun","宋体","新宋体",serif', "宋体", false],
  ["PingFang SC", '"PingFang SC","Microsoft YaHei","Heiti SC","黑体-简",sans-serif', "黑体（无笔锋，备用）", false],
  ["YouYuan", '"YouYuan","Yuanti SC","幼圆",sans-serif', "圆体（备用）", false],
];

const state = {
  rawText: SAMPLE,
  script: "simp",
  fontFamily: FONT_OPTIONS[0][1],
  gridType: "mi",
  direction: "horizontal",
  repeats: 4,
  cellMm: 14,
  gapMm: 1.5,
  marginMm: 12,
  paper: "A4",
  orientation: "portrait",
  showHead: true,
  headMm: 8,
  tcChoices: new Map(), // 简体字 → 老师选定的繁体字形
  lastChars: null,      // 最近一次清洗后的用字（简体原文）
};

const $ = (id) => document.getElementById(id);

/* ---------- 字体可用性探测 ----------
 * headless/部分浏览器里 measureText 对缺失字体不改变宽度，document.fonts.check
 * 又只解析字体名而不验证字形，两者都不可单独依赖。
 * 可靠办法：先取「肯定不存在的字体」的回退指纹（多探针宽度拼接），
 * 真实安装的字体至少有一个探针宽度与回退指纹不同（楷/宋/黑/隶字形宽度必然有别）。
 */
const FONT_PROBES = ["永國畫發龍齉籲", "iiiWWW000mmm", "藝術書法臺灣", "日月金木水火土"];
function fontWidthFingerprint(ctx, family) {
  ctx.font = `72px "${family}"`;
  return FONT_PROBES.map((p) => ctx.measureText(p).width.toFixed(2)).join("|");
}
function fontAvailable(familyName) {
  const canvas = fontAvailable._canvas ||= document.createElement("canvas");
  const ctx = canvas.getContext("2d");
  const ghost = `__NoSuchFont_${familyName.replace(/\W/g, "")}__`;
  const fallback = fontWidthFingerprint(ctx, ghost);
  return fontWidthFingerprint(ctx, familyName) !== fallback;
}

function initFonts() {
  const sel = $("fontSelect");
  let firstUsable = null;
  for (const [probeName, stack, label, isHand] of FONT_OPTIONS) {
    const ok = fontAvailable(probeName);
    const opt = document.createElement("option");
    opt.value = stack;
    opt.textContent = label + (ok ? "" : "（本机未安装，打印时可能回退）");
    sel.appendChild(opt);
    if (ok && isHand && !firstUsable) firstUsable = stack;
  }
  if (firstUsable) {
    state.fontFamily = firstUsable;
    sel.value = firstUsable;
  }
  updateFontHint();
  sel.addEventListener("change", () => {
    state.fontFamily = sel.value;
    updateFontHint();
    regenerate();
  });
}

function updateFontHint() {
  const isHand = FONT_OPTIONS.find(([, s]) => s === state.fontFamily)?.[3];
  $("fontHint").textContent = isHand
    ? "书法字体：范字带笔锋，适合字帖。"
    : "当前为印刷字体，仅建议特殊用途使用。";
}

/* ---------- 控件绑定 ---------- */
function bindControls() {
  $("rawText").value = state.rawText;
  $("rawText").addEventListener("input", (e) => {
    state.rawText = e.target.value;
    // 文字变了，旧的一对多选择可能已不适用，清空让弹窗重新收集
    state.tcChoices = new Map();
  });

  document.querySelectorAll('input[name="script"]').forEach((r) => {
    r.addEventListener("change", () => { state.script = r.value; });
  });
  document.querySelectorAll('input[name="direction"]').forEach((r) => {
    r.addEventListener("change", () => { state.direction = r.value; regenerate(); });
  });
  const simpleBind = (id, key, type = "value") => {
    $(id).addEventListener("change", (e) => {
      state[key] = type === "number" ? Number(e.target.value) : e.target.value;
      regenerate();
    });
  };
  simpleBind("gridType", "gridType");
  simpleBind("repeats", "repeats", "number");
  simpleBind("cellMm", "cellMm", "number");
  simpleBind("gapMm", "gapMm", "number");
  simpleBind("marginMm", "marginMm", "number");
  simpleBind("paper", "paper");
  simpleBind("orientation", "orientation");
  $("showHead").addEventListener("change", (e) => {
    state.showHead = e.target.checked;
    regenerate();
  });

  $("generateBtn").addEventListener("click", onGenerate);
  $("printBtn").addEventListener("click", () => window.print());
  $("resetBtn").addEventListener("click", () => {
    state.rawText = SAMPLE;
    state.tcChoices = new Map();
    $("rawText").value = SAMPLE;
    onGenerate();
  });
}

/* ---------- 生成流程 ---------- */
function currentOptions(chars) {
  return {
    ...state,
    chars,
  };
}

function onGenerate() {
  // 繁体选择弹窗打开期间，忽略背景上的生成请求，避免状态错乱
  if ($("tcMask").classList.contains("show")) return;
  const { chars, removedCount } = cleanText(state.rawText);
  if (chars.length === 0) {
    $("stat").innerHTML = "⚠️ 去除标点后没有可用文字，请输入内容。";
    $("stage").innerHTML = "";
    $("pageInfo").textContent = "";
    return;
  }
  state.lastChars = chars;

  if (state.script === "trad") {
    const ambiguous = findAmbiguous(chars);
    const unresolved = ambiguous.filter((a) => !state.tcChoices.has(a.simp));
    if (unresolved.length > 0) {
      openTcModal(ambiguous);
      return;
    }
  }
  doRender(chars, removedCount);
}

function doRender(chars, removedCount = 0) {
  const finalChars = state.script === "trad"
    ? applyTraditional(chars, state.tcChoices)
    : chars.slice();

  const result = renderWorkbook(currentOptions(finalChars));
  const totalCells = result.layout.cols * result.layout.rows;
  $("stat").innerHTML =
    `有效字 <b>${chars.length}</b> 个 · 去除标点 <b>${removedCount}</b> 个 · ` +
    `每字 <b>${state.repeats}</b> 格（1 范字 + ${state.repeats - 1} 描红）<br>` +
    `每页 <b>${result.layout.cols}×${result.layout.rows}=${totalCells}</b> 格 · ` +
    `共 <b>${result.pages}</b> 页 · ${PAPERS[state.paper].label} · ` +
    `格 ${result.layout.cellMm}mm`;
  $("pageInfo").textContent = `共 ${result.pages} 页 · ${state.direction === "vertical" ? "竖排右起" : "横排左起"}`;
}

function regenerate() {
  if (state.lastChars && state.lastChars.length) doRender(state.lastChars);
}

/* ---------- 繁体一对多弹窗 ---------- */
function openTcModal(ambiguous) {
  const body = $("tcBody");
  body.innerHTML = "";
  ambiguous.forEach((item, idx) => {
    const { candidates } = getTcCandidates(item.simp);
    const current = state.tcChoices.get(item.simp) || candidates[0].glyph;
    const wrap = document.createElement("div");
    wrap.className = "tc-item";
    wrap.dataset.simp = item.simp;

    const ctx = item.contexts.slice(0, 3).map((c) => `「${c}」`).join("、");
    wrap.innerHTML =
      `<div><span class="tc-simp">${item.simp}</span>` +
      `<span class="tc-ctx">出现 ${item.contexts.length} 次，例：${ctx}</span></div>`;

    const opts = document.createElement("div");
    opts.className = "tc-opts";
    candidates.forEach((c, ci) => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "tc-opt" + (c.glyph === current ? " selected" : "");
      btn.innerHTML = `<span class="glyph">${c.glyph}</span>` +
        (c.usage ? `<span class="usage">${c.usage}</span>` : `<span class="usage">候选 ${ci + 1}</span>`);
      btn.addEventListener("click", () => {
        opts.querySelectorAll(".tc-opt").forEach((b) => b.classList.remove("selected"));
        btn.classList.add("selected");
        state.tcChoices.set(item.simp, c.glyph);
      });
      opts.appendChild(btn);
    });
    wrap.appendChild(opts);
    body.appendChild(wrap);
  });

  $("tcMask").classList.add("show");

  $("tcConfirm").onclick = () => {
    // 未点选的项取第一个候选
    ambiguous.forEach((item) => {
      if (!state.tcChoices.has(item.simp)) {
        state.tcChoices.set(item.simp, getTcCandidates(item.simp).candidates[0].glyph);
      }
    });
    closeModalAndRender();
  };
  $("tcUseRecommended").onclick = () => {
    ambiguous.forEach((item) => {
      state.tcChoices.set(item.simp, getTcCandidates(item.simp).candidates[0].glyph);
    });
    closeModalAndRender();
  };

  // ESC 或点击遮罩：放弃本次繁体转换，回到简体视图（避免停在未决状态）
  const cancel = () => {
    $("tcMask").classList.remove("show");
    state.script = "simp";
    document.querySelector('input[name="script"][value="simp"]').checked = true;
    if (state.lastChars && state.lastChars.length) doRender(state.lastChars);
  };
  $("tcMask").onclick = (e) => { if (e.target === $("tcMask")) cancel(); };
  if (!openTcModal._keyBound) {
    document.addEventListener("keydown", (e) => {
      if (e.key === "Escape" && $("tcMask").classList.contains("show")) cancel();
    });
    openTcModal._keyBound = true;
  }
}

function closeModalAndRender() {
  $("tcMask").classList.remove("show");
  const { chars, removedCount } = cleanText(state.rawText);
  state.lastChars = chars;
  doRender(chars, removedCount);
}

/* ---------- 启动 ---------- */
initFonts();
bindControls();
onGenerate();
