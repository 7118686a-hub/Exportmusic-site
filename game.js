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
module.exports = { TRACKS, STYLES, options };
