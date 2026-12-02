// 从 OpenCC TSCharacters.txt（繁→简）反转出 简→繁 候选表。
// 运行：node scripts/build-tc-data.mjs
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const raw = readFileSync(join(root, "data/TSCharacters.txt"), "utf8");

const s2t = new Map(); // 简体字 → Set(繁体字)
let lineCount = 0;

for (const line of raw.split(/\r?\n/)) {
  if (!line || line.startsWith("#")) continue;
  const [t, vals] = line.split("\t");
  if (!t || !vals || [...t].length !== 1) continue; // 只收单字
  for (const s of vals.split(" ")) {
    if ([...s].length !== 1) continue; // 只收单字对应
    if (!s2t.has(s)) s2t.set(s, new Set());
    s2t.get(s).add(t);
    lineCount++;
  }
}

const obj = {};
for (const [s, set] of s2t) obj[s] = [...set];
const multi = Object.entries(obj).filter(([, v]) => v.length > 1);

const out =
  `// 自动生成（scripts/build-tc-data.mjs），请勿手改。\n` +
  `// 数据源：OpenCC TSCharacters.txt，License Apache-2.0，https://github.com/BYVoid/OpenCC\n` +
  `// 简体单字 → 繁体候选（可能多个，顺序沿用字典顺序）。\n` +
  `export const TC_MAP = ${JSON.stringify(obj)};\n`;
writeFileSync(join(root, "src/tc-data.js"), out);

console.log(`简→繁条目: ${Object.keys(obj).length}`);
console.log(`一对多字数: ${multi.length}`);
console.log(`样例: 发→${obj["发"]?.join("/")}  台→${obj["台"]?.join("/")}  里→${obj["里"]?.join("/")}`);

// 与人工精选表交叉校验。
// 说明：TSCharacters 只收录“繁简不同”的字，精选表里「保留原字」的候选（如 皇后 的“后”）
// 天然不在字典中，属正常；只标出既不等于原字、也不在候选里的真正问题。
const { TC_CURATED } = await import(join(root, "src/tc-curated.js"));
let problems = 0;
for (const [s, cands] of Object.entries(TC_CURATED)) {
  const data = obj[s] ?? [];
  for (const [t] of cands) {
    if (t !== s && !data.includes(t)) {
      console.log(`[疑] 精选表「${s}→${t}」不在 OpenCC 候选 ${data.join("/") || "（无）"} 中`);
      problems++;
    }
  }
}
console.log(problems ? `校验问题: ${problems}` : "精选表校验全部通过");
