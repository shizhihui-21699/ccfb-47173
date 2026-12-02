// 纯逻辑测试（node scripts/test-logic.mjs）。覆盖：去标点、简繁候选、竖排右起分页、组不跨断。
import { cleanText, findAmbiguous, getTcCandidates, applyTraditional } from "../src/text.js";
import { computeLayout, paginate, PAPERS } from "../src/layout.js";

let pass = 0, fail = 0;
function eq(actual, expected, name) {
  const a = JSON.stringify(actual), e = JSON.stringify(expected);
  if (a === e) { pass++; console.log(`  ✓ ${name}`); }
  else { fail++; console.log(`  ✗ ${name}\n    expected ${e}\n    actual   ${a}`); }
}
function ok(cond, name) {
  if (cond) { pass++; console.log(`  ✓ ${name}`); }
  else { fail++; console.log(`  ✗ ${name}`); }
}

console.log("— 去标点 —");
{
  const { chars, removedCount } = cleanText("永和九年，岁在癸丑。 暮春之初！");
  eq(chars, ["永","和","九","年","岁","在","癸","丑","暮","春","之","初"], "中英文标点与空格全部去除，字序不变");
  eq(removedCount, 4, "标点/空格计数（， 。 空格 ！）");
}
{
  const { chars } = cleanText("天地玄黄，宇宙洪荒。");
  eq(chars.length, 8, "全角逗号句号去除");
}
{
  const { chars } = cleanText("Hello, 世界! 123.");
  eq(chars, ["H","e","l","l","o","世","界","1","2","3"], "字母数字保留");
}
{
  const { chars } = cleanText("「學而時習之」——不亦說乎？");
  eq(chars.join(""), "學而時習之不亦說乎", "书名号、破折号、问号去除，繁体保留");
}
{
  const cases = [
    ["天地玄黄 🎉✨ 宇宙洪荒", "天地玄黄宇宙洪荒"],
    ["国旗🇨🇳飘扬", "国旗飘扬"],
    ["a·b＃c＠d", "abcd"],
    ["分数½乘号×除号÷", "分数乘号除号"],
    ["版权©所有®价格€100", "版权所有价格100"],
  ];
  for (const [input, expect] of cases) {
    eq(cleanText(input).chars.join(""), expect, `特殊符号去除：${input}`);
  }
  // CJK 汉字（含常用字与繁体）不受符号过滤影响
  eq(cleanText("永國畫發龍臺灣").chars.join(""), "永國畫發龍臺灣", "繁简汉字全部保留");
}

console.log("— 简繁候选 —");
{
  const r = getTcCandidates("发");
  ok(r.ambiguous && r.candidates.length === 2, "发 一对多");
  eq(r.candidates.map(c => c.glyph), ["發","髮"], "发 候选顺序与用法表一致");
  ok(!!r.candidates[0].usage, "发 带用法提示");
}
{
  const r = getTcCandidates("国");
  ok(!r.ambiguous && r.candidates[0].glyph === "國", "国 单一映射 國");
}
{
  const r = getTcCandidates("人");
  ok(!r.ambiguous && r.candidates[0].glyph === "人", "人 繁简同形，返回原字");
}
{
  const amb = findAmbiguous(["我","爱","理","发","和","吃","面","条"]);
  eq(amb.map(a => a.simp), ["发","面"], "findAmbiguous 去重并按首次出现排序");
  ok(amb[0].contexts.length === 1 && amb[0].contexts[0].includes("理发"), "上下文片段正确");
}
{
  const chars = ["理","发"];
  eq(applyTraditional(chars, new Map([["发","髮"]])), ["理","髮"], "老师选择「髮」生效（理发→理髮）");
  eq(applyTraditional(chars, new Map()), ["理","發"], "未选择时取推荐第一项（發）");
}
{
  const chars = ["台","湾","刮","台","风"];
  const choices = new Map([["台","臺"]]);
  eq(applyTraditional(chars, choices), ["臺","灣","颳","臺","風"], "同一字多处出现统一选择；刮→颳");
}

console.log("— 布局计算 —");
{
  const lay = computeLayout({ paper: "A4", orientation: "portrait", marginMm: 12, cellMm: 14, gapMm: 1.5, showHead: true, headMm: 8 });
  eq(lay.pageW, 210, "A4 竖版页宽 210mm"); eq(lay.pageH, 297, "A4 竖版页高 297mm");
  // 内容宽 210-24=186；floor((186+1.5)/15.5)=floor(12.09)=12
  eq(lay.cols, 12, "A4 14mm 格横向 12 列");
  // 内容高 297-24-8=265；floor((265+1.5)/15.5)=floor(17.19)=17
  eq(lay.rows, 17, "A4 14mm 格纵向 17 行");
  ok(lay.cols * lay.cellMm + (lay.cols - 1) * lay.gapMm <= lay.contentW + 1e-9, "内容不超出页宽");
  ok(lay.rows * lay.cellMm + (lay.rows - 1) * lay.gapMm <= lay.contentH + 1e-9, "内容不超出页高");
}
{
  const lay = computeLayout({ paper: "A4", orientation: "landscape", marginMm: 10, cellMm: 20, gapMm: 2, showHead: false, headMm: 8 });
  eq([lay.pageW, lay.pageH], [297, 210], "横版宽高互换");
}

