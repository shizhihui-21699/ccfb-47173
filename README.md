# 字帖生成器（书法培训班专用）

纯原生 HTML / CSS / JavaScript（ES Modules），无任何运行时依赖、无构建步骤。
老师输入一段文字、选好字体与格子样式，即可生成可精确打印的练字帖。

## 直接使用

```bash
# 任选一种静态服务器（ES Modules 不能用 file:// 直接打开）
python3 -m http.server 8000
# 浏览器打开 http://127.0.0.1:8000/
```

打印时在浏览器打印对话框中：边距选「无」、缩放选「100%/默认」、关闭「页眉和页脚」。
页面已用 `@page` 精确声明纸张尺寸与零边距，所见即所印。

## 功能清单

| 需求 | 实现 |
| --- | --- |
| 米字格 | 外框实线 + 横/竖中线 + 两条对角虚线（`src/grids.js`） |
| 田字格 | 外框实线 + 横/竖中线虚线，无对角线 |
| 回宫格 | 红色外框 + 蓝色内框（占 60%）+ 内框十字虚线，外框定边界、内框定中宫 |
| 范字 + 描红 | 每组第 1 格为深色范字，其余格由深到浅 5 档灰度描红 |
| 竖排右起 | 竖排时一列写满后新列从右侧起（flex `row-reverse`），同列从上到下 |
| 自动去标点 | 按 Unicode 区间剔除中英文标点、引号括号、空白与控制符，保留汉字/字母/数字 |
| 一对多繁体 | 弹窗让老师按字义选择，带用法提示与上下文；纯异体字（为/爲、墙/墻）也可选 |
| 精确分页 | 全部尺寸用 mm；JS 按「纸张−边距」计算行列，动态注入 `@page`，支持 A3/A4/A5/B5/Letter/Legal 与横竖版 |
| 组不跨断 | 一个字的「范字+描红」整组不会被行/列/页切开 |

## 格子尺寸（可在界面调整）

- 默认边长 **14mm**、格间距 1.5mm、页边距 12mm（A4 竖版约 12 列 × 17 行）
- 边长可调 8–30mm，程序自动重算每页容量与页数；任何参数下内容都不会超出可打印区

## 目录结构

```
index.html              页面骨架与控制栏
styles.css              界面样式与打印媒体查询
src/
  grids.js              三种格子的 SVG 辅助线（100×100 viewBox，任意 DPI 清晰）
  text.js               去标点、简繁候选、一对多检测、用字选择
  layout.js             纸张尺寸表、布局计算、横/竖排分页
  render.js             DOM 渲染、描红灰度、动态 @page 规则
  app.js                状态、控件绑定、字体探测、繁体选择弹窗
  tc-data.js            【自动生成】简→繁候选，4963 字，源自 OpenCC
  tc-curated.js         【人工维护】常见一对多字的用法提示表
data/
  TSCharacters.txt      OpenCC 原始字典（Apache-2.0）
scripts/
  build-tc-data.mjs     从 OpenCC 字典生成 tc-data.js，并校验人工表
  test-logic.mjs        纯逻辑单元测试（95 项）
  cdp-test.mjs          Chrome DevTools 协议交互测试（无第三方依赖）
```

## 简繁数据说明

- `tc-data.js` 由 OpenCC（Apache-2.0）的 `TSCharacters.txt` 反转生成，覆盖 4963 个简→繁映射，
  其中 161 个简体字对应多个繁体/异体字形。
- 一对多字在选「繁体」生成时弹窗：人工精选表（`tc-curated.js`）里的字带字义用法提示
  （如 发→發「出發」/ 髮「頭髮」）；表外的纯异体字仍会弹窗，只是无提示。
- 更新字典：替换 `data/TSCharacters.txt` 后运行 `node scripts/build-tc-data.mjs`，
  脚本会同时校验人工精选表中的字形是否都在字典候选内。

## 测试

```bash
node scripts/test-logic.mjs     # 逻辑测试：去标点、简繁、分页、组不跨断、各纸张不越界

# 浏览器交互测试（需要本机 Chrome）
"/Applications/Google Chrome.app/Contents/MacOS/Google Chrome" \
  --headless --remote-debugging-port=9222 --user-data-dir=/tmp/cdp about:blank &
python3 -m http.server 8765 &
node scripts/cdp-test.mjs
```

## 字体

默认按 楷体（STKaiti/KaiTi/標楷體）→ 隶书 → 行楷 → 仿宋 → 宋体 → 黑体 的顺序探测本机已安装字体，
字体名同时覆盖 macOS、Windows、Linux 常见家族。探测用「缺失字体回退指纹对比」，
不依赖在部分浏览器下不可靠的 `document.fonts.check` 与 canvas 宽度单测。
若机器无任何书法字体，会提示并回退到衬线字体。
