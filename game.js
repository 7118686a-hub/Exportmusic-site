// משחק "זהה את ה-BPM": 50 רצועות קבועות. הצליל עצמו נוצר בדפדפן מתוך ה-seed.
function rng(a) { return () => { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }
const STYLES = {
  hiphop: { name: 'היפ־הופ', range: [84, 98], n: 8 },
  reggaeton: { name: 'רגאטון / אפרו', range: [92, 106], n: 7 },
  disco: { name: 'נו־דיסקו', range: [108, 118], n: 5 },
  house: { name: 'האוס', range: [118, 126], n: 10 },
  techno: { name: 'טכנו', range: [127, 138], n: 9 },
  trap: { name: 'טראפ', range: [138, 150], n: 6 },
  dnb: { name: 'דראם אנד בייס', range: [166, 176], n: 5 }
};
const R = rng(20261203), TRACKS = [];
for (const [style, s] of Object.entries(STYLES)) {
  const used = new Set();
  for (let i = 0; i < s.n; i++) {
    let bpm; do { bpm = s.range[0] + Math.floor(R() * (s.range[1] - s.range[0] + 1)); } while (used.has(bpm) && used.size < s.range[1] - s.range[0]);
    used.add(bpm); TRACKS.push({ style, bpm, seed: Math.floor(R() * 1e9) });
  }
}
for (let i = TRACKS.length - 1; i > 0; i--) { const j = Math.floor(R() * (i + 1)); [TRACKS[i], TRACKS[j]] = [TRACKS[j], TRACKS[i]]; }
TRACKS.forEach((t, i) => t.id = i + 1);
// 4 תשובות: אחת קרובה מאוד (±2-3), אחת בינונית (±4-7), אחת רחוקה (±8-14). קבועות לכל תלמיד ורצועה
function options(tr, salt) {
  const r = rng(tr.seed ^ (salt * 2654435761)), sg = () => r() < .5 ? -1 : 1, set = new Set([tr.bpm]);
  for (const [a, b] of [[2, 3], [4, 7], [8, 14]]) { let v, k = 0; do { v = tr.bpm + sg() * (a + Math.floor(r() * (b - a + 1))); k++; } while ((set.has(v) || v < 60 || v > 190) && k < 50); set.add(v); }
  const o = [...set]; for (let i = o.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [o[i], o[j]] = [o[j], o[i]]; } return o;
}

/* ===== משחק סולמות (מיקס הרמוני לפי גלגל קמלוט): 100 סבבים ===== */
const NOTE = ['דו', 'דו#', 'רה', 'מי♭', 'מי', 'פה', 'פה#', 'סול', 'לה♭', 'לה', 'סי♭', 'סי'];
const camPc = (n, l) => { const a = ((9 + 7 * (n - 8)) % 12 + 12) % 12; return l === 'A' ? a : (a + 3) % 12; };
const keyOf = (n, l) => ({ n, l, pc: camPc(n, l), minor: l === 'A', name: `${n}${l}`, he: `${NOTE[camPc(n, l)]} ${l === 'A' ? 'מינור' : 'מז׳ור'}` });
const cdist = (a, b) => { const d = Math.abs(a - b) % 12; return Math.min(d, 12 - d); };
const R2 = rng(7770777), ROUNDS = [];
for (let i = 1; i <= 100; i++) {
  const n = 1 + Math.floor(R2() * 12), l = R2() < .65 ? 'A' : 'B', o = l === 'A' ? 'B' : 'A';
  const goods = [[n % 12 + 1, l, 'אחד קדימה בגלגל'], [(n + 10) % 12 + 1, l, 'אחד אחורה בגלגל'], [n, o, 'אותו מספר, מינור↔מז׳ור']];
  const g = goods[Math.floor(R2() * 3)], bads = [];
  while (bads.length < 2) { const m = 1 + Math.floor(R2() * 12), ml = R2() < .5 ? 'A' : 'B'; if (cdist(m, n) >= 4 && !bads.some(x => x[0] === m && x[1] === ml)) bads.push([m, ml]); }
  const cands = [{ k: g, ok: true }, { k: bads[0] }, { k: bads[1] }];
  for (let j = 2; j > 0; j--) { const q = Math.floor(R2() * (j + 1)); [cands[j], cands[q]] = [cands[q], cands[j]]; }
  ROUNDS.push({ id: i, bpm: 118 + Math.floor(R2() * 10), a: Object.assign(keyOf(n, l), { seed: Math.floor(R2() * 1e9) }), cands: cands.map(c => Object.assign(keyOf(c.k[0], c.k[1]), { seed: Math.floor(R2() * 1e9) })), good: cands.findIndex(c => c.ok), why: g[2] });
}

/* ===== הרכב את הביט: משימות ===== */
const ALL16 = [...Array(16).keys()];
const BEATS = [
  { id: 'b1', name: 'האוס בסיסי', bpm: 124, desc: 'הביט הכי חשוב לדי־ג׳יי: ארבע על הרצפה.', rules: [
    { r: 'k', t: 'only', s: [0, 4, 8, 12], txt: 'קיק על כל פעימה (1, 5, 9, 13) ולא בשום מקום אחר' },
    { r: 'c', t: 'has', s: [4, 12], txt: 'קלאפ על פעימה 2 ו־4 (צעדים 5 ו־13)' },
    { r: 'o', t: 'has', s: [2, 6, 10, 14], txt: 'הייהט פתוח באמצע בין הקיקים (3, 7, 11, 15)' }] },
  { id: 'b2', name: 'הייהטים רצים', bpm: 124, desc: 'האוס עם אנרגיה: הייהט סגור שרץ כל הזמן.', rules: [
    { r: 'k', t: 'only', s: [0, 4, 8, 12], txt: 'ארבע על הרצפה' },
    { r: 'c', t: 'has', s: [4, 12], txt: 'קלאפ על 5 ו־13' },
    { r: 'h', t: 'min', n: 12, txt: 'לפחות 12 הייהטים סגורים' }] },
  { id: 'b3', name: 'טכנו', bpm: 132, desc: 'קשוח וישר. הקיק הוא המלך.', rules: [
    { r: 'k', t: 'only', s: [0, 4, 8, 12], txt: 'ארבע על הרצפה' },
    { r: 'o', t: 'has', s: [2, 6, 10, 14], txt: 'הייהט פתוח באמצע בין הקיקים' },
    { r: 'h', t: 'min', n: 8, txt: 'לפחות 8 הייהטים סגורים' },
    { r: 'b', t: 'min', n: 6, txt: 'באס רץ: לפחות 6 תווי באס' },
    { r: 'b', t: 'not', s: [0, 4, 8, 12], txt: 'הבאס לא נופל על הקיק' }] },
  { id: 'b4', name: 'היפ־הופ בום־באפ', bpm: 90, desc: 'הגרוב של שנות ה־90.', rules: [
    { r: 's', t: 'only', s: [4, 12], txt: 'סנר רק על 5 ו־13' },
    { r: 'k', t: 'has', s: [0], txt: 'קיק על הצעד הראשון' },
    { r: 'k', t: 'not', s: [4, 12], txt: 'בלי קיק מתחת לסנר' },
    { r: 'k', t: 'min', n: 3, txt: 'לפחות 3 קיקים' },
    { r: 'h', t: 'has', s: [0, 2, 4, 6, 8, 10, 12, 14], txt: 'הייהט על כל צעד אי־זוגי (1, 3, 5...)' }] },
  { id: 'b5', name: 'טראפ', bpm: 140, desc: 'חצי מהירות: הקלאפ רק פעם אחת בתיבה.', rules: [
    { r: 'c', t: 'only', s: [8], txt: 'קלאפ רק על צעד 9' },
    { r: 'k', t: 'has', s: [0], txt: 'קיק על הצעד הראשון' },
    { r: 'k', t: 'not', s: [8], txt: 'בלי קיק מתחת לקלאפ' },
    { r: 'h', t: 'min', n: 12, txt: 'לפחות 12 הייהטים' },
    { r: 'b', t: 'has', s: [0], txt: '808 (באס) על הצעד הראשון' }] },
  { id: 'b6', name: 'רגאטון (דמבו)', bpm: 96, desc: 'הקצב שכל הרחבה מזהה.', rules: [
    { r: 'k', t: 'only', s: [0, 4, 8, 12], txt: 'קיק על כל פעימה' },
    { r: 's', t: 'only', s: [3, 6, 11, 14], txt: 'סנר על 4, 7, 12, 15' }] },
  { id: 'b7', name: 'דראם אנד בייס', bpm: 172, desc: 'מהיר, שבור ומלא אנרגיה.', rules: [
    { r: 'k', t: 'has', s: [0, 10], txt: 'קיק על 1 ו־11' },
    { r: 's', t: 'has', s: [4, 12], txt: 'סנר על 5 ו־13' },
    { r: 'k', t: 'not', s: [4, 12], txt: 'בלי קיק מתחת לסנר' },
    { r: 'h', t: 'min', n: 6, txt: 'לפחות 6 הייהטים' }] },
  { id: 'b8', name: 'באס של האוס', bpm: 124, desc: 'הבאס קופץ בין הקיקים, זה מה שעושה את הגרוב.', rules: [
    { r: 'k', t: 'only', s: [0, 4, 8, 12], txt: 'ארבע על הרצפה' },
    { r: 'b', t: 'only', s: [2, 6, 10, 14], txt: 'באס רק באמצע בין הקיקים' },
    { r: 'c', t: 'has', s: [4, 12], txt: 'קלאפ על 5 ו־13' }] },
  { id: 'b9', name: 'נו־דיסקו', bpm: 115, desc: 'גרוב שמח עם באס אוקטבות.', rules: [
    { r: 'k', t: 'only', s: [0, 4, 8, 12], txt: 'ארבע על הרצפה' },
    { r: 's', t: 'has', s: [4, 12], txt: 'סנר על 5 ו־13' },
    { r: 'o', t: 'has', s: [2, 6, 10, 14], txt: 'הייהט פתוח באמצע' },
    { r: 'b', t: 'min', n: 8, txt: 'לפחות 8 תווי באס' }] },
  { id: 'b10', name: 'אפרו האוס', bpm: 122, desc: 'קיק ישר ופרקשן שמתגלגל מסביב.', rules: [
    { r: 'k', t: 'only', s: [0, 4, 8, 12], txt: 'ארבע על הרצפה' },
    { r: 's', t: 'min', n: 3, txt: 'לפחות 3 מכות סנר (פרקשן)' },
    { r: 's', t: 'not', s: [0, 4, 8, 12], txt: 'הפרקשן לא על הקיק' },
    { r: 'h', t: 'min', n: 6, txt: 'לפחות 6 הייהטים' }] },
  { id: 'b11', name: 'ברייקביט', bpm: 130, desc: 'קיק שבור במקום ארבע על הרצפה.', rules: [
    { r: 'k', t: 'has', s: [0, 10], txt: 'קיק על 1 ו־11' },
    { r: 'k', t: 'not', s: [4, 8, 12], txt: 'בלי קיק על 5, 9, 13' },
    { r: 's', t: 'has', s: [4, 12], txt: 'סנר על 5 ו־13' },
    { r: 'h', t: 'min', n: 8, txt: 'לפחות 8 הייהטים' }] },
  { id: 'b12', name: 'הביט שלך', bpm: 124, desc: 'חופשי! תבנה ביט מלא משלך.', rules: [
    { r: 'k', t: 'min', n: 4, txt: 'לפחות 4 קיקים' },
    { r: 'sc', t: 'min', n: 2, txt: 'לפחות 2 סנר או קלאפ' },
    { r: 'ho', t: 'min', n: 8, txt: 'לפחות 8 הייהטים (סגור או פתוח)' },
    { r: 'b', t: 'min', n: 4, txt: 'לפחות 4 תווי באס' }] }
];
BEATS.forEach(b => b.pts = 2);
function rowSteps(pat, r) { const out = new Set(); for (const ch of r) (pat[ch] || []).forEach((v, i) => { if (v && i < 16) out.add(i); }); return out; }
function ruleOk(pat, x) {
  const S = rowSteps(pat, x.r);
  if (x.t === 'has') return x.s.every(i => S.has(i));
  if (x.t === 'not') return x.s.every(i => !S.has(i));
  if (x.t === 'only') return x.s.every(i => S.has(i)) && S.size === x.s.length;
  if (x.t === 'min') return S.size >= x.n;
  if (x.t === 'max') return S.size <= x.n;
  return false;
}
module.exports = { TRACKS, STYLES, options, ROUNDS, BEATS, ruleOk, ALL16 };