console.log("— 横排分页：组不跨行 —");
{
  const lay = { cols: 4, rows: 3, cellMm: 10, gapMm: 1 }; // 每页 12 格
  const chars = ["A","B","C","D"];
  const pages = paginate(chars, 4, lay, "horizontal");
  eq(pages.length, 2, "4 字 × 4 格 = 16 格 → 2 页（12/页）");
  // 第一行 4 格放 A 组；第二行 4 格放 B 组；第三行 4 格放 C 组；D 组到第二页第一行
  const p0 = pages[0];
  eq(p0.slice(0, 4).map(c => c.char + c.role[0]), ["Am","At","At","At"], "首行 A 范字+3描红");
  eq(p0.slice(4, 8).map(c => c.char), ["B","B","B","B"], "第二行 B 组");
  eq(p0.slice(8, 12).map(c => c.char), ["C","C","C","C"], "第三行 C 组（D 不挤进本行）");
  eq(pages[1].slice(0, 4).map(c => c.char), ["D","D","D","D"], "D 组整体到次页");
  ok(pages[1].slice(4).every(c => c.role === "empty"), "末页补空格");
}
{
  // 行宽 5、组宽 4：每组后留 1 空格再换组，组绝不拆行
  const lay = { cols: 5, rows: 2, cellMm: 10, gapMm: 1 };
  const pages = paginate(["A","B"], 4, lay, "horizontal");
  const p0 = pages[0];
  eq(p0.slice(0, 4).map(c => c.char), ["A","A","A","A"], "A 组完整");
  ok(p0[4].role === "empty", "行尾空格补齐");
  eq(p0.slice(5, 9).map(c => c.char), ["B","B","B","B"], "B 组从新行开始");
}

console.log("— 竖排分页：从右往左、组不跨列 —");
{
  const lay = { cols: 3, rows: 4, cellMm: 10, gapMm: 1 }; // 每页 3 列 × 4 行
  const pages = paginate(["A","B","C"], 4, lay, "vertical");
  eq(pages.length, 1, "3 字×4格=12 格正好一页");
  // 页序列：最右列（第 0 段）= A 组，中间列 = B 组，最左列 = C 组
  const p0 = pages[0];
  eq(p0.slice(0, 4).map(c => c.char), ["A","A","A","A"], "最右列（首列）为 A，从上到下");
  eq(p0.slice(4, 8).map(c => c.char), ["B","B","B","B"], "右起第二列为 B");
  eq(p0.slice(8, 12).map(c => c.char), ["C","C","C","C"], "右起第三列（最左）为 C");
}
{
  // 列高 5、组宽 4：组后留 1 空再换列，不跨列
  const lay = { cols: 2, rows: 5, cellMm: 10, gapMm: 1 };
  const pages = paginate(["A","B","C"], 4, lay, "vertical");
  const p0 = pages[0];
  eq(p0.slice(0, 4).map(c => c.char), ["A","A","A","A"], "右列 A 组");
  ok(p0[4].role === "empty", "列尾空格");
  eq(p0.slice(5, 9).map(c => c.char), ["B","B","B","B"], "左列 B 组");
  ok(p0[9].role === "empty", "第二列列尾空格");
  eq(pages[1].slice(0, 4).map(c => c.char), ["C","C","C","C"], "C 组换到次页最右列");
}
{
  // 列高 17、组宽 4：列内可连续放多组，但组绝不跨列断开（回归测试：第二组必须完整）
  const lay = { cols: 12, rows: 17, cellMm: 10, gapMm: 1 };
  const pages = paginate(["永","和","九"], 4, lay, "vertical");
  const col0 = pages[0].slice(0, 17);
  eq(col0.slice(0, 4).map(c => c.char), ["永","永","永","永"], "首列第一组「永」完整");
  eq(col0.slice(4, 8).map(c => c.char), ["和","和","和","和"], "首列第二组「和」完整不跨列");
  eq(col0.slice(8, 12).map(c => c.char), ["九","九","九","九"], "首列第三组「九」完整");
  ok(col0.slice(12).every(c => c.role === "empty"), "列尾 5 格补空");
}
{
  // 组比列还高时（repeats > rows）：每组独占新列，不丢字
  const lay = { cols: 2, rows: 3, cellMm: 10, gapMm: 1 };
  const pages = paginate(["A","B"], 4, lay, "vertical");
  const all = pages.flat().filter(c => c.role !== "empty").map(c => c.char);
  eq(all, ["A","A","A","A","B","B","B","B"], "极端情况不丢字、不重字");
}

