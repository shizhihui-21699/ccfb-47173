// 基于 Chrome DevTools Protocol 的浏览器交互测试（无第三方依赖，Node 内置 WebSocket）。
// 用法：先以 --remote-debugging-port=9222 启动 Chrome 打开页面，再 node scripts/cdp-test.mjs
const BASE = "http://127.0.0.1:9222";

let msgId = 0;
function connect(wsUrl) {
  const ws = new WebSocket(wsUrl);
  const pending = new Map();
  const listeners = [];
  ws.addEventListener("message", (ev) => {
    const msg = JSON.parse(ev.data);
    if (msg.id && pending.has(msg.id)) {
      const { resolve, reject } = pending.get(msg.id);
      pending.delete(msg.id);
      msg.error ? reject(new Error(JSON.stringify(msg.error))) : resolve(msg.result);
    } else if (msg.method) {
      listeners.forEach((fn) => fn(msg));
    }
  });
  return {
    ready: new Promise((res) => ws.addEventListener("open", () => res())),
    // sessionId 用于 flatten 模式下把命令路由到 attach 的 page target
    send(method, params = {}, sessionId) {
      const id = ++msgId;
      ws.send(JSON.stringify({ id, method, params, ...(sessionId ? { sessionId } : {}) }));
      return new Promise((resolve, reject) => pending.set(id, { resolve, reject }));
    },
    on(fn) { listeners.push(fn); },
    close() { ws.close(); },
  };
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let failures = 0;
function check(name, cond, detail = "") {
  if (cond) console.log(`  ✓ ${name}`);
  else { failures++; console.log(`  ✗ ${name} ${detail}`); }
}

const run = async () => {
  // 自己导航到目标页（新版 Chrome 已禁用 /json/new 的 GET 建标签）
  const ver = await (await fetch(`${BASE}/json/version`)).json();
  const cdp = connect(ver.webSocketDebuggerUrl);
  await cdp.ready;
  // browser 端点需要先 attach 到一个 page target，所有命令走 session
  const targets = await cdp.send("Target.getTargets");
  let targetId = targets.targetInfos.find((t) => t.type === "page")?.targetId;
  const att = await cdp.send("Target.attachToTarget", { targetId, flatten: true });
  const sessionId = att.sessionId;
  const sendInPage = async (method, params = {}) =>
    cdp.send(method, params, sessionId);
  await sendInPage("Page.enable");
  await sendInPage("Page.navigate", { url: "http://127.0.0.1:8765/index.html" });
  await sleep(1500);

  await sendInPage("Runtime.enable");

  const evalJs = async (expr) => {
    const r = await sendInPage("Runtime.evaluate", {
      expression: expr, returnByValue: true, awaitPromise: true,
    });
    if (r.exceptionDetails) throw new Error("JS异常: " + JSON.stringify(r.exceptionDetails.exception?.description || r.exceptionDetails.text));
    return r.result.value;
  };
  const click = async (sel) => evalJs(`document.querySelector(${JSON.stringify(sel)}).click()`);
  const setVal = async (sel, val) => evalJs(`
    (() => { const el = document.querySelector(${JSON.stringify(sel)});
      el.value = ${JSON.stringify(val)}; el.dispatchEvent(new Event('change', {bubbles:true})); })()`);
  const setRadio = async (name, val) => evalJs(`
    (() => { const el = document.querySelector('input[name="${name}"][value="${val}"]');
      el.checked = true; el.dispatchEvent(new Event('change', {bubbles:true})); })()`);
  // 安全设置文本框值（自动转义引号）
  const setText = async (sel, val) => evalJs(`
    (() => { const el = document.querySelector(${JSON.stringify(sel)});
      el.value = ${JSON.stringify(val)}; el.dispatchEvent(new Event('input', {bubbles:true})); })()`);
  // 彻底复位：简体 + 关闭弹窗 + 清空旧选择
  const resetToSimp = async () => {
    await setRadio("script", "simp");
    await evalJs(`document.getElementById('tcMask').classList.remove('show')`);
  };
  const screenshot = async (path) => {
    const { data } = await sendInPage("Page.captureScreenshot", { format: "png" });
    const { writeFileSync } = await import("node:fs");
    writeFileSync(path, Buffer.from(data, "base64"));
  };

  // 等模块初始化完成
  for (let i = 0; i < 30; i++) {
    const ready = await evalJs("!!document.querySelector('#stage .sheet')").catch(() => false);
    if (ready) break;
    await sleep(200);
  }

  console.log("— 初始渲染 —");
  const init = await evalJs(`({
    sheets: document.querySelectorAll('.sheet').length,
    cells: document.querySelectorAll('.sheet:first-child .cell').length,
    models: document.querySelectorAll('.sheet:first-child .char.model').length,
    traces: document.querySelectorAll('.sheet:first-child .char.trace').length,
    miLines: document.querySelectorAll('.sheet:first-child .cell svg line').length,
    fontHint: document.getElementById('fontHint').textContent,
    selectedFont: document.getElementById('fontSelect').selectedOptions[0].textContent,
  })`);
  check("首屏生成 1 页", init.sheets === 1, JSON.stringify(init));
  check("首屏 204 格（12×17）", init.cells === 204, `实际 ${init.cells}`);
  check("33 个范字", init.models === 33, `实际 ${init.models}`);
  check("99 个描红（33×3）", init.traces === 99, `实际 ${init.traces}`);
  check("米字格每格 4 条辅助线", init.miLines === 204 * 4, `实际 ${init.miLines}`);
  check("字体探测不再误报", !init.selectedFont.includes("未安装"), init.selectedFont);
  check("默认楷书为书法字体", init.fontHint.includes("书法"), init.fontHint);

  console.log("— 田字格 / 回宫格 / 空白 —");
  await setVal("#gridType", "tian");
  check("田字格每格 2 条辅助线",
    await evalJs("document.querySelectorAll('.sheet:first-child .cell svg line').length") === 204 * 2);
  await setVal("#gridType", "hui");
  const hui = await evalJs(`({
    lines: document.querySelectorAll('.sheet:first-child .cell svg line').length,
    rects: document.querySelectorAll('.sheet:first-child .cell svg rect').length,
  })`);
  check("回宫格每格 2 条十字线", hui.lines === 204 * 2, JSON.stringify(hui));
  check("回宫格每格 2 个框（外框+内框）", hui.rects === 204 * 2, JSON.stringify(hui));
  await setVal("#gridType", "blank");
  check("空白格只有外框无线",
    await evalJs("document.querySelectorAll('.sheet:first-child .cell svg line').length") === 0);
  await setVal("#gridType", "mi");

  console.log("— 竖排：从右往左 —");
  await setRadio("direction", "vertical");
  const vert = await evalJs(`(() => {
    const grid = document.querySelector('.sheet .grid-wrap');
    const cols = grid.children;
    const firstColChars = [...cols[0].querySelectorAll('.char')].map(e => e.textContent);
    const secondColChars = [...cols[1].querySelectorAll('.char')].map(e => e.textContent);
    return {
      flexDir: getComputedStyle(grid).flexDirection,
      colCount: cols.length,
      firstColGroup1: firstColChars.slice(0, 4),
      firstColGroup2: firstColChars.slice(4, 8),
      secondColGroup1: secondColChars.slice(0, 4),
      roleOrder: [...cols[0].querySelectorAll('.char')].slice(0,4).map(e => e.className),
      // 组不跨列：每列内所有字符组都应是 4 个相同字
      groupsIntact: [...cols].every(col => {
        const chs = [...col.querySelectorAll('.char')].map(e => e.textContent);
        for (let i = 0; i < chs.length; i += 4) {
          const g = chs.slice(i, i + 4);
          if (g.length && !g.every(c => c === g[0])) return false;
        }
        return true;
      }),
    };
  })()`);
  check("网格为 row-reverse（视觉最右是 DOM 第一列）", vert.flexDir === "row-reverse", vert.flexDir);
  check("共 12 列", vert.colCount === 12, `实际 ${vert.colCount}`);
  check("最右列第一组为「永」", vert.firstColGroup1.join("") === "永永永永", JSON.stringify(vert.firstColGroup1));
  check("同列第二组为「和」（组连续排且不跨列）", vert.firstColGroup2.join("") === "和和和和", JSON.stringify(vert.firstColGroup2));
  // 每列高 17 行可放 4 组（16 格），故第二列首组是全文第 5 个字「岁」
  check("右起第二列首组为「岁」（每列 4 组后换列）", vert.secondColGroup1.join("") === "岁岁岁岁", JSON.stringify(vert.secondColGroup1));
  check("所有列内分组完整（4 同字一组）", vert.groupsIntact);
  check("列内首格是范字", vert.roleOrder[0].includes("model"), JSON.stringify(vert.roleOrder));
  await screenshot("/tmp/zt-shots/02-vertical.png");

  console.log("— 分页：缩小格子容量强制多页 —");
  await setRadio("direction", "horizontal");
  await setVal("#cellMm", "24");
  const paged = await evalJs(`({
    sheets: document.querySelectorAll('.sheet').length,
    stat: document.getElementById('stat').innerText,
  })`);
  check("24mm 格产生多页", paged.sheets >= 2, JSON.stringify(paged));
  // 每页格数与尺寸
  const pageGeom = await evalJs(`(() => {
    const s = document.querySelector('.sheet');
    const r = s.getBoundingClientRect();
    return { w: r.width, h: r.height };
  })()`);
  check("页面 DOM 尺寸符合 A4 比例（96dpi 下约 794×1123）",
    Math.abs(pageGeom.w - 794) < 3 && Math.abs(pageGeom.h - 1123) < 3, JSON.stringify(pageGeom));
  await screenshot("/tmp/zt-shots/03-paged.png");

  console.log("— 繁体一对多弹窗 —");
  await setVal("#cellMm", "14");
  // 复位到简体并确认无弹窗残留，再开始繁体流程
  await resetToSimp();
  await setText("#rawText", "我去理发，还爱吃牛肉面。");
  await setRadio("script", "trad");
  await click("#generateBtn");
  await sleep(300);
  const modal = await evalJs(`({
    show: document.getElementById('tcMask').classList.contains('show'),
    items: [...document.querySelectorAll('.tc-item')].map(it => ({
      simp: it.dataset.simp,
      opts: [...it.querySelectorAll('.tc-opt .glyph')].map(g => g.textContent),
      hasUsage: [...it.querySelectorAll('.tc-opt .usage')].some(u => u.textContent.length > 3),
    })),
  })`);
  check("弹窗出现", modal.show);
  check("检测到「发、面」两个一对多字",
    modal.items.length === 2 && modal.items.some(i => i.simp === "发") && modal.items.some(i => i.simp === "面"),
    JSON.stringify(modal.items));
  const fa = modal.items.find((i) => i.simp === "发");
  check("发→發/髮 候选", fa && fa.opts.join("") === "發髮", JSON.stringify(fa));
  check("候选带用法提示", modal.items.every((i) => i.hasUsage), JSON.stringify(modal.items));
  await screenshot("/tmp/zt-shots/04-tc-modal.png");

  // 为「发」选「髮」（理发的发），「面」选「麵」
  await evalJs(`(() => {
    const pick = (simp, glyph) => {
      const item = [...document.querySelectorAll('.tc-item')].find(i => i.dataset.simp === simp);
      const opt = [...item.querySelectorAll('.tc-opt')].find(b => b.querySelector('.glyph').textContent === glyph);
      opt.click();
    };
    pick('发', '髮'); pick('面', '麵');
  })()`);
  await click("#tcConfirm");
  await sleep(200);
  const trad = await evalJs(`[...document.querySelectorAll('.sheet .char.model')].map(e => e.textContent).join('')`);
  check("繁体转换且选择生效（理髮、牛肉麵）", trad.includes("理髮") && trad.includes("牛肉麵"), trad);
  check("标点已去除（无逗号句号）", !/[，。、！？]/.test(trad), trad);
  check("我去→我去（去字繁简同形）", trad.startsWith("我去理髮"), trad);

  console.log("— ESC 取消繁体选择，回退简体 —");
  await resetToSimp();
  await setText("#rawText", "理发吃面");
  await setRadio("script", "trad");
  await click("#generateBtn");
  await sleep(200);
  check("弹窗再次出现", await evalJs("document.getElementById('tcMask').classList.contains('show')"));
  await evalJs(`document.dispatchEvent(new KeyboardEvent('keydown', {key:'Escape', bubbles:true}))`);
  await sleep(150);
  const afterEsc = await evalJs(`({
    hidden: !document.getElementById('tcMask').classList.contains('show'),
    radio: document.querySelector('input[name=script]:checked').value,
    text: [...document.querySelectorAll('.sheet .char.model')].map(e=>e.textContent).join(''),
  })`);
  check("ESC 后弹窗关闭", afterEsc.hidden);
  check("ESC 后字形单选回退简体", afterEsc.radio === "simp", afterEsc.radio);
  check("ESC 后内容按简体渲染", afterEsc.text.includes("理发"), afterEsc.text);

  console.log("— 全部采用推荐 —");
  await resetToSimp();
  await setText("#rawText", "后台发布消息");
  await setRadio("script", "trad");
  await click("#generateBtn");
  await sleep(200);
  const modal2 = await evalJs("document.getElementById('tcMask').classList.contains('show')");
  check("「后、台、发」触发弹窗", modal2);
  await click("#tcUseRecommended");
  await sleep(200);
  const trad2 = await evalJs(`[...document.querySelectorAll('.sheet .char.model')].map(e => e.textContent).join('')`);
  check("推荐项：後臺發佈消息（后→後、台→臺、发→發、布→佈）", trad2 === "後臺發佈消息", trad2);

  console.log("— 纯异体字也能选（无提示但不卡死）—");
  await resetToSimp();
  await setText("#rawText", "因为墙壁是红色");
  await setRadio("script", "trad");
  await click("#generateBtn");
  await sleep(200);
  const modal3 = await evalJs(`[...document.querySelectorAll('.tc-item')].map(i=>i.dataset.simp).join(',')`);
  check("为/墙 等异体字进入弹窗", modal3.includes("为") && modal3.includes("墙"), modal3);
  await click("#tcUseRecommended");
  await sleep(200);
  const trad3 = await evalJs(`[...document.querySelectorAll('.sheet .char.model')].map(e => e.textContent).join('')`);
  check("异体字转换完成（7 字）", trad3.length === 7, trad3);
  await screenshot("/tmp/zt-shots/05-traditional.png");

  console.log("— 空输入保护 —");
  await resetToSimp();
  await setText("#rawText", "，。、！？……（）“”‘’ ");
  await click("#generateBtn");
  const warn = await evalJs("document.getElementById('stat').innerText");
  check("纯标点给出提示", warn.includes("没有可用文字"), warn);

  console.log("— 纸张与页头开关 —");
  await setText("#rawText", "天地玄黄宇宙洪荒日月盈昃辰宿列张寒来暑往秋收冬藏");
  await click("#generateBtn");
  await sleep(200);
  await setVal("#paper", "A5");
  const a5 = await evalJs(`(() => {
    const s = document.querySelector('.sheet').getBoundingClientRect();
    return { w: Math.round(s.width), h: Math.round(s.height) };
  })()`);
  check("A5 尺寸正确（96dpi 约 559×794）", Math.abs(a5.w - 559) < 3 && Math.abs(a5.h - 794) < 3, JSON.stringify(a5));
  await evalJs(`document.getElementById('showHead').click()`);
  await sleep(150);
  check("关闭页头后无信息栏", await evalJs("document.querySelectorAll('.sheet-head').length") === 0);
  await evalJs(`document.getElementById('showHead').click()`);
  check("重新开启页头", await evalJs("document.querySelectorAll('.sheet-head').length") > 0);
  await setVal("#paper", "A4");
  await screenshot("/tmp/zt-shots/06-a5-head.png");

  console.log("— 描红灰度逐级变浅 —");
  const grays = await evalJs(`[...document.querySelectorAll('.sheet:first-child .cell')].slice(0,4)
    .map(c => { const t = c.querySelector('.char'); return t ? getComputedStyle(t).color : null; })`);
  const colors = grays.map((c) => c.match(/\d+/g).slice(0,3).join(","));
  check("范字为深色，三级描红逐级变浅",
    colors[0] === "17,17,17" && colors[1] !== colors[2] && colors[2] !== colors[3],
    JSON.stringify(colors));

  cdp.close();
  console.log(failures === 0 ? "\n✅ CDP 交互测试全部通过" : `\n❌ ${failures} 项失败`);
  process.exit(failures ? 1 : 0);
};

run().catch((e) => { console.error(e); process.exit(1); });
