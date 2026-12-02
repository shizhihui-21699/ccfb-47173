// 纸张尺寸（毫米）与分页布局计算。
// 所有长度在 DOM/CSS 中统一用 mm 单位，@page size 与纸张完全一致、页边距为 0，
// 内容区由 JS 按「纸张 − 四周边距」精确计算，保证打印不错页、不缩放。

export const PAPERS = {
  A4:     { label: "A4（210×297mm）", w: 210, h: 297 },
  A5:     { label: "A5（148×210mm）", w: 148, h: 210 },
  B5:     { label: "B5（176×250mm）", w: 176, h: 250 },
  Letter: { label: "Letter（216×279mm）", w: 216, h: 279 },
  Legal:  { label: "Legal（216×356mm）", w: 216, h: 356 },
  A3:     { label: "A3（297×420mm）", w: 297, h: 420 },
};

export const ORIENTATIONS = {
  portrait: { label: "竖版" },
  landscape: { label: "横版" },
};

/**
 * 计算一页可容纳的行列数与实际内容区。
 * opts: { paper, orientation, marginMm, cellMm, gapMm, headMm }
 * 返回 { pageW, pageH, contentW, contentH, cols, rows, gapMm, cellMm, headMm }
 */
export function computeLayout(opts) {
  const p = PAPERS[opts.paper] ?? PAPERS.A4;
  const landscape = opts.orientation === "landscape";
  const pageW = landscape ? p.h : p.w;
  const pageH = landscape ? p.w : p.h;
  const margin = opts.marginMm;
  const headMm = opts.showHead ? opts.headMm : 0;

  const contentW = pageW - margin * 2;
  const contentH = pageH - margin * 2 - headMm;
  const cell = opts.cellMm;
  const gap = opts.gapMm;

  // 格子间用 gap 分隔；n 个格子占 n*cell + (n-1)*gap
  const cols = Math.max(1, Math.floor((contentW + gap) / (cell + gap)));
  const rows = Math.max(1, Math.floor((contentH + gap) / (cell + gap)));
  return { pageW, pageH, contentW, contentH, cols, rows, gapMm: gap, cellMm: cell, headMm, marginMm: margin };
}

/**
 * 把「字 → 每组 repeats 格」的序列切分成页。
 * - vertical（竖排）：一列写满后，新列从右侧开始（从右往左排）；
 *   同列内部从上到下。每列 rows 格。
 * - horizontal（横排）：从左到右、从上到下。
 * 每组（一个范字 + repeats-1 个描红）不可跨页/跨列断开。
 *
 * chars: 最终用字数组；repeats: 每字占格数（含范字格）
 * 返回二维数组：pages[pageIdx] = 单元格序列 [{char, role:'model'|'trace'|'empty', traceStep}]
 * 竖排时序列按「列优先、列从右起」生成，渲染时用 CSS grid 的 direction 技巧还原。
 */
export function paginate(chars, repeats, layout, direction) {
  const { cols, rows } = layout;
  const perPage = cols * rows;
  const pages = [];
  let page = [];

  // 先把所有格子按「线性书写顺序」展开成组序列
  const groups = chars.map((ch) => {
    const cells = [{ char: ch, role: "model", traceStep: 0 }];
    for (let k = 1; k < repeats; k++) {
      cells.push({ char: ch, role: "trace", traceStep: k });
    }
    return cells;
  });

  const pushPage = () => {
    // 末页补空格，保证网格仍然整齐
    while (page.length < perPage) {
      page.push({ char: "", role: "empty", traceStep: -1 });
    }
    pages.push(page);
    page = [];
  };

  if (direction === "vertical") {
    // 竖排：一列 rows 格，列从右往左。组不能跨列（整组在同一列内写完）。
    // 按列构建；当前列放不下下一整组时先封列换新列，一页写满 cols 列后换页。
    let col = [];
    let colsUsed = 0;
    const flushCol = () => {
      while (col.length < rows) col.push({ char: "", role: "empty", traceStep: -1 });
      page.push(...col); // 页序列：先放最右列，依次向左
      col = [];
      colsUsed++;
      if (colsUsed === cols) { pushPage(); colsUsed = 0; }
    };
    for (const g of groups) {
      if (g.length > rows) {
        // 组比整列还高（极端参数）：先封当前列，每组独占新列，允许组内沿列自然延续到次页
        if (col.length) flushCol();
        col.push(...g);
        while (col.length >= rows) flushCol();
        continue;
      }
      if (col.length + g.length > rows) flushCol();
      col.push(...g);
      if (col.length === rows) flushCol();
    }
    if (col.length) flushCol();
    if (colsUsed > 0 || page.length) pushPage();
  } else {
    // 横排：行优先。组不能跨行（一行 cols 格）。
    let line = [];
    const flushLine = () => {
      while (line.length < cols) line.push({ char: "", role: "empty", traceStep: -1 });
      page.push(...line);
      line = [];
      if (page.length === perPage) pushPage();
    };
    for (const g of groups) {
      if (line.length + g.length > cols) flushLine();
      line.push(...g);
      if (line.length === cols) flushLine();
    }
    if (line.length) flushLine();
    if (page.length) pushPage();
  }
  return pages;
}
