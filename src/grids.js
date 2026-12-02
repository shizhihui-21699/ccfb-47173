// 三种练习格的辅助线绘制。统一 100×100 viewBox，实际尺寸由 CSS 控制，打印任意 DPI 都清晰。
// 颜色走 CSS 变量，可在设置里换「浅红/黑白」配色。

const RED = "var(--grid-red)";
const BLUE = "var(--grid-blue)";
const BORDER = "var(--grid-border)";

function svgWrap(inner, extraAttrs = "") {
  return `<svg viewBox="0 0 100 100" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" ${extraAttrs}>${inner}</svg>`;
}

// 外框：四周满格粗实线
function outerRect(color = BORDER) {
  return `<rect x="0.6" y="0.6" width="98.8" height="98.8" fill="none" stroke="${color}" stroke-width="1.6"/>`;
}

// 虚线（辅助线统一用细虚线）
function dashedLine(x1, y1, x2, y2, color, width = 0.9) {
  return `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="${color}" ` +
    `stroke-width="${width}" stroke-dasharray="3.2 2.4" stroke-linecap="round"/>`;
}
function solidLine(x1, y1, x2, y2, color, width = 0.9) {
  return `<line x1="${x1}" y1="${y1}" x2="${y2}" y2="${y2}" stroke="${color}" stroke-width="${width}"/>`;
}

/*
 * 米字格：外框 + 横中线 + 竖中线 + 两条对角虚线
 * 用于楷书基础笔法练习，对角线帮助定位撇捺角度。
 */
export function miGrid() {
  return svgWrap(
    outerRect() +
    dashedLine(0, 50, 100, 50, RED) +
    dashedLine(50, 0, 50, 100, RED) +
    dashedLine(0, 0, 100, 100, RED) +
    dashedLine(100, 0, 0, 100, RED)
  );
}

/*
 * 田字格：外框 + 横中线 + 竖中线（无对角线）
 * 用于结构相对简单、已掌握基本笔画后的练习。
 */
export function tianGrid() {
  return svgWrap(
    outerRect() +
    dashedLine(0, 50, 100, 50, RED) +
    dashedLine(50, 0, 50, 100, RED)
  );
}

/*
 * 回宫格：外框 + 内框（实线，约占 60%）+ 内框十字虚线
 * 外框约束字的最大边界，内框约束字的主体（中宫），
 * 帮助理解中宫收紧、主笔外展。外红内蓝以区分两层边界。
 */
export function huiGrid() {
  const inner = 20; // 内框边距：100 的 20% → 内框占 60%
  return svgWrap(
    outerRect() +
    `<rect x="${inner}" y="${inner}" width="${100 - inner * 2}" height="${100 - inner * 2}" ` +
      `fill="none" stroke="${BLUE}" stroke-width="1.1"/>` +
    dashedLine(inner, 50, 100 - inner, 50, BLUE, 0.7) +
    dashedLine(50, inner, 50, 100 - inner, BLUE, 0.7)
  );
}

/* 空白方格（无辅助线，用于自由练习） */
export function blankGrid() {
  return svgWrap(outerRect());
}

export const GRID_RENDERERS = {
  mi: miGrid,
  tian: tianGrid,
  hui: huiGrid,
  blank: blankGrid,
};

export const GRID_LABELS = {
  mi: "米字格",
  tian: "田字格",
  hui: "回宫格",
  blank: "空白方格",
};
