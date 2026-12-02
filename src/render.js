// 渲染：把分页数据画成屏幕预览与打印共用的 DOM。
// 屏幕与打印用同一棵 DOM、同一套 mm 尺寸，@page 只负责换页，所见即所印。
import { GRID_RENDERERS } from "./grids.js";
import { computeLayout, paginate } from "./layout.js";

// 描红灰度档：第 1 个描红格最深，之后逐级变浅。档数按 repeats 动态取。
const TRACE_COLORS = ["#6f6f6f", "#9a9a9a", "#bdbdbd", "#d8d8d8", "#ececec"];

// 动态 @page：让浏览器打印纸张与用户所选尺寸/方向严格一致，边距为 0（边距由内容 padding 实现）。
let pageStyleEl = null;
function syncPageRule(pageW, pageH) {
  if (!pageStyleEl) {
    pageStyleEl = document.createElement("style");
    pageStyleEl.id = "dynamic-page-rule";
    document.head.appendChild(pageStyleEl);
  }
  pageStyleEl.textContent =
    `@page { size: ${pageW}mm ${pageH}mm; margin: 0; }`;
}

function traceColor(step, repeats) {
  // step 从 1 开始；repeats 包含范字格。把 step 映射到 5 档灰度。
  const span = Math.max(1, repeats - 1);
  const idx = Math.min(TRACE_COLORS.length - 1,
    Math.round(((step - 1) / span) * (TRACE_COLORS.length - 1)));
  return TRACE_COLORS[idx];
}

function buildCell(data, gridType, cellMm, repeats) {
  const cell = document.createElement("div");
  cell.className = "cell";
  cell.style.setProperty("--cell", `${cellMm}mm`);
  cell.innerHTML = GRID_RENDERERS[gridType]();
  if (data.role !== "empty") {
    const ch = document.createElement("span");
    ch.className = `char ${data.role === "model" ? "model" : "trace"}`;
    ch.textContent = data.char;
    if (data.role === "trace") {
      ch.style.color = traceColor(data.traceStep, repeats);
    }
    cell.appendChild(ch);
  }
  return cell;
}

/**
 * 渲染整个字帖。
 * options: {
 *   paper, orientation, marginMm, cellMm, gapMm, showHead, headMm,
 *   gridType, direction, repeats, fontFamily, chars(最终用字)
 * }
 */
export function renderWorkbook(options) {
  const layout = computeLayout(options);
  syncPageRule(layout.pageW, layout.pageH);
  const pages = paginate(options.chars, options.repeats, layout, options.direction);

  const stage = document.getElementById("stage");
  stage.innerHTML = "";

  pages.forEach((cells, pageIdx) => {
    const sheet = document.createElement("section");
    sheet.className = "sheet";
    sheet.style.width = `${layout.pageW}mm`;
    sheet.style.height = `${layout.pageH}mm`;
    sheet.style.padding = `${layout.marginMm}mm`;
    sheet.style.setProperty("--hand-font", options.fontFamily);

    if (options.showHead) {
      const head = document.createElement("div");
      head.className = "sheet-head";
      head.style.height = `${layout.headMm}mm`;
      head.innerHTML =
        `<span>姓名：<span class="blank">＿＿＿＿＿＿</span></span>` +
        `<span>日期：<span class="blank">＿＿＿＿年＿＿月＿＿日</span></span>` +
        `<span>第 ${pageIdx + 1} / ${pages.length} 页</span>`;
      sheet.appendChild(head);
    }

    const grid = document.createElement("div");
    grid.className = "grid-wrap";

    if (options.direction === "vertical") {
      // 竖排：页序列按列优先（最右列在前）。flex row-reverse 让第一列出现在最右。
      grid.style.flexDirection = "row-reverse";
      grid.style.gap = `${layout.gapMm}mm`;
      grid.style.justifyContent = "flex-start";
      for (let c = 0; c < layout.cols; c++) {
        const col = document.createElement("div");
        col.style.display = "flex";
        col.style.flexDirection = "column";
        col.style.gap = `${layout.gapMm}mm`;
        for (let r = 0; r < layout.rows; r++) {
          const data = cells[c * layout.rows + r];
          col.appendChild(buildCell(data, options.gridType, layout.cellMm, options.repeats));
        }
        grid.appendChild(col);
      }
    } else {
      // 横排：CSS grid 行优先，天然从左到右、从上到下。
      grid.style.gridTemplateColumns = `repeat(${layout.cols}, ${layout.cellMm}mm)`;
      grid.style.gap = `${layout.gapMm}mm`;
      grid.style.justifyContent = "center";
      for (const data of cells) {
        grid.appendChild(buildCell(data, options.gridType, layout.cellMm, options.repeats));
      }
    }
    sheet.appendChild(grid);
    stage.appendChild(sheet);
  });

  return { pages: pages.length, layout };
}
