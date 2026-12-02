// 文字处理：去标点（书法作品不落标点）、简繁转换、一对多候选检测。
import { TC_MAP } from "./tc-data.js";
import { TC_CURATED } from "./tc-curated.js";

// 标点/符号的 Unicode 区间与枚举。
// 保留：汉字、字母、数字；去掉：标点、空白、控制符、装饰符号。
const PUNCT_RANGES = [
  [0x0020, 0x002f], [0x003a, 0x0040], [0x005b, 0x0060], [0x007b, 0x007f], // ASCII 标点
  [0x0080, 0x00bf], // Latin-1 控制与标点（含 ©®¶§· 等）
  [0x00d7, 0x00d7], // × 乘号
  [0x00f7, 0x00f7], // ÷ 除号
  [0x2000, 0x206f], // 常用标点（—…“”等）
  [0x2070, 0x209f], // 上标下标（½ ¹ ² 等）
  [0x20a0, 0x20cf], // 货币符号（￥€￡ 等）
  [0x3000, 0x303f], // CJK 符号与标点（。，、；：？！「」『』《》〈〉…—～·）
  [0xfe30, 0xfe4f], // CJK 兼容形式标点（︰﹑﹒等）
  [0xff00, 0xff0f], [0xff1a, 0xff20], [0xff3b, 0xff40],
  [0xff5b, 0xff65], // 全角标点
  [0xffe0, 0xffee], // 全角符号（￠￡￥等）
];
const PUNCT_EXTRA = new Set([
  "•", "‧", "°", "″", "′", "№", "™", "©", "®", "§", "¶", "◦", "※",
  "·", "・", "●", "○", "◎", "◇", "◆", "□", "■", "★", "☆", "✦", "✧",
  "→", "←", "↑", "↓", "↔", "⇒", "∈", "∉", "√", "∞", "≈", "≠", "≤", "≥",
]);

// emoji 与各类符号的 Unicode 区间（装饰符号、表情、旗帜、补充箭头等）
const SYMBOL_RANGES = [
  [0x2190, 0x2bff], // 箭头、数学运算符、杂项符号、装饰符（含 ★◆✦ 等）
  [0x1f000, 0x1ffff], // 麻将/扑克/表情/补充符号/象形文字/交通符号/旗帜
  [0xfe00, 0xfe0f],   // 变体选择符（emoji 修饰）
  [0x20d0, 0x20ff],   // 组合附加符号（键盘帽等 emoji 修饰）
  [0x1f1e6, 0x1f1ff], // 区域指示符（国旗字母）
];

function isPunct(ch) {
  const cp = ch.codePointAt(0);
  if (PUNCT_EXTRA.has(ch)) return true;
  for (const [lo, hi] of SYMBOL_RANGES) {
    if (cp >= lo && cp <= hi) return true;
  }
  for (const [lo, hi] of PUNCT_RANGES) {
    if (cp >= lo && cp <= hi) return true;
  }
  // 各种引号/括号的增补面
  if (cp >= 0x2018 && cp <= 0x201f) return true; // ‘’“”
  if (cp >= 0x2032 && cp <= 0x2034) return true; // ′″‴
  if (cp >= 0x2044 && cp <= 0x2046) return true; // ⁄⁕⁖
  if (cp >= 0x207d && cp <= 0x207e) return true; // ⁽⁾
  if (cp >= 0x208d && cp <= 0x208e) return true; // ₍₎
  if (cp >= 0x2329 && cp <= 0x232a) return true; // 〈〉
  if (cp >= 0x27e8 && cp <= 0x27ef) return true; // ⟨⟩⟪⟫
  if (cp >= 0x2983 && cp <= 0x2998) return true; // 各类括号
  if (cp >= 0xfd3e && cp <= 0xfd3f) return true; // 古兰经标点
  return false;
}

/**
 * 清洗输入文本：
 * 1) 去掉所有标点与符号（书法作品不加标点）；
 * 2) 去掉空白与控制字符；
 * 3) 保留汉字（含繁体）、字母、数字；
 * 返回 { chars: string[], removedCount }
 */
export function cleanText(raw) {
  const chars = [];
  let removedCount = 0;
  for (const ch of raw) {
    const cp = ch.codePointAt(0);
    if (cp <= 0x1f || cp === 0x7f) { removedCount++; continue; }
    if (/\s/.test(ch)) { removedCount++; continue; }
    if (isPunct(ch)) { removedCount++; continue; }
    chars.push(ch);
  }
  return { chars, removedCount };
}

/**
 * 取一个简体字的繁体候选。
 * 返回 { candidates: [{glyph, usage}], ambiguous: boolean }
 * - 无映射（本字繁简同形，或字典未收）：候选就是原字，ambiguous=false
 * - 单一映射：直接返回，ambiguous=false
 * - 多个映射：ambiguous=true；优先用人工精选表（带用法提示），否则用字典原始候选
 */
export function getTcCandidates(ch) {
  const dict = TC_MAP[ch];
  if (!dict || dict.length === 0) {
    return { ambiguous: false, candidates: [{ glyph: ch, usage: "" }] };
  }
  const curated = TC_CURATED[ch];
  if (curated && curated.length > 1) {
    return { ambiguous: true, candidates: curated.map(([glyph, usage]) => ({ glyph, usage })) };
  }
  if (dict.length === 1) {
    return { ambiguous: false, candidates: [{ glyph: dict[0], usage: "" }] };
  }
  // 字典里一对多、精选表未覆盖（基本是纯异体字）：仍然让老师选，但无用法提示
  return { ambiguous: true, candidates: dict.map((glyph) => ({ glyph, usage: "" })) };
}

/**
 * 扫描待转换文本，找出所有需要人工选择的一对多字（按首次出现去重）。
 * 返回 [{ simp, contexts: string[] }]，contexts 为该字在原文中出现处的上下文片段。
 */
export function findAmbiguous(chars) {
  const order = [];
  const map = new Map();
  chars.forEach((ch, i) => {
    const { ambiguous } = getTcCandidates(ch);
    if (!ambiguous) return;
    if (!map.has(ch)) {
      const entry = { simp: ch, contexts: [] };
      map.set(ch, entry);
      order.push(entry);
    }
    const lo = Math.max(0, i - 3);
    const hi = Math.min(chars.length, i + 4);
    map.get(ch).contexts.push(chars.slice(lo, hi).join(""));
  });
  return order;
}

/**
 * 根据老师的选择（Map<简体字, 选中的繁体字形>）生成最终用字序列。
 * 未做选择的一对多字取候选第一个。
 */
export function applyTraditional(chars, choices) {
  return chars.map((ch) => {
    const { candidates } = getTcCandidates(ch);
    if (candidates.length === 1) return candidates[0].glyph;
    const picked = choices.get(ch);
    return picked && candidates.some((c) => c.glyph === picked)
      ? picked
      : candidates[0].glyph;
  });
}