console.log("— 描红角色标记 —");
{
  const lay = { cols: 10, rows: 10, cellMm: 10, gapMm: 1 };
  const pages = paginate(["永"], 5, lay, "horizontal");
  const g = pages[0].slice(0, 5);
  eq(g.map(c => c.role), ["model","trace","trace","trace","trace"], "首格范字，其余描红");
  eq(g.map(c => c.traceStep), [0,1,2,3,4], "traceStep 递增");
}

console.log("— 各纸张与方向不越界 —");
for (const [paper, w, h] of [["A4",210,297],["A5",148,210],["B5",176,250],["Letter",216,279],["Legal",216,356],["A3",297,420]]) {
  for (const orient of ["portrait","landscape"]) {
    const lay = computeLayout({ paper, orientation: orient, marginMm: 12, cellMm: 14, gapMm: 1.5, showHead: true, headMm: 8 });
    const expectW = orient === "portrait" ? w : h;
    const expectH = orient === "portrait" ? h : w;
    ok(lay.pageW === expectW && lay.pageH === expectH, `${paper} ${orient} 尺寸`);
    ok(lay.cols >= 1 && lay.rows >= 1, `${paper} ${orient} 至少 1×1 格`);
    const usedW = lay.cols * lay.cellMm + (lay.cols - 1) * lay.gapMm;
    const usedH = lay.rows * lay.cellMm + (lay.rows - 1) * lay.gapMm;
    ok(usedW <= lay.contentW + 1e-9 && usedH <= lay.contentH + 1e-9, `${paper} ${orient} 内容不越界`);
  }
}

console.log("— 每字 8 格（1 范 + 7 描红）—");
{
  const lay = computeLayout({ paper: "A4", orientation: "portrait", marginMm: 12, cellMm: 14, gapMm: 1.5, showHead: false, headMm: 8 });
  const pages = paginate(["永","和"], 8, lay, "horizontal");
  const all = pages.flat();
  const groups = all.filter(c => c.role !== "empty");
  eq(groups.length, 16, "2 字 × 8 格 = 16 个有效格");
  eq(groups.filter(c => c.role === "model").length, 2, "2 个范字");
  eq(groups.filter(c => c.role === "trace").length, 14, "14 个描红");
  // 每组 8 格必须完整在同一行
  const perLine = lay.cols;
  ok(perLine >= 8, `每行 ${perLine} 格容得下 8 格组`);
}

console.log("— 超大格子（30mm）仍能放下至少 1 格 —");
{
  const lay = computeLayout({ paper: "A5", orientation: "portrait", marginMm: 10, cellMm: 30, gapMm: 2, showHead: true, headMm: 8 });
  ok(lay.cols >= 1 && lay.rows >= 1, `A5 30mm 格：${lay.cols}×${lay.rows}`);
  const pages = paginate(["永"], 3, lay, "horizontal");
  eq(pages.flat().filter(c => c.role !== "empty").length, 3, "大格组正常分页不丢字");
}

console.log("— 单字输入 —");
{
  const lay = { cols: 5, rows: 5, cellMm: 10, gapMm: 1 };
  const pages = paginate(["永"], 4, lay, "vertical");
  eq(pages.length, 1, "单字一页");
  eq(pages[0].filter(c => c.role === "model").length, 1, "单字一个范字");
}

console.log("— 空输入不产生页 —");
{
  const lay = { cols: 5, rows: 5, cellMm: 10, gapMm: 1 };
  eq(paginate([], 4, lay, "horizontal"), [], "横排空输入零页");
  eq(paginate([], 4, lay, "vertical"), [], "竖排空输入零页");
}

console.log("— 横排与竖排总有效格数一致（同一内容）—");
{
  const lay = { cols: 6, rows: 8, cellMm: 10, gapMm: 1 };
  const chars = ["天","地","玄","黄","宇","宙","洪","荒","日","月"];
  const h = paginate(chars, 4, lay, "horizontal").flat().filter(c => c.role !== "empty").length;
  const v = paginate(chars, 4, lay, "vertical").flat().filter(c => c.role !== "empty").length;
  eq(h, chars.length * 4, "横排有效格数");
  eq(v, h, "竖排有效格数与横排一致");
}

console.log(`\n${fail === 0 ? "✅" : "❌"} ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
