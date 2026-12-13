// Export Music — שרת האתר והאזור האישי
// ללא ספריות חיצוניות. הנתונים נשמרים בתיקייה DATA_DIR (דיסק של Render).
'use strict';
const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const PORT = process.env.PORT || 3000;
const ROOT = __dirname;
const DATA = process.env.DATA_DIR || path.join(ROOT, 'data');
const FILES = path.join(DATA, 'files');
const DB_FILE = path.join(DATA, 'db.json');
const ADMIN_CODE = process.env.ADMIN_CODE || '';
fs.mkdirSync(FILES, { recursive: true });

/* ---------- syllabus ---------- */
const SYL = require('./syllabus.js');
const PUSH = require('./push.js');
const GCAL = require('./gcal.js');
const GAME = require('./game.js');
const AGR = require('./agreement.js');

/* ---------- db ---------- */
let db = { students: [], groups: ['קבוצת ראשון בוקר', 'קבוצת שלישי ערב'], notes: [], mixes: [], invoices: [], remixes: [], drops: [], lessonFiles: [], homework: [], chat: [], teachers: null, products: null, orders: [], bookings: [], pushSubs: [], vapid: null, messages: [], sessions: {}, seq: 1 };
try { db = Object.assign(db, JSON.parse(fs.readFileSync(DB_FILE, 'utf8'))); } catch (e) { }
db.lessonFiles = db.lessonFiles || [];
db.homework = db.homework || [];
db.chat = db.chat || [];
db.dm = db.dm || [];
db.gigReqs = db.gigReqs || []; // בקשות להזמנת די־ג׳יי מהאתר
const GIGRL = {}; // צ׳אט אישי הנהלה↔תלמיד: { id, sid, from: 'admin'|'st'|'sys', kind: 'msg'|'note', t, at, readSt, readAdm }
const lastChat = {};
function chatView(group, meId, after) {
  const msgs = db.chat.filter(c => c.group === group && (!after || +c.id > after)).slice(-200);
  return msgs.map(c => ({ id: c.id, sid: c.sid, name: c.sid ? ((findSt(c.sid) || {}).name || 'תלמיד') : 'Export Music', me: !!meId && c.sid === meId, staff: !c.sid, text: c.text, at: c.at }));
}
const HW_EXT = ['.mp4', '.mov', '.m4v', '.webm', '.mp3', '.m4a', '.wav'];
const sylKey = t => (t === 'private' ? 'private' : 'group');
const LF_EXT = ['.pdf', '.mp3', '.wav', '.m4a', '.aac', '.mp4', '.mov', '.m4v', '.jpg', '.jpeg', '.png', '.zip'];
let saveT = null;
function save() {
  clearTimeout(saveT);
  saveT = setTimeout(() => {
    const tmp = DB_FILE + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify(db));
    fs.renameSync(tmp, DB_FILE);
  }, 50);
}
const id = () => String(db.seq++);
const now = () => new Date().toISOString();


/* ---------- מורים, קביעת שיעורים והתראות ---------- */
const LESSON_MIN = 120, STEP_MIN = 30, LEAD_H = 12, AHEAD_D = 21;
if (!db.teachers) db.teachers = ['יהושוע', 'צדקה', 'דניאל', 'מתן'].map((n, i) => ({ id: 't' + (i + 1), name: n, active: true, hours: { 0: [['09:00', '21:00']], 1: [['09:00', '21:00']], 2: [['09:00', '21:00']], 3: [['09:00', '21:00']], 4: [['09:00', '21:00']] } }));
db.bookings = db.bookings || [];
db.pushSubs = db.pushSubs || [];
if (!db.vapid) { db.vapid = PUSH.makeVapid(); }
const PUSH_SUBJECT = 'mailto:exportmusic4@gmail.com';
async function notify(match, data) {
  data = Object.assign({}, data, { title: String(data.title || '').replace(/[\u2066\u2069]/g, ''), body: String(data.body || '').replace(/[\u2066\u2069]/g, '') });
  const subs = db.pushSubs.filter(match);
  let dead = [];
  await Promise.all(subs.map(async s => { const st = await PUSH.sendPush(s.sub, data, db.vapid, PUSH_SUBJECT); if (st === 404 || st === 410) dead.push(s.sub.endpoint); }));
  if (dead.length) { db.pushSubs = db.pushSubs.filter(s => !dead.includes(s.sub.endpoint)); save(); }
}
const toStudent = (sid, data) => notify(s => s.role === 'st' && s.sid === sid, data);
const toAdmins = data => notify(s => s.role === 'admin', data);
const toTeacher = (tid, data) => tid && notify(s => s.role === 'teacher' && s.sid === tid, data);
const HEB_DAYS = ['ראשון', 'שני', 'שלישי', 'רביעי', 'חמישי', 'שישי', 'שבת'];
function whenText(startMs, endMs) {
  const a = GCAL.local(startMs), b = GCAL.local(endMs);
  const [y, m, d] = a.date.split('-');
  return `יום ${HEB_DAYS[a.wd]} ${d}.${m} · \u2066${a.time}–${b.time}\u2069`;
}
const tName = tid => (db.teachers.find(t => t.id === tid) || {}).name || '';
// זמינות: שעון ישראל, שעות עבודה, יומן גוגל ושיעורים שכבר שובצו
async function busyMap(fromMs, toMs, skipIds) {
  const map = {}; db.teachers.forEach(t => map[t.id] = db.bookings.filter(b => b.tid === t.id && b.status === 'approved').map(b => [Date.parse(b.start), Date.parse(b.end)]));
  let gcalOk = true;
  try {
    (await GCAL.events(fromMs, toMs)).forEach(e => {
      if (skipIds && skipIds.includes(e.id)) return;
      const all = /סגור|חופשה לכולם|כל המורים/.test(e.title);
      db.teachers.forEach(t => { if (all || e.title.includes(t.name)) map[t.id].push([e.start, e.end]); });
    });
  } catch (e) { gcalOk = false; console.error(e.message); }
  return { map, gcalOk };
}
function inHours(t, st, en) {
  const L = GCAL.local(st);
  return ((t.hours && t.hours[L.wd]) || []).some(([a, b]) => st >= GCAL.zoned(L.date, a) && en <= GCAL.zoned(L.date, b));
}
const freeTeachers = (map, st, en) => db.teachers.filter(t => t.active && inHours(t, st, en) && !(map[t.id] || []).some(([x, y]) => st < y && en > x));
const pendingAt = (st, en, exceptId) => db.bookings.filter(b => b.id !== exceptId && ((b.status === 'pending' && Date.parse(b.start) < en && Date.parse(b.end) > st) || (b.status === 'approved' && b.change && Date.parse(b.change.start) < en && Date.parse(b.change.end) > st))).length;
// מועד השיעור הבא של קבוצה לפי לוח קבוע: [{wd, start, end}]
db.groupSched = db.groupSched || {};
db.events = db.events || [];
const evAt = e => Date.parse(e.end || e.start);
function eventView(e, st) {
  const mine = st ? (e.requests || []).find(r => r.sid === st.id) : null;
  return { id: e.id, kind: e.kind, title: e.title, start: e.start, end: e.end, place: e.place, desc: e.desc, need: e.need || 0, taken: (e.requests || []).filter(r => r.status === 'approved').length, mine: mine ? mine.status : '' };
}
function nextGroupLesson(group) {
  const S = db.groupSched[group] || []; if (!S.length) return null;
  const now = Date.now(); let best = null;
  for (let k = 0; k <= 14; k++) {
    const L = GCAL.local(now + k * 864e5);
    S.filter(x => x.wd === L.wd).forEach(x => { const a = GCAL.zoned(L.date, x.start), b = GCAL.zoned(L.date, x.end); if (b > now && (!best || a < best[0])) best = [a, b]; });
    if (best) break;
  }
  return best ? { start: new Date(best[0]).toISOString(), end: new Date(best[1]).toISOString() } : null;
}
async function slotsAll() {
  const now = Date.now(), from = now + LEAD_H * 3600e3, to = now + AHEAD_D * 864e5;
  const { map, gcalOk } = await busyMap(now, to + 864e5);
  const days = [];
  for (let k = 0; k <= AHEAD_D; k++) {
    const L = GCAL.local(now + k * 864e5);
    const starts = new Set();
    db.teachers.filter(t => t.active).forEach(t => ((t.hours && t.hours[L.wd]) || []).forEach(([a, b]) => {
      const rs = GCAL.zoned(L.date, a), re = GCAL.zoned(L.date, b);
      for (let st = rs; st + LESSON_MIN * 60e3 <= re; st += STEP_MIN * 60e3) if (st >= from) starts.add(st);
    }));
    const slots = [...starts].sort((a, b) => a - b).filter(st => { const en = st + LESSON_MIN * 60e3; return freeTeachers(map, st, en).length - pendingAt(st, en) > 0; }).map(st => new Date(st).toISOString());
    days.push({ date: L.date, wd: L.wd, slots });
  }
  return { days, gcalOk };
}
// שבוע = ראשון עד שבת (שעון ישראל)
function weekKey(ms) { const L = GCAL.local(ms); const [y, m, d] = L.date.split('-').map(Number); return new Date(Date.UTC(y, m - 1, d - L.wd)).toISOString().slice(0, 10); }
async function studentSlots(st, exceptId) {
  const r = await slotsAll();
  const taken = new Set(db.bookings.filter(b => b.sid === st.id && b.id !== exceptId && (b.status === 'approved' || b.status === 'pending')).map(b => weekKey(Date.parse(b.start))));
  r.days.forEach(d => { if (d.slots.length && taken.has(weekKey(Date.parse(d.slots[0])))) { d.slots = []; d.weekFull = true; } });
  return r;
}
// האם התלמיד יכול לבקש שיעור חדש: רק אחרי שהשיעור האחרון שלו הסתיים
function bookBlock(st) {
  const open = db.bookings.filter(b => b.sid === st.id && (b.status === 'pending' || (b.status === 'approved' && Date.parse(b.end) > Date.now())));
  if (!open.length) return '';
  return open.some(b => b.status === 'pending') ? 'pending' : 'upcoming';
}
function bookingView(b, forStudent) {
  const ch = b.change ? { start: b.change.start, end: b.change.end, when: whenText(Date.parse(b.change.start), Date.parse(b.change.end)) } : null;
  const replies = (b.replies || []).map(r => ({ by: r.by, text: r.text, at: r.at }));
  if (forStudent) return { id: b.id, start: b.start, end: b.end, when: whenText(Date.parse(b.start), Date.parse(b.end)), status: b.status, reason: b.reason || '', at: b.at, change: ch, replies };
  return { id: b.id, sid: b.sid, tid: b.tid || '', teacher: tName(b.tid), start: b.start, end: b.end, when: whenText(Date.parse(b.start), Date.parse(b.end)), status: b.status, note: b.note || '', reason: b.reason || '', at: b.at, change: ch, replies };
}
let gcalStatus = { ok: false, error: 'בודק…' };
async function refreshGcal() { gcalStatus = GCAL.enabled() ? await GCAL.check() : { ok: false, error: 'לא הוגדר חיבור ליומן גוגל' }; }
refreshGcal();
// תזכורות לפני שיעור
setInterval(async () => {
  const now = Date.now(); let ch = false;
  for (const b of db.bookings) {
    if (b.status !== 'approved') continue;
    const st = Date.parse(b.start), left = st - now;
    if (left <= 0) continue;
    if (!b.rem24 && left <= 24 * 3600e3 && left > 3 * 3600e3) { b.rem24 = true; ch = true; toStudent(b.sid, { title: 'תזכורת: שיעור מחר 🎧', body: `${whenText(st, Date.parse(b.end))} · בן יהודה 34, מגדל העיר`, url: '/area#bk' }); }
    if (!b.rem2 && left <= 2 * 3600e3) { b.rem2 = true; b.rem24 = true; ch = true; toStudent(b.sid, { title: 'השיעור שלך מתחיל בעוד שעתיים 🔥', body: `בשעה ${GCAL.local(st).time} · בן יהודה 34, מגדל העיר`, url: '/area#bk' }); }
  }
  if (ch) save();
}, 5 * 60e3);


/* ---------- יומן מלא, נוכחות ותשלומים ---------- */
db.att = db.att || {};          // key -> { kind, group, start, end, title, marks: { sid: 'y'|'n' }, lesson: { sid: n }, at }
db.lessonNotif = db.lessonNotif || {}; // key -> { h1, st }
db.payments = db.payments || []; // { id, sid, amount, due, note, paid, paidAt, at, rem: {} }
const SCHED0 = '2026-12-06T00:00:00.000Z';
for (const list of Object.values(db.groupSched)) list.forEach(x => { if (!x.since) x.since = SCHED0; });
function lessonLabel(st, n) { const syl = SYL[st.track] || []; if (!syl.length) return ''; const i = Math.min(Math.max(n, 1), syl.length) - 1; return `שיעור ${i + 1} · ${syl[i].t}`; }
function lessonsBetween(from, to) {
  const out = [], seen = new Set();
  db.bookings.filter(b => b.status === 'approved' && Date.parse(b.end) > from && Date.parse(b.start) < to).forEach(b => {
    const key = 'b:' + b.id, st = findSt(b.sid), A = db.att[key] || {};
    out.push({ key, kind: 'private', start: b.start, end: b.end, title: st ? st.name : 'תלמיד שנמחק', tid: b.tid || '', teacher: tName(b.tid), note: b.note || '', byAdmin: !!b.byAdmin,
      sub: st ? lessonLabel(st, (A.lesson && A.lesson[st.id]) || (st.done || 0) + 1) : '', students: st ? [{ sid: st.id, name: st.name, phone: st.phone, att: (A.marks || {})[st.id] || '' }] : [] });
  });
  for (const [g, list] of Object.entries(db.groupSched)) for (const x of list) {
    const since = Date.parse(x.since || SCHED0);
    for (let t = Math.max(from, since - 864e5); t < to + 864e5; t += 864e5) {
      const L = GCAL.local(t); if (L.wd !== x.wd) continue;
      const a = GCAL.zoned(L.date, x.start), e = GCAL.zoned(L.date, x.end), key = `g:${g}:${L.date}:${x.start}`;
      if (e <= from || a >= to || e < since || seen.has(key)) continue; seen.add(key);
      out.push(groupLesson(key, g, a, e, x.tid));
    }
  }
  Object.entries(db.att).forEach(([key, A]) => { if (A.kind !== 'group' || seen.has(key)) return; const a = Date.parse(A.start), e = Date.parse(A.end); if (e > from && a < to) { seen.add(key); out.push(groupLesson(key, A.group, a, e, A.tid)); } });
  return out.sort((a, b) => a.start.localeCompare(b.start));
}
function groupLesson(key, g, a, e, tid) {
  const A = db.att[key] || {}, marks = A.marks || {};
  const sts = db.students.filter(s => (s.group === g && s.active !== false && Date.parse(s.created || 0) < e) || marks[s.id]);
  const lessonN = A.lessonN || (sts.length ? Math.min(...sts.map(s => s.done || 0)) + 1 : 1);
  return { key, kind: 'group', group: g, start: new Date(a).toISOString(), end: new Date(e).toISOString(), title: g, tid: tid || '', teacher: tName(tid), sub: sts[0] ? lessonLabel(sts[0], lessonN) : '', lessonN,
    students: sts.map(s => ({ sid: s.id, name: s.name, phone: s.phone, att: marks[s.id] || '' })) };
}
function markAtt(L, sid, v) {
  const A = db.att[L.key] = db.att[L.key] || { kind: L.kind, group: L.group, start: L.start, end: L.end, tid: L.tid, marks: {}, lesson: {} };
  A.marks = A.marks || {}; A.lesson = A.lesson || {};
  const st = findSt(sid); if (!st) return;
  if (!v) { delete A.marks[sid]; A.at = now(); return; }
  A.marks[sid] = v; A.at = now();
  if (v === 'y') {
    if (!A.lesson[sid]) A.lesson[sid] = L.kind === 'group' ? (A.lessonN || L.lessonN) : (st.done || 0) + 1;
    if (L.kind === 'group' && !A.lessonN) A.lessonN = L.lessonN;
    const tot = (SYL[st.track] || []).length; if ((st.done || 0) < A.lesson[sid]) st.done = Math.min(tot, A.lesson[sid]);
  }
}
function historyOf(st) {
  const from = Math.min(Date.parse(st.created || SCHED0), Date.parse(SCHED0)) - 30 * 864e5;
  return lessonsBetween(from, Date.now() + 60 * 864e5).filter(L => L.students.some(x => x.sid === st.id)).map(L => ({ key: L.key, kind: L.kind, start: L.start, end: L.end, title: L.kind === 'group' ? L.group : 'שיעור פרטי', teacher: L.teacher, sub: L.sub, att: L.students.find(x => x.sid === st.id).att })).reverse();
}
const nis = n => '₪' + Number(n || 0).toLocaleString('he-IL');
function paymentView(p) { const st = findSt(p.sid); return { id: p.id, sid: p.sid, name: st ? st.name : '', amount: p.amount, due: p.due, note: p.note || '', paid: !!p.paid, paidAt: p.paidAt || '', at: p.at }; }
// התראות למנהל (ולמורה): שעה לפני שיעור, בתחילת השיעור (לסמן נוכחות), ותשלומים
setInterval(() => {
  const t = Date.now(); let ch = false;
  for (const L of lessonsBetween(t - 3 * 3600e3, t + 2 * 3600e3)) {
    const a = Date.parse(L.start), N = db.lessonNotif[L.key] = db.lessonNotif[L.key] || {}, who = L.kind === 'group' ? L.group : L.title;
    const date = GCAL.local(a).date, url = '/admin#cal-' + date;
    if (!N.h1 && a - t <= 3600e3 && a - t > 5 * 60e3) { N.h1 = 1; ch = true; const d = { title: `⏰ בעוד שעה: ${L.kind === 'group' ? who : 'שיעור עם ' + who}`, body: `${GCAL.local(a).time}${L.teacher ? ' · מורה: ' + L.teacher : ''}${L.sub ? ' · ' + L.sub : ''}`, url, tag: 'h1' + L.key }; toAdmins(d); toTeacher(L.tid, Object.assign({}, d, { url: '/teacher' })); }
    if (!N.st && t >= a && t - a < 3 * 3600e3) { N.st = 1; N.h1 = 1; ch = true; if (L.students.some(x => !x.att)) toAdmins({ title: L.kind === 'group' ? `✅ השיעור של ${who} התחיל: מי הגיע?` : `✅ השיעור עם ${who} התחיל: הגיע/ה?`, body: L.kind === 'group' ? `${L.students.length} תלמידים · לחיצה לסימון נוכחות` : 'לחיצה לסימון: הגיע או לא הגיע', url, tag: 'st' + L.key }); }
  }
  // ניקוי דגלים ישנים
  for (const k in db.lessonNotif) { const p = k.split(':'); if (p[0] === 'g' && p[2] < GCAL.local(t - 10 * 864e5).date) { delete db.lessonNotif[k]; ch = true; } else if (p[0] === 'b') { const bk = db.bookings.find(x => 'b:' + x.id === k); if (!bk || Date.parse(bk.end) < t - 10 * 864e5) { delete db.lessonNotif[k]; ch = true; } } }
  // תשלומים: יום לפני, ביום עצמו, ואז פעם בשבוע עד שמסומן ששולם (בסביבות 09:00)
  const L0 = GCAL.local(t), hh = +L0.time.slice(0, 2);
  if (hh >= 9 && hh < 21) for (const p of db.payments) {
    if (p.paid) continue; const st = findSt(p.sid); if (!st) continue;
    const dd = Math.round((Date.parse(p.due + 'T12:00:00Z') - Date.parse(L0.date + 'T12:00:00Z')) / 864e5); p.rem = p.rem || {};
    let tag = null, title = '';
    if (dd === 1 && !p.rem.d1) { tag = 'd1'; title = `💰 מחר: ${st.name} צריך/ה לשלם ${nis(p.amount)}`; }
    else if (dd === 0 && !p.rem.d0) { tag = 'd0'; title = `💰 היום: ${st.name} צריך/ה לשלם ${nis(p.amount)}`; }
    else if (dd < 0 && (!p.rem.od || t - p.rem.od >= 7 * 864e5 - 3600e3)) { tag = 'od'; title = `⚠️ באיחור של ${-dd} ימים: ${st.name} · ${nis(p.amount)}`; }
    if (tag) { p.rem[tag] = tag === 'od' ? t : 1; if (tag === 'd0') p.rem.d1 = 1; ch = true; toAdmins({ title, body: `${p.note ? p.note + ' · ' : ''}${st.phone} · לחיצה לכרטיס התלמיד`, url: '/admin#st-' + st.id, tag: 'pay' + p.id }); }
  }
  if (ch) save();
}, 60e3);


/* ---------- חנות ---------- */
if (!db.products) db.products = [
  { id: 'p1', name: 'Pioneer DDJ-FLX4', cat: 'קונטרולרים', price: 1500, desc: 'קונטרולר דו־ערוצי למתחילים ולמתקדמים. עובד עם rekordbox ו־Serato, מתחבר במחשב ובטלפון. בדיוק הציוד שעליו לומדים באקדמיה.', img: '/store-controller.png', active: true, stock: true },
  { id: 'p2', name: 'אוזניות Pioneer HDJ-CUE1', cat: 'אוזניות', price: 460, desc: 'אוזניות DJ סגורות עם בידוד טוב, כבל מתנתק ואוזנייה מסתובבת לניטור. מושלמות לתרגול ולהופעות ראשונות.', img: '/store-headphones.png', active: true, stock: true },
  { id: 'p3', name: 'כבלים (כל הסוגים)', cat: 'כבלים ואביזרים', price: 30, desc: 'RCA, ‏3.5 מ״מ, USB, XLR ו־Jack. כתבו בהערה איזה כבל צריך, ונכין לכם אותו.', img: '/store-cables.png', active: true, stock: true },
];
db.orders = db.orders || [];
/* ---------- הסכמי לימודים ---------- */
db.agreements = db.agreements || [];
/* ---------- נקודות ופרסים ---------- */
db.claims = db.claims || [];   // {id,sid,type:'story'|'review'|'referral',fid,text,status,at}
db.rewardClaims = db.rewardClaims || []; // {id,sid,tier,status:'requested'|'given',at}
const PTS = { practice: 1, practiceWeekMax: 5, homework: 3, story: 5, storyWeekMax: 2, review: 10, referral: 20, game: 1, gameManual: 2, gameDayMax: 5, key: 1, keyDayMax: 5, beat: 2 };
const REWARDS = [{ tier: 80, name: 'סטנד למחשב', icon: '💻' }, { tier: 100, name: 'ערכת די־ג׳יי', icon: '🎛️' }];
function pointsOf(st, from, to) {
  const inR = ms => (from == null || ms >= from) && (to == null || ms < to);
  const wk = {}; (st.practice || []).forEach(d => { const ms = Date.parse(d + 'T12:00:00Z'); if (!inR(ms)) return; const k = weekKey(ms); wk[k] = (wk[k] || 0) + 1; });
  const practice = Object.values(wk).reduce((a, n) => a + Math.min(n, PTS.practiceWeekMax), 0) * PTS.practice;
  const firstHw = {}; db.homework.filter(h => h.sid === st.id).forEach(h => { const ms = Date.parse(h.at); if (firstHw[h.lesson] == null || ms < firstHw[h.lesson]) firstHw[h.lesson] = ms; });
  const homework = Object.values(firstHw).filter(inR).length * PTS.homework;
  const ok = db.claims.filter(c => c.sid === st.id && c.status === 'approved' && inR(Date.parse(c.decidedAt || c.at)));
  const sw = {}; ok.filter(c => c.type === 'story').forEach(c => { const k = weekKey(Date.parse(c.decidedAt || c.at)); sw[k] = (sw[k] || 0) + 1; });
  const story = Object.values(sw).reduce((a, n) => a + Math.min(n, PTS.storyWeekMax), 0) * PTS.story;
  const review = ok.some(c => c.type === 'review') ? PTS.review : 0;
  const referral = ok.filter(c => c.type === 'referral').length * PTS.referral;
  const bonus = (st.bonus || []).filter(b => inR(Date.parse(b.at))).reduce((a, b) => a + b.pts, 0);
  const game = [st.game, st.gkey, st.gbeat].reduce((t, G) => t + Object.values(G || {}).filter(g => g.pts && inR(Date.parse(g.at))).reduce((a, g) => a + g.pts, 0), 0);
  return { total: practice + homework + story + review + referral + bonus + game, practice, homework, story, review, referral, bonus, game };
}
// משחק BPM
function gameState(st) {
  const g = st.game || {}, today = GCAL.local(Date.now()).date, L = Object.values(g);
  const todayPts = L.filter(x => x.ok && x.pts && GCAL.local(Date.parse(x.at)).date === today).reduce((a, x) => a + x.pts, 0);
  return { total: GAME.TRACKS.length, ok: L.filter(x => x.ok).length, miss: L.filter(x => !x.ok).length, todayPts, dayMax: PTS.gameDayMax, map: Object.fromEntries(Object.entries(g).map(([k, v]) => [k, v.ok ? 1 : 0])) };
}
function keyState(st) {
  const g = st.gkey || {}, today = GCAL.local(Date.now()).date, L = Object.values(g);
  return { total: GAME.ROUNDS.length, ok: L.filter(x => x.ok).length, miss: L.filter(x => !x.ok).length, todayPts: L.filter(x => x.pts && GCAL.local(Date.parse(x.at)).date === today).reduce((a, x) => a + x.pts, 0), dayMax: PTS.keyDayMax, map: Object.fromEntries(Object.entries(g).map(([k, v]) => [k, v.ok ? 1 : 0])) };
}
const keyRound = r => ({ id: r.id, bpm: r.bpm, a: r.a, cands: r.cands });
const beatState = st => ({ total: GAME.BEATS.length, done: Object.keys(st.gbeat || {}).length, map: Object.fromEntries(Object.keys(st.gbeat || {}).map(k => [k, 1])) });
const gameTrack = (tr, st) => ({ id: tr.id, bpm: tr.bpm, style: tr.style, seed: tr.seed, opts: GAME.options(tr, +st.id || 1) });
// אלופי החודש: נקודות שנצברו בחודש הנוכחי (שעון ישראל)
function monthRange(offset) {
  const L = GCAL.local(Date.now()); let [y, m] = L.date.split('-').map(Number); m += offset; while (m < 1) { m += 12; y--; }
  const from = GCAL.zoned(`${y}-${String(m).padStart(2, '0')}-01`, '00:00');
  let ny = y, nm = m + 1; if (nm > 12) { nm = 1; ny++; }
  return { from, to: GCAL.zoned(`${ny}-${String(nm).padStart(2, '0')}-01`, '00:00'), label: `${String(m).padStart(2, '0')}/${y}` };
}
function leaderboard(offset) {
  const r = monthRange(offset || 0);
  const rows = db.students.filter(x => x.active !== false).map(x => ({ sid: x.id, name: x.name, hide: !!x.lbHide, pts: pointsOf(x, r.from, r.to).total })).filter(x => x.pts > 0).sort((a, b) => b.pts - a.pts);
  return { label: r.label, rows };
}
const shortName = n => { const p = String(n || '').trim().split(/\s+/); return p[0] + (p[1] ? ' ' + p[1][0] + '׳' : ''); };
// פרס אלוף החודש (מתחלף כל חודש) וזוכים
db.prizeRotation = db.prizeRotation || [{ name: '10 נקודות בונוס', pts: 10 }, { name: 'כבל במתנה 🎁', pts: 0 }];
if (!db.migNoStudio) { db.prizeRotation = db.prizeRotation.filter(x => !/שעת סטודיו/.test(x.name)); db.migNoStudio = true; }
db.winners = db.winners || {};
function prizeFor(offset) { const r = monthRange(offset || 0); const [mm, yy] = r.label.split('/').map(Number); const L = db.prizeRotation.length ? db.prizeRotation : [{ name: 'פרס מפתיע', pts: 0 }]; return L[(yy * 12 + mm) % L.length]; }
function closeMonth() {
  const r = monthRange(-1); if (db.winners[r.label]) return db.winners[r.label];
  const top = leaderboard(-1).rows[0];
  const prize = prizeFor(-1);
  const w = { label: r.label, sid: top ? top.sid : '', pts: top ? top.pts : 0, prize: prize.name, prizePts: prize.pts || 0, given: !!(prize.pts), at: now() };
  db.winners[r.label] = w;
  if (top) {
    const st = findSt(top.sid);
    if (st && prize.pts) { st.bonus = st.bonus || []; st.bonus.push({ pts: prize.pts, reason: `אלוף החודש ${r.label}`, at: now() }); }
    toStudent(top.sid, { title: '👑 אתה אלוף החודש!', body: `זכית ב${prize.name}. כל הכבוד!`, url: '/area#home' });
    toAdmins({ title: `👑 אלוף החודש ${r.label}: ${st ? st.name : ''}`, body: `הפרס: ${prize.name}${prize.pts ? ' (נוסף אוטומטית)' : ' · צריך למסור'}`, url: '/admin#mx' });
  }
  save(); return w;
}
const avatarUrl = st => st && st.avatar ? '/api/avatar/' + st.id + '?v=' + st.avatar.slice(0, 6) : '';
function winnerView() {
  const w = closeMonth(); if (!w || !w.sid) return null; const st = findSt(w.sid); if (!st) return null;
  return { label: w.label, name: st.lbHide ? 'תלמיד/ה' : shortName(st.name), avatar: st.lbHide ? '' : avatarUrl(st), prize: w.prize, pts: w.pts, sid: st.id };
}
// קוד חבר אישי
db.refDiscount = db.refDiscount == null ? 200 : db.refDiscount;
function refCodeOf(st) {
  if (st.refCode) return st.refCode;
  const A = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; let c;
  do { c = 'EM' + Array.from({ length: 4 }, () => A[crypto.randomInt(A.length)]).join(''); } while (db.students.some(x => x.refCode === c));
  st.refCode = c; save(); return c;
}
db.biz = db.biz || { name: 'Export Music', bizId: '', address: 'בן יהודה 34, מגדל העיר, ירושלים', signer: '', sig: '' };
function validIsraeliId(v) { const s = String(v || '').replace(/\D/g, ''); if (s.length < 5 || s.length > 9) return false; const id = s.padStart(9, '0'); let sum = 0; for (let i = 0; i < 9; i++) { let d = +id[i] * ((i % 2) + 1); if (d > 9) d -= 9; sum += d; } return sum % 10 === 0; }
function agrDoc(a) {
  const nis = n => Number(n).toLocaleString('he-IL');
  const vals = { mode: a.track === 'private' ? 'פרטני' : 'כיתתי', track: a.trackName, lessons: a.lessons, sessionLen: a.sessionLen, price: nis(a.price), payments: a.payments || 'תשלום אחד', start: a.start || 'בתיאום בין הצדדים', biz: a.biz.name, bizId: a.biz.bizId ? ` (${a.biz.bizId})` : '', address: a.biz.address };
  const fill = t => t.replace(/\{(\w+)\}/g, (_, k) => vals[k] != null ? vals[k] : '');
  const sec = AGR.sections.map(x => ({ h: x.h, items: x.items.map(fill) }));
  if (a.extra) sec.push({ h: 'תנאים נוספים', items: a.extra.split('\n').map(x => x.trim()).filter(Boolean) });
  return { title: AGR.title, subtitle: AGR.subtitle || '', sections: sec, footer: AGR.footer || null };
}
function agrView(a, full) {
  const base = { id: a.id, sid: a.sid, num: a.num, status: a.status, trackName: a.trackName, price: a.price, payments: a.payments, start: a.start, sentAt: a.sentAt, signedAt: a.signedAt || '' };
  if (!full) return base;
  return Object.assign(base, { doc: a.doc, extra: a.extra, lessons: a.lessons, sessionLen: a.sessionLen, biz: { name: a.biz.name, bizId: a.biz.bizId, address: a.biz.address, signer: a.biz.signer, sig: a.biz.sig }, prefill: a.prefill || {}, signer: a.signer || null, sig: a.sig || '', photoConsent: a.photoConsent, hash: a.hash || '' });
}
if (db.storeOpen === undefined) db.storeOpen = false;
const productView = p => ({ id: p.id, name: p.name, cat: p.cat || '', price: p.price, desc: p.desc || '', img: p.img ? (p.img.startsWith('/') ? p.img : '/api/img/' + p.img) : '', active: p.active !== false, stock: p.stock !== false });
const orderTries = {};

/* ---------- helpers ---------- */
const hash = (code, salt) => crypto.scryptSync(String(code), salt, 32).toString('hex');
const normPhone = p => String(p || '').replace(/\D/g, '').replace(/^972/, '0');
function newCode() { return String(crypto.randomInt(1000, 10000)); }
function send(res, code, obj, headers) {
  const body = JSON.stringify(obj);
  res.writeHead(code, Object.assign({ 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }, headers || {}));
  res.end(body);
}
function readJSON(req, limit = 200000) {
  return new Promise((ok, bad) => {
    let n = 0, chunks = [];
    req.on('data', c => { n += c.length; if (n > limit) { bad(new Error('big')); req.destroy(); } else chunks.push(c); });
    req.on('end', () => { try { ok(JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}')); } catch (e) { bad(e); } });
    req.on('error', bad);
  });
}
function saveUpload(req, limitMB, ext) {
  return new Promise((ok, bad) => {
    const fid = crypto.randomBytes(12).toString('hex') + ext;
    const fp = path.join(FILES, fid);
    const out = fs.createWriteStream(fp);
    let n = 0, lim = limitMB * 1024 * 1024, failed = false;
    req.on('data', c => { n += c.length; if (n > lim && !failed) { failed = true; out.destroy(); fs.unlink(fp, () => { }); bad(new Error('big')); req.destroy(); } });
    req.pipe(out);
    out.on('finish', () => { if (!failed) ok({ fid, size: n }); });
    out.on('error', e => { if (!failed) { failed = true; bad(e); } });
  });
}
function cookies(req) {
  const o = {};
  (req.headers.cookie || '').split(';').forEach(p => { const i = p.indexOf('='); if (i > 0) o[p.slice(0, i).trim()] = decodeURIComponent(p.slice(i + 1).trim()); });
  return o;
}
function session(req) {
  const t = cookies(req).em_s;
  const s = t && db.sessions[t];
  if (!s) return null;
  if (Date.now() > s.exp) { delete db.sessions[t]; save(); return null; }
  if (s.role === 'st') {
    const st = db.students.find(x => x.id === s.sid && x.active !== false);
    if (!st) return null;
    return { role: 'st', st, token: t };
  }
  if (s.role === 'teacher') {
    const tc = db.teachers.find(x => x.id === s.sid && x.active && x.codeHash);
    if (!tc) return null;
    return { role: 'teacher', t: tc, token: t };
  }
  return { role: 'admin', token: t };
}
function startSession(res, role, sid) {
  const t = crypto.randomBytes(24).toString('hex');
  db.sessions[t] = { role, sid, exp: Date.now() + (role === 'admin' ? 30 : 180) * 864e5 };
  save();
  const secure = process.env.RENDER ? '; Secure' : '';
  return { 'Set-Cookie': `em_s=${t}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${(role === 'admin' ? 30 : 180) * 86400}${secure}` };
}
// הגבלת ניסיונות כניסה
const tries = {};
function limited(ip) {
  const t = tries[ip] = (tries[ip] || []).filter(x => Date.now() - x < 15 * 60e3);
  return t.length >= 8;
}
function addTry(ip) { (tries[ip] = tries[ip] || []).push(Date.now()); }

const dayKey = d => new Date(d.getTime() + 2 * 3600e3).toISOString().slice(0, 10); // שעון ישראל בקירוב
function studentView(st) {
  const syl = SYL[st.track] || SYL.group;
  const done = Math.min(st.done || 0, syl.length);
  const prac = st.practice || [];
  const today = dayKey(new Date());
  const week = [];
  for (let i = 6; i >= 0; i--) week.push(prac.includes(dayKey(new Date(Date.now() - i * 864e5))));
  let streak = 0;
  for (let i = 0; ; i++) { const k = dayKey(new Date(Date.now() - i * 864e5)); if (prac.includes(k)) streak++; else if (i === 0) continue; else break; }
  const quiz = st.quiz || {};
  const quizOk = Object.keys(quiz).filter(k => syl[k] && syl[k].q && quiz[k] === syl[k].q[2]).length;
  const mixes = db.mixes.filter(m => m.sid === st.id);
  const hws = db.homework.filter(h => h.sid === st.id);
  const hwLast = i => hws.filter(h => h.lesson === i).sort((a, b) => b.at.localeCompare(a.at))[0];
  const hwLessons = new Set(hws.map(h => h.lesson));
  const hwBonus = hws.filter(h => h.grade != null).reduce((a, h) => a + (h.grade >= 90 ? 30 : h.grade >= 75 ? 15 : 0), 0);
  const pts = pointsOf(st), xp = pts.total;
  return {
    id: st.id, name: st.name, phone: st.phone, track: st.track, trackName: SYL.names[st.track], group: st.group,
    nextLesson: st.nextLesson || '',
    next: (() => {
      if (st.track === 'private') { const b = db.bookings.filter(x => x.sid === st.id && x.status === 'approved' && Date.parse(x.end) > Date.now()).sort((a, c) => a.start.localeCompare(c.start))[0]; return b ? { start: b.start, end: b.end, id: b.id, change: b.change ? { start: b.change.start, end: b.change.end } : null } : null; }
      return st.group ? nextGroupLesson(st.group) : null;
    })(),
    done, total: syl.length, xp, pts,
    avatar: avatarUrl(st),
    refCode: refCodeOf(st), refDiscount: db.refDiscount, lbHide: !!st.lbHide,
    leaderboard: (() => { const lb = leaderboard(0); const me = lb.rows.findIndex(r => r.sid === st.id); return { label: lb.label, top: lb.rows.slice(0, 5).map((r, i) => ({ rank: i + 1, name: r.sid === st.id ? 'אני' : (r.hide ? 'תלמיד/ה' : shortName(r.name)), pts: r.pts, me: r.sid === st.id, avatar: (r.hide && r.sid !== st.id) ? '' : avatarUrl(findSt(r.sid)) })), prize: prizeFor(0).name, winner: (() => { const w = winnerView(); return w ? Object.assign(w, { me: w.sid === st.id }) : null; })(), myRank: me + 1, myPts: me >= 0 ? lb.rows[me].pts : 0 }; })(), ptsRules: PTS, rewards: REWARDS.map(r => Object.assign({}, r, { claim: (db.rewardClaims.find(c => c.sid === st.id && c.tier === r.tier) || {}).status || '' })), claims: db.claims.filter(c => c.sid === st.id).sort((a, b) => b.at.localeCompare(a.at)).slice(0, 30).map(c => ({ id: c.id, type: c.type, status: c.status, at: c.at, text: c.text || '' })), streak, week, practicedToday: prac.includes(today), dmUnread: db.dm.filter(x => x.sid === st.id && !x.readSt).length, game: Object.assign(gameState(st), { key: keyState(st), beat: beatState(st) }),
    graduated: done >= syl.length,
    lessons: syl.map((l, i) => ({ t: l.t, pts: l.pts, hw: i < done ? (h => h ? { f: h.fid, at: h.at, grade: h.grade, feedback: h.feedback || '' } : null)(hwLast(i)) : null, files: i < done ? db.lessonFiles.filter(f => f.syl === sylKey(st.track) && f.lesson === i).map(f => ({ f: f.fid, name: f.name, ext: path.extname(f.fid).slice(1), size: f.size })) : [], mission: i < done ? l.m : '', q: (i < done && l.q) ? [l.q[0], l.q[1]] : null, ans: quiz[i], correct: (quiz[i] !== undefined && l.q) ? l.q[2] : undefined })),
    notes: db.notes.filter(n => n.sid === st.id && !n.internal).sort((a, b) => b.at.localeCompare(a.at)),
    mixes: mixes.map(m => ({ id: m.id, f: m.fid, name: m.name, at: m.at, comments: m.comments || [] })).sort((a, b) => b.at.localeCompare(a.at)),
    invoices: db.invoices.filter(v => v.sid === st.id).map(v => ({ id: v.id, f: v.fid, name: v.name, kind: v.kind || 'חשבונית', at: v.at })).sort((a, b) => b.at.localeCompare(a.at)),
    messages: db.messages.filter(m => !m.group || m.group === st.group || (m.group === '__track_' + st.track)).sort((a, b) => b.at.localeCompare(a.at)).slice(0, 30),
    isPrivate: st.track === 'private',
    agreements: db.agreements.filter(a => a.sid === st.id && a.status !== 'void').map(a => agrView(a)),
    intro: SYL.intro, introQuiz: (SYL.introQuiz || []).map(q => [q[0], q[1], q[2]]), introDone: !!st.introDone,
    canBook: st.track === 'private' ? bookBlock(st) : 'no',
    bookings: db.bookings.filter(b => b.sid === st.id && b.status !== 'cancelled' && (b.status !== 'declined' || Date.now() - Date.parse(b.at) < 14 * 864e5) && Date.parse(b.end) > Date.now() - 864e5).sort((a, b) => a.start.localeCompare(b.start)).map(b => bookingView(b, true)),
    vapid: db.vapid.pub,
    events: db.events.filter(e => evAt(e) > Date.now()).sort((a, b) => a.start.localeCompare(b.start)).map(e => eventView(e, st)),
    remixes: db.remixes.slice().sort((a, b) => b.at.localeCompare(a.at)).map(r => ({ id: r.id, f: r.fid, name: r.name, artist: r.artist, bpm: r.bpm, genre: r.genre, drop: r.drop, at: r.at })),
  };
}
function adminView() {
  return {
    groups: db.groups,
    tracks: SYL.names,
    totals: Object.fromEntries(Object.keys(SYL.names).map(k => [k, SYL[k].length])),
    lessonTitles: Object.fromEntries(Object.keys(SYL.names).map(k => [k, SYL[k].map(l => l.t)])),
    students: db.students.map(s => ({ id: s.id, name: s.name, phone: s.phone, track: s.track, group: s.group, done: s.done || 0, active: s.active !== false, nextLesson: s.nextLesson || '', lastLogin: s.lastLogin || '', created: s.created })),
    notes: db.notes.slice().sort((a, b) => b.at.localeCompare(a.at)).slice(0, 300),
    mixes: db.mixes.slice().sort((a, b) => b.at.localeCompare(a.at)).map(m => ({ id: m.id, f: m.fid, sid: m.sid, name: m.name, at: m.at, comments: m.comments || [] })),
    invoices: db.invoices.map(v => ({ id: v.id, f: v.fid, sid: v.sid, name: v.name, kind: v.kind || 'חשבונית', at: v.at })),
    remixes: db.remixes.slice().sort((a, b) => b.at.localeCompare(a.at)),
    messages: db.messages.slice().sort((a, b) => b.at.localeCompare(a.at)).slice(0, 50),
    drop: db.drops.length,
    groupSched: db.groupSched,
    products: db.products.map(productView),
    storeOpen: !!db.storeOpen,
    agreements: db.agreements.filter(a => a.status !== 'void').map(a => agrView(a)),
    biz: db.biz,
    claims: db.claims.slice().sort((a, b) => b.at.localeCompare(a.at)).slice(0, 200).map(c => ({ id: c.id, sid: c.sid, type: c.type, f: c.fid, text: c.text, status: c.status, at: c.at })),
    rewardClaims: db.rewardClaims.map(r => Object.assign({}, r, { name: (REWARDS.find(x => x.tier === r.tier) || {}).name })),
    points: Object.fromEntries(db.students.map(x => [x.id, pointsOf(x)])),
    refDiscount: db.refDiscount,
    refCodes: Object.fromEntries(db.students.map(x => [x.id, refCodeOf(x)])),
    lbNow: leaderboard(0), lbPrev: leaderboard(-1), prizeRotation: db.prizeRotation, prizeNow: prizeFor(0).name, winner: (() => { const w = closeMonth(); return w && w.sid ? Object.assign({}, w, { name: (findSt(w.sid) || {}).name || '' }) : null; })(),
    payments: db.payments.filter(x => !x.paid && findSt(x.sid)).map(paymentView).sort((a, b) => a.due.localeCompare(b.due)),
    gigReqs: db.gigReqs.slice(-100).reverse(),
    dmUnread: db.dm.filter(x => x.from === 'st' && !x.readAdm && findSt(x.sid)).length,
    onlineNow: Object.entries(LIVE).filter(([sid, L]) => Date.now() - L.at < ONLINE_MS && findSt(sid)).length,
    avatars: Object.fromEntries(db.students.filter(x => x.avatar).map(x => [x.id, avatarUrl(x)])),
    orders: db.orders.slice().sort((a, b) => b.at.localeCompare(a.at)).slice(0, 200),
    events: db.events.filter(e => evAt(e) > Date.now() - 2 * 864e5).sort((a, b) => a.start.localeCompare(b.start)).map(e => Object.assign(eventView(e), { requests: (e.requests || []).map(r => ({ sid: r.sid, name: (findSt(r.sid) || {}).name || '?', status: r.status, at: r.at })) })),
    teachers: db.teachers.map(t => ({ id: t.id, name: t.name, active: t.active, hours: t.hours, phone: t.phone || '', connected: !!t.codeHash, lastLogin: t.lastLogin || '' })),
    bookings: db.bookings.filter(b => b.status !== 'cancelled' && Date.parse(b.end) > Date.now() - 2 * 864e5).sort((a, b) => a.start.localeCompare(b.start)).map(b => bookingView(b)),
    gcal: gcalStatus,
    vapid: db.vapid.pub,
    pushCount: db.pushSubs.filter(x => x.role === 'admin').length,
    homework: db.homework.slice().sort((a, b) => b.at.localeCompare(a.at)).map(h => ({ id: h.id, sid: h.sid, lesson: h.lesson, f: h.fid, size: h.size, at: h.at, grade: h.grade, feedback: h.feedback || '', gradedAt: h.gradedAt || '' })),
    lessonFiles: db.lessonFiles.map(f => ({ id: f.id, syl: f.syl, lesson: f.lesson, name: f.name, f: f.fid, size: f.size, at: f.at })),
    lessonTitlesBySyl: { group: SYL.group.map(l => l.t), private: SYL.private.map(l => l.t) },
    forgot: db.students.filter(s => s.forgot).map(s => ({ id: s.id, at: s.forgot })),
  };
}
// לייב ופעולות של תלמידים
const LIVE = {}; // sid -> { since, at, v }
const ONLINE_MS = 75e3;
db.activity = db.activity || [];
function act(sid, txt, kind) { db.activity.push({ id: id(), sid, at: now(), t: clean(txt, 160), k: kind || 'a' }); if (db.activity.length > 4000) db.activity.splice(0, db.activity.length - 3500); save(); }
function touch(sid, v) { const t = Date.now(), L = LIVE[sid]; if (!L || t - L.at > ONLINE_MS) LIVE[sid] = { since: t, at: t, v: v || (L && L.v) || '' }; else { L.at = t; if (v) L.v = v; } }
const VIEWN = { home: 'מסך הבית', ls: 'שיעורים', ch: 'צ׳אט כיתה', bk: 'קביעת שיעור', rx: 'רמיקסים', mx: 'מיקסים', me: 'פרופיל', gm: 'משחקים', 'gm:bpm': 'משחק כמה BPM?', 'gm:beat': 'משחק הרכב ביט', 'gm:key': 'משחק סולמות', agr: 'הסכם לימודים', dm: 'הודעות מההנהלה' };
function liveView() {
  const t = Date.now(), name = sid => (findSt(sid) || {}).name || '';
  const online = Object.entries(LIVE).filter(([sid, L]) => t - L.at < ONLINE_MS && findSt(sid)).map(([sid, L]) => { const st = findSt(sid), last = [...db.activity].reverse().find(a => a.sid === sid && a.k === 'a'); return { sid, name: st.name, avatar: avatarUrl(st), v: VIEWN[L.v] || L.v || '', since: new Date(L.since).toISOString(), last: last ? { t: last.t, at: last.at } : null }; }).sort((a, b) => a.since.localeCompare(b.since));
  const today = GCAL.local(t).date, todaySet = new Set(db.activity.filter(a => GCAL.local(Date.parse(a.at)).date === today).map(a => a.sid));
  return { online, todayCount: todaySet.size, feed: db.activity.slice(-200).reverse().map(a => Object.assign({}, a, { name: name(a.sid) })) };
}
function dmAdd(sid, from, t, kind) { const m = { id: id(), sid: String(sid), from, kind: kind || 'msg', t: String(t).slice(0, 2000), at: now(), readSt: from === 'st', readAdm: from !== 'st' }; db.dm.push(m); if (db.dm.length > 30000) db.dm = db.dm.slice(-25000); save(); return m; }
function toStudentBk(sid, d) { toStudent(sid, d); dmAdd(sid, 'sys', d.title + (d.body ? '\n' + d.body : '')); }
const dmView = m => ({ id: m.id, from: m.from, kind: m.kind, t: m.t, at: m.at, read: m.from === 'st' ? m.readAdm : m.readSt });
function findSt(sid) { return db.students.find(s => s.id === String(sid)); }
const clean = (v, n = 500) => String(v == null ? '' : v).trim().slice(0, n);


// מזהה סוג קובץ אודיו לפי התוכן (לקבצים בלי סיומת או עם סיומת שגויה)
function fixAudioExt(fid) {
  try {
    const fp = path.join(FILES, fid), fd = fs.openSync(fp, 'r'), b = Buffer.alloc(12);
    fs.readSync(fd, b, 0, 12, 0); fs.closeSync(fd);
    let ext = null;
    if (b.toString('ascii', 0, 4) === 'RIFF') ext = '.wav';
    else if (b.toString('ascii', 0, 3) === 'ID3' || (b[0] === 0xff && (b[1] & 0xe0) === 0xe0)) ext = '.mp3';
    else if (b.toString('ascii', 4, 8) === 'ftyp') ext = '.m4a';
    else if (b.toString('ascii', 0, 4) === 'FORM') ext = '.aif';
    else if (b.toString('ascii', 0, 4) === 'fLaC') ext = '.flac';
    if (!ext || path.extname(fid) === ext) return fid;
    const nf = fid.replace(/\.[^.]+$/, '') + ext;
    fs.renameSync(fp, path.join(FILES, nf)); return nf;
  } catch (e) { return fid; }
}
/* ---------- static ---------- */
const TYPES = { '.html': 'text/html; charset=utf-8', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.png': 'image/png', '.svg': 'image/svg+xml', '.webp': 'image/webp', '.ico': 'image/x-icon', '.txt': 'text/plain; charset=utf-8' };
const FTYPES = { '.mp3': 'audio/mpeg', '.wav': 'audio/wav', '.m4a': 'audio/mp4', '.aac': 'audio/aac', '.pdf': 'application/pdf', '.mp4': 'video/mp4', '.m4v': 'video/mp4', '.mov': 'video/quicktime', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.png': 'image/png', '.zip': 'application/zip', '.webm': 'video/webm', '.webp': 'image/webp', '.aif': 'audio/aiff', '.aiff': 'audio/aiff', '.flac': 'audio/flac' };
function serveStatic(req, res, p) {
  if (p === '/' || p === '') p = '/index.html';
  const name = path.basename(decodeURIComponent(p));
  const ext = path.extname(name).toLowerCase();
  if (!TYPES[ext] || name.startsWith('.') || p.split('/').length > 2) return notFound(res);
  const fp = path.join(ROOT, name);
  fs.stat(fp, (e, st) => {
    if (e || !st.isFile()) return notFound(res);
    res.writeHead(200, { 'Content-Type': TYPES[ext], 'Content-Length': st.size, 'Cache-Control': ext === '.html' ? 'no-cache' : 'public, max-age=86400' });
    fs.createReadStream(fp).pipe(res);
  });
}
function notFound(res) { res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' }); res.end('לא נמצא'); }
function serveFile(req, res, fid, dlName) {
  const fp = path.join(FILES, path.basename(fid));
  fs.stat(fp, (e, st) => {
    if (e) return notFound(res);
    const type = FTYPES[path.extname(fp).toLowerCase()] || 'application/octet-stream';
    const range = req.headers.range;
    const disp = dlName ? { 'Content-Disposition': "attachment; filename*=UTF-8''" + encodeURIComponent(dlName) } : {};
    if (range) {
      const m = /bytes=(\d*)-(\d*)/.exec(range);
      let s = m && m[1] ? +m[1] : 0, en = m && m[2] ? +m[2] : st.size - 1;
      if (s >= st.size) { res.writeHead(416, { 'Content-Range': `bytes */${st.size}` }); return res.end(); }
      en = Math.min(en, st.size - 1);
      res.writeHead(206, Object.assign({ 'Content-Type': type, 'Content-Range': `bytes ${s}-${en}/${st.size}`, 'Accept-Ranges': 'bytes', 'Content-Length': en - s + 1, 'Cache-Control': 'private, max-age=3600' }, disp));
      return fs.createReadStream(fp, { start: s, end: en }).pipe(res);
    }
    res.writeHead(200, Object.assign({ 'Content-Type': type, 'Content-Length': st.size, 'Accept-Ranges': 'bytes', 'Cache-Control': 'private, max-age=3600' }, disp));
    fs.createReadStream(fp).pipe(res);
  });
}
const extOf = (n, allowed, def) => { const e = path.extname(String(n || '')).toLowerCase(); return allowed.includes(e) ? e : def; };

/* ---------- api ---------- */
async function api(req, res, p, q) {
  let m0;
  const ip = (req.headers['x-forwarded-for'] || req.socket.remoteAddress || '').split(',')[0].trim();
  const M = req.method;

  if (p === '/api/login' && M === 'POST') {
    if (limited(ip)) return send(res, 429, { error: 'יותר מדי ניסיונות. נסה שוב בעוד 15 דקות.' });
    const b = await readJSON(req);
    const ph = normPhone(b.phone);
    const st = db.students.find(s => s.phone === ph && s.active !== false);
    if (!st || hash(clean(b.code, 10), st.salt) !== st.codeHash) { addTry(ip); return send(res, 401, { error: 'הטלפון או הקוד לא נכונים' }); }
    st.lastLogin = now(); act(st.id, '🔑 התחברות לאזור האישי'); touch(st.id, 'home');
    return send(res, 200, { ok: true, role: 'st' }, startSession(res, 'st', st.id));
  }
  if (p === '/api/teacher/login' && M === 'POST') {
    if (limited(ip)) return send(res, 429, { error: 'יותר מדי ניסיונות. נסה שוב בעוד 15 דקות.' });
    const b = await readJSON(req);
    const tc = db.teachers.find(t => t.active && t.phone && t.phone === normPhone(b.phone) && t.codeHash);
    if (!tc || hash(clean(b.code, 10), tc.salt) !== tc.codeHash) { addTry(ip); return send(res, 401, { error: 'הטלפון או הקוד לא נכונים' }); }
    tc.lastLogin = now(); save();
    return send(res, 200, { ok: true }, startSession(res, 'teacher', tc.id));
  }
  if (p === '/api/admin/login' && M === 'POST') {
    if (limited(ip)) return send(res, 429, { error: 'יותר מדי ניסיונות. נסה שוב בעוד 15 דקות.' });
    const b = await readJSON(req);
    if (!ADMIN_CODE || ADMIN_CODE.length < 6) return send(res, 500, { error: 'לא הוגדר ADMIN_CODE בשרת (לפחות 6 תווים)' });
    const a = Buffer.from(hash(clean(b.code, 100), 'adm')), c = Buffer.from(hash(ADMIN_CODE, 'adm'));
    if (!crypto.timingSafeEqual(a, c)) { addTry(ip); return send(res, 401, { error: 'קוד מנהל שגוי' }); }
    return send(res, 200, { ok: true, role: 'admin' }, startSession(res, 'admin'));
  }
  if (p === '/api/forgot' && M === 'POST') {
    if (limited(ip)) return send(res, 429, { error: 'יותר מדי בקשות' });
    addTry(ip);
    const b = await readJSON(req);
    const st = db.students.find(s => s.phone === normPhone(b.phone));
    if (st) { st.forgot = now(); save(); }
    return send(res, 200, { ok: true });
  }

  if (p === '/api/gig-request' && (M === 'POST' || M === 'OPTIONS')) {
    const H = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Methods': 'POST, OPTIONS', 'Access-Control-Allow-Headers': 'Content-Type' };
    if (M === 'OPTIONS') { res.writeHead(204, H); return res.end(); }
    const ip = (req.headers['x-forwarded-for'] || req.socket.remoteAddress || '').split(',')[0].trim(), t = Date.now();
    GIGRL[ip] = (GIGRL[ip] || []).filter(x => t - x < 3600e3); if (GIGRL[ip].length >= 5) return send(res, 429, { error: 'נשלחו יותר מדי בקשות. נסו שוב מאוחר יותר או כתבו לנו בוואטסאפ' }, H);
    let b; try { b = await readJSON(req, 20000); } catch (e) { return send(res, 400, { error: 'בקשה לא תקינה' }, H); }
    if (b.website) return send(res, 200, { ok: true }, H); // מלכודת לבוטים
    const name = clean(b.name, 60), phone = String(b.phone || '').replace(/\D/g, '');
    if (!name || !/^0\d{8,9}$/.test(phone)) return send(res, 400, { error: 'צריך שם וטלפון תקין' }, H);
    GIGRL[ip].push(t);
    const r = { id: id(), name, phone, type: clean(b.type, 40), date: /^\d{4}-\d{2}-\d{2}$/.test(b.date || '') ? b.date : '', time: /^\d{2}:\d{2}$/.test(b.time || '') ? b.time : '', place: clean(b.place, 80), guests: clean(b.guests, 20), notes: clean(b.notes, 600), at: now(), status: 'new' };
    db.gigReqs.push(r); if (db.gigReqs.length > 2000) db.gigReqs = db.gigReqs.slice(-1500); save();
    toAdmins({ title: `🎧 הזמנת די־ג׳יי מהאתר: ${r.type || 'אירוע'}`, body: `${name} · ${phone}${r.date ? ' · ' + r.date.split('-').reverse().join('.') : ''}${r.place ? ' · ' + r.place : ''}`, url: '/admin#ms', tag: 'gig' + r.id });
    return send(res, 200, { ok: true }, H);
  }
  if ((m0 = p.match(/^\/api\/ref\/(\w+)$/)) && M === 'GET') {
    const st = db.students.find(x => x.refCode && x.refCode === m0[1].toUpperCase() && x.active !== false);
    return send(res, 200, st ? { valid: true, code: st.refCode, discount: db.refDiscount } : { valid: false }, { 'Access-Control-Allow-Origin': '*' });
  }
  if (p === '/api/store' && M === 'GET') {
    const S0 = session(req), adm = S0 && S0.role === 'admin';
    if (!db.storeOpen && !adm) return send(res, 200, { open: false, products: [] });
    return send(res, 200, { open: db.storeOpen, preview: !db.storeOpen && adm, products: db.products.filter(x => x.active !== false).map(productView) });
  }
  if (p.startsWith('/api/img/') && M === 'GET') {
    const fid = path.basename(p.slice(9));
    if (!db.products.some(x => x.img === fid)) return notFound(res);
    return serveFile(req, res, fid, null);
  }
  if (p === '/api/store/order' && M === 'POST') {
    { const S0 = session(req); if (!db.storeOpen && !(S0 && S0.role === 'admin')) return send(res, 403, { error: 'החנות עדיין סגורה' }); }
    const t = orderTries[ip] = (orderTries[ip] || []).filter(x => Date.now() - x < 3600e3);
    if (t.length >= 6) return send(res, 429, { error: 'יותר מדי הזמנות. נסו שוב מאוחר יותר או כתבו לנו בוואטסאפ' });
    const b = await readJSON(req);
    const name = clean(b.name, 60), phone = normPhone(b.phone);
    if (!name || phone.length < 9) return send(res, 400, { error: 'צריך שם וטלפון תקין' });
    const items = (Array.isArray(b.items) ? b.items : []).slice(0, 30).map(it => { const pr = db.products.find(x => x.id === String(it.id) && x.active !== false && x.stock !== false); const qty = Math.max(1, Math.min(20, Math.round(+it.qty || 1))); return pr ? { pid: pr.id, name: pr.name, price: pr.price, qty } : null; }).filter(Boolean);
    if (!items.length) return send(res, 400, { error: 'הסל ריק' });
    const ship = b.ship === 'delivery' ? 'delivery' : 'pickup';
    const addr = clean(b.addr, 200);
    if (ship === 'delivery' && !addr) return send(res, 400, { error: 'צריך כתובת למשלוח' });
    const total = items.reduce((a, x) => a + x.price * x.qty, 0);
    const o = { id: id(), num: 1000 + db.orders.length + 1, items, total, name, phone, ship, addr, note: clean(b.note, 300), status: 'new', at: now() };
    db.orders.push(o); t.push(Date.now()); save();
    toAdmins({ title: `הזמנה חדשה #${o.num} 🛒`, body: `${name} · ₪${total.toLocaleString('he-IL')} · ${items.map(x => x.name + (x.qty > 1 ? ' ×' + x.qty : '')).join(', ')}`, url: '/admin#sh' });
    return send(res, 200, { ok: true, num: o.num, total });
  }
  const S = session(req);
  if (p === '/api/logout' && M === 'POST') {
    if (S) { delete db.sessions[S.token]; save(); }
    return send(res, 200, { ok: true }, { 'Set-Cookie': 'em_s=; Path=/; Max-Age=0' });
  }
  if (!S) return send(res, 401, { error: 'צריך להתחבר' });

  // קבצים (מיקסים, רמיקסים, חשבוניות)
  if (p.startsWith('/api/file/') && M === 'GET') {
    const fid = p.slice(10);
    const dl = q.get('dl') === '1';
    const r = db.remixes.find(x => x.fid === fid);
    if (r) return serveFile(req, res, fid, dl ? r.name + path.extname(fid) : null);
    const m = db.mixes.find(x => x.fid === fid);
    if (m && (S.role === 'admin' || m.sid === S.st.id)) return serveFile(req, res, fid, dl ? m.name + path.extname(fid) : null);
    const cl = db.claims.find(x => x.fid === fid);
    if (cl && (S.role === 'admin' || (S.role === 'st' && cl.sid === S.st.id))) return serveFile(req, res, fid, null);
    const hw = db.homework.find(x => x.fid === fid);
    if (hw && (S.role === 'admin' || hw.sid === S.st.id)) return serveFile(req, res, fid, dl ? 'homework' + path.extname(fid) : null);
    const lf = db.lessonFiles.find(x => x.fid === fid);
    if (lf && (S.role === 'admin' || (sylKey(S.st.track) === lf.syl && lf.lesson < (S.st.done || 0)))) return serveFile(req, res, fid, dl ? lf.name + path.extname(fid) : null);
    const v = db.invoices.find(x => x.fid === fid);
    if (v && (S.role === 'admin' || v.sid === S.st.id)) return serveFile(req, res, fid, v.name + '.pdf');
    return notFound(res);
  }

  if (p === '/api/push/subscribe' && M === 'POST') {
    const b = await readJSON(req, 20000);
    const sub = b.sub;
    if (!sub || !sub.endpoint || !/^https:\/\//.test(sub.endpoint) || !sub.keys || !sub.keys.p256dh || !sub.keys.auth) return send(res, 400, { error: 'מנוי לא תקין' });
    db.pushSubs = db.pushSubs.filter(x => x.sub.endpoint !== sub.endpoint);
    db.pushSubs.push({ role: S.role, sid: S.role === 'st' ? S.st.id : S.role === 'teacher' ? S.t.id : null, sub: { endpoint: sub.endpoint, keys: { p256dh: sub.keys.p256dh, auth: sub.keys.auth } }, at: now() });
    save();
    PUSH.sendPush(db.pushSubs[db.pushSubs.length - 1].sub, { title: 'ההתראות פעילות ✓', body: 'מעכשיו תקבל כאן עדכונים מ־Export Music', url: S.role === 'st' ? '/area' : S.role === 'teacher' ? '/teacher' : '/admin' }, db.vapid, PUSH_SUBJECT);
    return send(res, 200, { ok: true });
  }
  let m;
  if ((m = p.match(/^\/api\/avatar\/(\d+)$/)) && M === 'GET') {
    const st = findSt(m[1]); if (!st || !st.avatar) return notFound(res);
    return serveFile(req, res, st.avatar, null);
  }
  if ((m = p.match(/^\/api\/agreement\/(\d+)$/)) && M === 'GET') {
    const a = db.agreements.find(x => x.id === m[1] && x.status !== 'void');
    if (!a || !(S.role === 'admin' || (S.role === 'st' && S.st.id === a.sid))) return send(res, 404, { error: 'לא נמצא' });
    return send(res, 200, Object.assign(agrView(a, true), { canSign: S.role === 'st' && a.status === 'sent', viewer: S.role }));
  }
  /* --- מורה --- */
  if (S.role === 'teacher') {
    if (p === '/api/teacher/me' && M === 'GET') {
      const tid = S.t.id, from = Date.now() - 864e5, to = Date.now() + 21 * 864e5, out = [];
      db.bookings.filter(b => b.tid === tid && b.status === 'approved' && Date.parse(b.end) > from && Date.parse(b.start) < to).forEach(b => {
        const st = findSt(b.sid);
        out.push({ kind: 'private', start: b.start, end: b.end, title: st ? st.name : 'תלמיד', sub: st ? `שיעור ${Math.min((st.done || 0) + 1, (SYL[st.track] || []).length)} · ${(SYL[st.track] || [])[Math.min(st.done || 0, (SYL[st.track] || []).length - 1)]?.t || ''}` : '', phone: st ? st.phone : '', note: b.note || '' });
      });
      Object.entries(db.groupSched).forEach(([g, list]) => list.filter(x => x.tid === tid).forEach(x => {
        for (let k = -1; k <= 21; k++) {
          const L = GCAL.local(Date.now() + k * 864e5); if (L.wd !== x.wd) continue;
          const a = GCAL.zoned(L.date, x.start), e = GCAL.zoned(L.date, x.end);
          if (e < from || a > to) continue;
          const sts = db.students.filter(s => s.group === g && s.active !== false);
          const lessonN = sts.length ? Math.min(...sts.map(s => s.done || 0)) : 0, syl = sts[0] ? (SYL[sts[0].track] || []) : [];
          out.push({ kind: 'group', start: new Date(a).toISOString(), end: new Date(e).toISOString(), title: g, sub: syl.length ? `שיעור ${Math.min(lessonN + 1, syl.length)} · ${syl[Math.min(lessonN, syl.length - 1)].t}` : '', students: sts.map(s => s.name) });
        }
      }));
      out.sort((a, b) => a.start.localeCompare(b.start));
      return send(res, 200, { name: S.t.name, lessons: out, vapid: db.vapid.pub });
    }
    return send(res, 404, { error: 'לא נמצא' });
  }
  /* --- תלמיד --- */
  if (S.role === 'st') {
    const st = S.st;
    touch(st.id);
    if (p === '/api/ping' && M === 'POST') {
      const b = await readJSON(req), v = clean(b.v, 20);
      if (b.off) { delete LIVE[st.id]; return send(res, 200, { ok: true }); }
      const L = LIVE[st.id], prev = L && L.v; touch(st.id, v);
      if (v && v !== prev && VIEWN[v]) act(st.id, '👀 ' + VIEWN[v], 'v');
      return send(res, 200, { ok: true });
    }
    {
      let lbl = null;
      if (M === 'POST') {
        if (p === '/api/practice') lbl = '🎚️ סימון "התאמנתי היום"';
        else if (p === '/api/homework') lbl = '📹 העלאת סרטון שיעורי בית';
        else if (p === '/api/mix') lbl = '🎧 העלאת מיקס';
        else if (p === '/api/chat') lbl = '💬 הודעה בצ׳אט הכיתה';
        else if (p === '/api/book') lbl = '📅 בקשה לשיעור פרטי';
        else if (/^\/api\/book\/\d+\/change$/.test(p)) lbl = '📅 בקשה לשנות שיעור';
        else if (/^\/api\/book\/\d+\/cancel$/.test(p)) lbl = '❌ ביטול שיעור';
        else if (/^\/api\/book\/\d+\/reply$/.test(p)) lbl = '💬 תשובה על בקשת שיעור';
        else if (p === '/api/claim') { const ty = new URL(req.url, 'http://x').searchParams.get('type'); lbl = '⭐ שליחה לאישור נקודות: ' + ({ story: 'סטורי', review: 'ביקורת בגוגל', referral: 'חבר שנרשם' }[ty] || ''); }
        else if (p === '/api/reward') lbl = '🎁 בקשת פרס';
        else if (p === '/api/avatar') lbl = '📷 תמונת פרופיל חדשה';
        else if (/^\/api\/agreement\/\d+\/sign$/.test(p)) lbl = '✍️ חתימה על הסכם הלימודים';
        else if (p === '/api/intro') lbl = '📖 התקדמות בהקדמה לקורס';
        else if (p === '/api/quiz') lbl = '❓ תשובה בחידון של שיעור';
        else if (/^\/api\/events\/\d+/.test(p)) lbl = '🎤 בקשה להצטרף לאירוע';
        else if (p === '/api/lb-hide') lbl = '🙈 שינוי הסתרת שם בטבלה';
      }
      if (lbl) res.on('finish', () => { if (res.statusCode < 300) act(st.id, lbl); });
    }
    if (p === '/api/me' && M === 'GET') return send(res, 200, studentView(st));
    if ((m = p.match(/^\/api\/agreement\/(\d+)\/sign$/)) && M === 'POST') {
      const a = db.agreements.find(x => x.id === m[1] && x.sid === st.id);
      if (!a || a.status !== 'sent') return send(res, 400, { error: 'ההסכם לא זמין לחתימה' });
      const b = await readJSON(req, 600000);
      const name = clean(b.name, 80), idNum = String(b.idNum || '').replace(/\D/g, ''), address = clean(b.address, 160);
      if (name.split(/\s+/).length < 2) return send(res, 400, { error: 'צריך שם מלא (פרטי ומשפחה)' });
      if (!validIsraeliId(idNum)) return send(res, 400, { error: 'מספר תעודת הזהות לא תקין' });
      if (address.length < 6) return send(res, 400, { error: 'צריך כתובת מגורים מלאה' });
      if (!b.agree) return send(res, 400, { error: 'צריך לאשר שקראת והסכמת לתנאים' });
      if (!/^data:image\/png;base64,[A-Za-z0-9+/=]+$/.test(b.sig || '') || b.sig.length < 2000 || b.sig.length > 500000) return send(res, 400, { error: 'צריך לחתום בתיבת החתימה' });
      a.signer = { name, idNum: idNum.padStart(9, '0'), address, phone: st.phone };
      a.sig = b.sig; a.photoConsent = !!b.photoConsent; a.status = 'signed'; a.signedAt = now();
      a.signIp = ip; a.signUa = clean(req.headers['user-agent'], 200);
      a.hash = crypto.createHash('sha256').update(JSON.stringify({ doc: a.doc, price: a.price, signer: a.signer, sig: a.sig, signedAt: a.signedAt })).digest('hex');
      save();
      toAdmins({ title: `📝 ${st.name} חתם/ה על הסכם הלימודים`, body: `${a.trackName} · ₪${Number(a.price).toLocaleString('he-IL')}`, url: '/admin#st' });
      return send(res, 200, studentView(st));
    }
    if (p === '/api/claim' && M === 'POST') {
      const type = ['story', 'review', 'referral'].includes(q.get('type')) ? q.get('type') : '';
      if (!type) return send(res, 400, { error: 'סוג לא תקין' });
      if (db.claims.filter(c => c.sid === st.id && c.status === 'pending').length >= 5) return send(res, 400, { error: 'יש לך כבר 5 בקשות שממתינות לאישור' });
      if (type === 'review' && db.claims.some(c => c.sid === st.id && c.type === 'review' && c.status !== 'rejected')) return send(res, 400, { error: 'כבר שלחת ביקורת בגוגל' });
      let fid = '', text = clean(decodeURIComponent(req.headers['x-text'] || ''), 120);
      if (type === 'referral') { if (text.length < 2) return send(res, 400, { error: 'צריך את שם החבר/ה שנרשם/ה' }); req.resume(); }
      else {
        const name = clean(decodeURIComponent(req.headers['x-name'] || 'img.jpg'), 80);
        const ext = ['.jpg', '.jpeg', '.png', '.webp', '.heic'].includes(path.extname(name).toLowerCase()) ? path.extname(name).toLowerCase() : '.jpg';
        try { fid = (await saveUpload(req, 12, ext)).fid; } catch (e) { return send(res, 413, { error: 'התמונה גדולה מדי' }); }
      }
      db.claims.push({ id: id(), sid: st.id, type, fid, text, status: 'pending', at: now() }); save();
      const lbl = { story: 'סטורי של האקדמיה 📲', review: 'ביקורת בגוגל ⭐', referral: `חבר שנרשם: ${text} 🤝` }[type];
      toAdmins({ title: `${st.name} שלח/ה לאישור נקודות`, body: lbl, url: '/admin#mx' });
      return send(res, 200, studentView(st));
    }
    if (p === '/api/avatar' && M === 'POST') {
      try {
        const { fid } = await saveUpload(req, 4, '.jpg');
        if (st.avatar) fs.unlink(path.join(FILES, st.avatar), () => { });
        st.avatar = fid; save(); return send(res, 200, studentView(st));
      } catch (e) { return send(res, 413, { error: 'התמונה גדולה מדי' }); }
    }
    if (p === '/api/dm/unread' && M === 'GET') return send(res, 200, { n: db.dm.filter(x => x.sid === st.id && !x.readSt).length });
    if (p === '/api/dm' && M === 'GET') {
      const L = db.dm.filter(x => x.sid === st.id); let ch = false;
      L.forEach(x => { if (!x.readSt) { x.readSt = true; ch = true; } }); if (ch) save();
      return send(res, 200, { msgs: L.slice(-300).map(dmView) });
    }
    if (p === '/api/dm' && M === 'POST') {
      const b = await readJSON(req), t = clean(b.text, 2000); if (!t) return send(res, 400, { error: 'הודעה ריקה' });
      const recent = db.dm.filter(x => x.sid === st.id && x.from === 'st' && Date.now() - Date.parse(x.at) < 60e3).length; if (recent >= 8) return send(res, 429, { error: 'רגע, יותר מדי הודעות בדקה' });
      dmAdd(st.id, 'st', t); act(st.id, '✉️ הודעה להנהלה');
      toAdmins({ title: `✉️ ${st.name}`, body: t.slice(0, 140), url: '/admin#dm-' + st.id, tag: 'dm' + st.id });
      return send(res, 200, { ok: true });
    }
    if (p === '/api/game' && M === 'GET') {
      const gs = gameState(st), q = new URL(req.url, 'http://x').searchParams;
      if (q.get('practice')) { const tr = GAME.TRACKS[crypto.randomInt(GAME.TRACKS.length)]; return send(res, 200, { state: gs, track: gameTrack(tr, st), practice: true }); }
      const left = GAME.TRACKS.filter(t => !(st.game || {})[t.id]);
      if (!left.length) return send(res, 200, { state: gs, track: null, done: true });
      if (gs.todayPts >= gs.dayMax) return send(res, 200, { state: gs, track: null, capped: true });
      const skip = +q.get('skip') || 0, pool = left.length > 1 ? left.filter(t => t.id !== skip) : left;
      return send(res, 200, { state: gs, track: gameTrack(pool[crypto.randomInt(pool.length)], st) });
    }
    if (p === '/api/game/key' && M === 'GET') {
      const ks = keyState(st), q = new URL(req.url, 'http://x').searchParams;
      if (q.get('practice')) return send(res, 200, { state: ks, round: keyRound(GAME.ROUNDS[crypto.randomInt(GAME.ROUNDS.length)]), practice: true });
      const left = GAME.ROUNDS.filter(r => !(st.gkey || {})[r.id]);
      if (!left.length) return send(res, 200, { state: ks, round: null, done: true });
      if (ks.todayPts >= ks.dayMax) return send(res, 200, { state: ks, round: null, capped: true });
      const skip = +q.get('skip') || 0, pool = left.length > 1 ? left.filter(r => r.id !== skip) : left;
      return send(res, 200, { state: ks, round: keyRound(pool[crypto.randomInt(pool.length)]) });
    }
    if (p === '/api/game/key/answer' && M === 'POST') {
      const b = await readJSON(req), r = GAME.ROUNDS.find(x => x.id === +b.id); if (!r) return send(res, 400, { error: 'סבב לא קיים' });
      const pr = !!b.practice, ok = +b.idx === r.good;
      if (!pr) {
        st.gkey = st.gkey || {}; if (st.gkey[r.id]) return send(res, 400, { error: 'כבר ענית על הסבב הזה' });
        const ks = keyState(st); if (ks.todayPts >= ks.dayMax) return send(res, 400, { error: 'הגעת למקסימום הנקודות להיום מהמשחק' });
        st.gkey[r.id] = { ok, pts: ok ? PTS.key : 0, at: now() }; save();
        act(st.id, `🎹 סולמות: ${ok ? '✓ נכון' : '✗ טעות'} (סבב ${r.id})${ok ? ' +' + PTS.key : ''}`);
      }
      return send(res, 200, { ok, good: r.good, why: r.why, me: pr ? undefined : studentView(st) });
    }
    if (p === '/api/game/beat' && M === 'GET') return send(res, 200, { missions: GAME.BEATS, state: beatState(st) });
    if (p === '/api/game/beat' && M === 'POST') {
      const b = await readJSON(req), ms = GAME.BEATS.find(x => x.id === b.id); if (!ms) return send(res, 400, { error: 'משימה לא קיימת' });
      const pat = {}; for (const r of ['k', 's', 'c', 'h', 'o', 'b']) pat[r] = Array.from({ length: 16 }, (_, i) => !!(b.pat && Array.isArray(b.pat[r]) && b.pat[r][i]));
      if (!ms.rules.every(x => GAME.ruleOk(pat, x))) return send(res, 400, { error: 'הביט עוד לא עומד בכל הכללים' });
      st.gbeat = st.gbeat || {}; let pts = 0;
      if (!st.gbeat[ms.id]) { pts = ms.pts; st.gbeat[ms.id] = { pts, at: now(), pat }; save(); }
      act(st.id, `🥁 הרכב ביט: השלמת המשימה "${ms.name}"${pts ? ' +' + pts : ''}`);
      return send(res, 200, { ok: true, pts, me: studentView(st) });
    }
    if (p === '/api/game/answer' && M === 'POST') {
      const b = await readJSON(req), tr = GAME.TRACKS.find(t => t.id === +b.id); if (!tr) return send(res, 400, { error: 'רצועה לא קיימת' });
      st.game = st.game || {};
      if (st.game[tr.id]) return send(res, 400, { error: 'כבר ענית על הרצועה הזאת' });
      const gs = gameState(st); if (gs.todayPts >= gs.dayMax) return send(res, 400, { error: 'הגעת למקסימום הנקודות להיום מהמשחק' });
      const ok = Math.round(+b.bpm) === tr.bpm, manual = !!b.manual, pts = ok ? Math.min(manual ? PTS.gameManual : PTS.game, gs.dayMax - gs.todayPts) : 0;
      st.game[tr.id] = { ok, pts, manual, at: now() }; save();
      act(st.id, `🎯 כמה BPM? ${ok ? '✓ נכון' : '✗ טעות'} (${manual ? 'הקליד/ה' : 'בחר/ה'} ${Math.round(+b.bpm)}, התשובה ${tr.bpm})${pts ? ' +' + pts : ''}`);
      return send(res, 200, { ok, pts, bpm: tr.bpm, styleName: GAME.STYLES[tr.style].name, me: studentView(st) });
    }
    if (p === '/api/lb-hide' && M === 'POST') { const b = await readJSON(req); st.lbHide = !!b.hide; save(); return send(res, 200, studentView(st)); }
    if (p === '/api/reward' && M === 'POST') {
      const b = await readJSON(req); const r = REWARDS.find(x => x.tier === +b.tier);
      if (!r) return send(res, 400, { error: 'פרס לא קיים' });
      if (pointsOf(st).total < r.tier) return send(res, 400, { error: 'עוד לא הגעת לניקוד הזה' });
      if (db.rewardClaims.some(c => c.sid === st.id && c.tier === r.tier)) return send(res, 400, { error: 'כבר ביקשת את הפרס הזה' });
      db.rewardClaims.push({ id: id(), sid: st.id, tier: r.tier, status: 'requested', at: now() }); save();
      toAdmins({ title: `🎁 ${st.name} הגיע/ה ל־${r.tier} נקודות!`, body: `מבקש/ת לממש: ${r.name}`, url: '/admin#mx' });
      return send(res, 200, studentView(st));
    }
    if (p === '/api/intro' && M === 'POST') { if (!st.introDone) { st.introDone = now(); save(); } return send(res, 200, studentView(st)); }
    if (p === '/api/practice' && M === 'POST') {
      const k = dayKey(new Date());
      st.practice = st.practice || [];
      if (!st.practice.includes(k)) st.practice.push(k);
      save(); return send(res, 200, studentView(st));
    }
    if (p === '/api/quiz' && M === 'POST') {
      const b = await readJSON(req);
      const i = +b.lesson, syl = SYL[st.track] || SYL.group;
      if (!(i >= 0 && i < (st.done || 0) && syl[i] && syl[i].q)) return send(res, 400, { error: 'לא זמין' });
      st.quiz = st.quiz || {};
      if (st.quiz[i] === undefined) st.quiz[i] = +b.answer;
      save(); return send(res, 200, studentView(st));
    }
    if (p === '/api/book/slots' && M === 'GET') {
      if (st.track !== 'private') return send(res, 403, { error: 'קביעת שיעורים פתוחה למסלול הפרטי' });
      const chId = clean(q.get('change'), 12);
      if (chId) {
        const bk = db.bookings.find(x => x.id === chId && x.sid === st.id && x.status === 'approved' && Date.parse(x.end) > Date.now());
        if (!bk) return send(res, 400, { error: 'השיעור לא נמצא' });
        const r = await studentSlots(st, bk.id); r.days.forEach(d => d.slots = d.slots.filter(x => x !== bk.start)); return send(res, 200, r);
      }
      if (bookBlock(st)) return send(res, 200, { days: [], gcalOk: true, blocked: bookBlock(st) });
      return send(res, 200, await studentSlots(st));
    }
    if (p === '/api/book' && M === 'POST') {
      if (st.track !== 'private') return send(res, 403, { error: 'קביעת שיעורים פתוחה למסלול הפרטי' });
      const blk = bookBlock(st);
      if (blk) return send(res, 400, { error: blk === 'pending' ? 'כבר שלחת בקשה. נחכה לאישור שלנו' : 'אפשר לקבוע את השיעור הבא אחרי שהשיעור הקרוב שלך יסתיים' });
      const b = await readJSON(req);
      const start = Date.parse(b.start);
      if (!start) return send(res, 400, { error: 'מועד לא תקין' });
      const { days } = await studentSlots(st);
      if (!days.some(d => d.slots.includes(new Date(start).toISOString()))) return send(res, 409, { error: 'המועד הזה לא פנוי, או שכבר יש לך שיעור באותו שבוע' });
      const bk = { id: id(), sid: st.id, tid: '', start: new Date(start).toISOString(), end: new Date(start + LESSON_MIN * 60e3).toISOString(), status: 'pending', note: clean(b.note, 300), at: now() };
      db.bookings.push(bk); save();
      toAdmins({ title: `📅 ${st.name} מבקש/ת לקבוע שיעור פרטי`, body: `${whenText(start, start + LESSON_MIN * 60e3)} · לאישור ושיבוץ מורה`.replace(/[\u2066\u2069]/g, ''), url: '/admin#ls' });
      return send(res, 200, studentView(st));
    }
    if ((m = p.match(/^\/api\/events\/(\d+)\/join$/)) && M === 'POST') {
      const ev = db.events.find(x => x.id === m[1] && evAt(x) > Date.now());
      if (!ev) return send(res, 404, { error: 'האירוע לא נמצא' });
      if (ev.kind !== 'gig') return send(res, 400, { error: 'זה אירוע לידיעה בלבד' });
      const syl = SYL[st.track] || SYL.group;
      if ((st.done || 0) < syl.length) return send(res, 403, { error: 'הצטרפות לאירועים פתוחה לבוגרים שסיימו את הקורס בהצלחה' });
      const b = await readJSON(req);
      ev.requests = ev.requests || [];
      const ex = ev.requests.find(r => r.sid === st.id);
      if (b.cancel) { if (ex && ex.status === 'pending') ev.requests = ev.requests.filter(r => r !== ex); save(); return send(res, 200, studentView(st)); }
      if (ex) return send(res, 400, { error: 'כבר שלחת בקשה לאירוע הזה' });
      ev.requests.push({ sid: st.id, status: 'pending', at: now() }); save();
      toAdmins({ title: `🎉 ${st.name} רוצה להצטרף לאירוע`, body: ev.title, url: '/admin#ms' });
      return send(res, 200, studentView(st));
    }
    if ((m = p.match(/^\/api\/book\/(\d+)\/change$/)) && M === 'POST') {
      const bk = db.bookings.find(x => x.id === m[1] && x.sid === st.id && x.status === 'approved' && Date.parse(x.end) > Date.now());
      if (!bk) return send(res, 400, { error: 'השיעור לא נמצא' });
      const b = await readJSON(req);
      if (b.cancel) { if (bk.change) { bk.change = null; save(); } return send(res, 200, studentView(st)); }
      if (Date.parse(bk.start) - Date.now() < LEAD_H * 3600e3) return send(res, 400, { error: 'פחות מ־12 שעות לפני השיעור אפשר לשנות רק בוואטסאפ' });
      const start = Date.parse(b.start); if (!start) return send(res, 400, { error: 'מועד לא תקין' });
      const { days } = await studentSlots(st, bk.id);
      if (!days.some(d => d.slots.includes(new Date(start).toISOString()))) return send(res, 409, { error: 'המועד הזה לא פנוי, או שכבר יש לך שיעור באותו שבוע' });
      bk.change = { start: new Date(start).toISOString(), end: new Date(start + LESSON_MIN * 60e3).toISOString(), at: now() }; save();
      toAdmins({ title: `🔁 ${st.name} מבקש/ת לשנות מועד`, body: `מ${whenText(Date.parse(bk.start), Date.parse(bk.end))} ל${whenText(start, start + LESSON_MIN * 60e3)}`.replace(/[\u2066\u2069]/g, ''), url: '/admin#ls' });
      return send(res, 200, studentView(st));
    }
    if ((m = p.match(/^\/api\/book\/(\d+)\/reply$/)) && M === 'POST') {
      const bk = db.bookings.find(x => x.id === m[1] && x.sid === st.id && x.status !== 'cancelled');
      if (!bk) return send(res, 404, { error: 'לא נמצא' });
      const b = await readJSON(req); const t = clean(b.text, 500); if (!t) return send(res, 400, { error: 'הודעה ריקה' });
      bk.replies = bk.replies || []; if (bk.replies.length >= 50) return send(res, 400, { error: 'יותר מדי הודעות. כתבו לנו בוואטסאפ' });
      bk.replies.push({ by: 'st', text: t, at: now() }); save();
      toAdmins({ title: `💬 ${st.name} הגיב/ה על בקשת השיעור`, body: t.slice(0, 120), url: '/admin#ls' });
      return send(res, 200, studentView(st));
    }
    if ((m = p.match(/^\/api\/book\/(\d+)\/cancel$/)) && M === 'POST') {
      const bk = db.bookings.find(x => x.id === m[1] && x.sid === st.id);
      if (!bk || bk.status !== 'pending') return send(res, 400, { error: 'אפשר לבטל רק בקשה שעוד לא אושרה. לביטול שיעור מאושר כתוב לנו בוואטסאפ' });
      bk.status = 'cancelled'; save();
      toAdmins({ title: `${st.name} ביטל/ה בקשה לשיעור`, body: whenText(Date.parse(bk.start), Date.parse(bk.end)).replace(/[\u2066\u2069]/g, ''), url: '/admin#ls' });
      return send(res, 200, studentView(st));
    }
    if (p === '/api/chat' && M === 'GET') {
      if (!st.group) return send(res, 200, { group: '', mates: [], msgs: [] });
      const mates = db.students.filter(x => x.group === st.group && x.active !== false).map(x => ({ id: x.id, name: x.name, me: x.id === st.id }));
      return send(res, 200, { group: st.group, mates, msgs: chatView(st.group, st.id, +q.get('after') || 0) });
    }
    if (p === '/api/chat' && M === 'POST') {
      if (!st.group) return send(res, 400, { error: 'אין לך כיתה' });
      if (Date.now() - (lastChat[st.id] || 0) < 1500) return send(res, 429, { error: 'לאט לאט 🙂' });
      const b = await readJSON(req); const t = clean(b.text, 600); if (!t) return send(res, 400, { error: 'הודעה ריקה' });
      lastChat[st.id] = Date.now();
      db.chat.push({ id: id(), group: st.group, sid: st.id, text: t, at: now() });
      if (db.chat.length > 20000) db.chat = db.chat.slice(-15000);
      save(); return send(res, 200, { ok: true });
    }
    if ((m = p.match(/^\/api\/chat\/(\d+)$/)) && M === 'DELETE') {
      db.chat = db.chat.filter(c => !(c.id === m[1] && c.sid === st.id)); save(); return send(res, 200, { ok: true });
    }
    if (p === '/api/homework' && M === 'POST') {
      const i = +q.get('lesson');
      if (!(i >= 0 && i < (st.done || 0))) return send(res, 400, { error: 'אפשר להגיש רק לשיעור שהושלם' });
      if (db.homework.filter(h => h.sid === st.id && h.lesson === i).length >= 5) return send(res, 400, { error: 'הגעת למקסימום 5 הגשות לשיעור הזה' });
      const name = clean(decodeURIComponent(req.headers['x-name'] || 'video.mp4'), 90);
      const ext = HW_EXT.includes(path.extname(name).toLowerCase()) ? path.extname(name).toLowerCase() : '.mp4';
      try {
        const { fid, size } = await saveUpload(req, 300, ext);
        db.homework.push({ id: id(), sid: st.id, lesson: i, fid, size, at: now(), grade: null, feedback: '' });
        save(); return send(res, 200, studentView(st));
      } catch (e) { return send(res, 413, { error: 'הסרטון גדול מדי (עד 300MB). אפשר לצלם קצר יותר' }); }
    }
    if (p === '/api/mix' && M === 'POST') {
      if (db.mixes.filter(m => m.sid === st.id).length >= 30) return send(res, 400, { error: 'הגעת למקסימום 30 מיקסים' });
      const name = clean(decodeURIComponent(req.headers['x-name'] || 'מיקס'), 60);
      try {
        const up = await saveUpload(req, 150, extOf(name, ['.mp3', '.wav', '.m4a', '.aac', '.aif', '.aiff', '.flac'], '.mp3'));
        const fid = fixAudioExt(up.fid), size = up.size;
        db.mixes.push({ id: id(), sid: st.id, name: name.replace(/\.[^.]+$/, ''), fid, size, at: now(), comments: [] });
        save(); return send(res, 200, studentView(st));
      } catch (e) { return send(res, 413, { error: 'הקובץ גדול מדי (עד 150MB)' }); }
    }
    return send(res, 404, { error: 'לא נמצא' });
  }

  /* --- מנהל --- */
  if (p === '/api/admin/cal' && M === 'GET') {
    const f = q.get('from'), t = q.get('to');
    if (!/^\d{4}-\d{2}-\d{2}$/.test(f || '') || !/^\d{4}-\d{2}-\d{2}$/.test(t || '')) return send(res, 400, { error: 'תאריכים לא תקינים' });
    const from = GCAL.zoned(f, '00:00'), to = GCAL.zoned(t, '23:59') + 60e3;
    if (to - from > 62 * 864e5) return send(res, 400, { error: 'טווח ארוך מדי' });
    const lessons = lessonsBetween(from, to);
    const open = lessonsBetween(Date.now() - 14 * 864e5, Date.now()).filter(L => Date.parse(L.start) <= Date.now() && L.students.some(x => !x.att)).map(L => ({ key: L.key, start: L.start, title: L.title }));
    return send(res, 200, { lessons, open });
  }
  if (p === '/api/admin/att' && M === 'POST') {
    const b = await readJSON(req), key = String(b.key || ''), v = ['y', 'n', ''].includes(b.v) ? b.v : null;
    if (v === null) return send(res, 400, { error: 'ערך לא תקין' });
    let L = null;
    if (key.startsWith('b:')) { const bk = db.bookings.find(x => 'b:' + x.id === key && x.status === 'approved'); if (bk) L = lessonsBetween(Date.parse(bk.start) - 1, Date.parse(bk.end) + 1).find(x => x.key === key); }
    else if (key.startsWith('g:')) { const d = key.split(':')[2]; L = lessonsBetween(GCAL.zoned(d, '00:00'), GCAL.zoned(d, '23:59') + 60e3).find(x => x.key === key); }
    if (!L) return send(res, 404, { error: 'השיעור לא נמצא' });
    const ids = b.all ? L.students.map(x => x.sid) : [String(b.sid)];
    if (!ids.every(x => L.students.some(y => y.sid === x))) return send(res, 400, { error: 'התלמיד לא שייך לשיעור' });
    ids.forEach(sid => markAtt(L, sid, v)); save();
    return send(res, 200, { ok: true });
  }
  if (p === '/api/admin/book-direct' && M === 'POST') {
    const b = await readJSON(req), st = findSt(b.sid);
    if (!st) return send(res, 400, { error: 'צריך לבחור תלמיד' });
    if (!/^\d{4}-\d{2}-\d{2}$/.test(b.date || '') || !/^([01]\d|2[0-3]):[0-5]\d$/.test(b.time || '')) return send(res, 400, { error: 'צריך תאריך ושעה' });
    const dur = Math.min(Math.max(+b.dur || LESSON_MIN, 30), 300), a = GCAL.zoned(b.date, b.time), e = a + dur * 60e3;
    const tid = db.teachers.some(t => t.id === b.tid) ? b.tid : '';
    const bk = { id: id(), sid: st.id, start: new Date(a).toISOString(), end: new Date(e).toISOString(), status: 'approved', tid, note: clean(b.note, 300), at: now(), decidedAt: now(), byAdmin: true };
    if (GCAL.enabled()) { try { const ev = await GCAL.insert({ summary: `שיעור פרטי · ${st.name}${tid ? ' · ' + tName(tid) : ''}`, description: `תלמיד: ${st.name} ${st.phone}${tid ? '\nמורה: ' + tName(tid) : ''}${bk.note ? '\nהערה: ' + bk.note : ''}\nנקבע על ידי המנהל`, location: 'בן יהודה 34, מגדל העיר, ירושלים', start: { dateTime: bk.start, timeZone: GCAL.TZ }, end: { dateTime: bk.end, timeZone: GCAL.TZ } }); bk.gEventId = ev.id; } catch (er) { console.error('gcal', er.message); } }
    db.bookings.push(bk); const when = whenText(a, e); st.nextLesson = when; save();
    if (b.notify !== false) toStudentBk(st.id, { title: 'נקבע לך שיעור 🎧', body: `${when} · בן יהודה 34, מגדל העיר`, url: '/area#bk' });
    if (tid) toTeacher(tid, { title: 'שיעור חדש ביומן שלך', body: `${st.name} · ${when}`, url: '/teacher' });
    return send(res, 200, { ok: true, id: bk.id });
  }
  if ((m = p.match(/^\/api\/admin\/student\/(\d+)\/history$/)) && M === 'GET') {
    const st = findSt(m[1]); if (!st) return send(res, 404, { error: 'לא נמצא' });
    const h = historyOf(st), past = h.filter(x => Date.parse(x.start) <= Date.now());
    return send(res, 200, { history: h, came: past.filter(x => x.att === 'y').length, missed: past.filter(x => x.att === 'n').length, unmarked: past.filter(x => !x.att).length, payments: db.payments.filter(x => x.sid === st.id).map(paymentView).sort((a, b) => a.due.localeCompare(b.due)) });
  }
  if (p === '/api/admin/payment' && M === 'POST') {
    const b = await readJSON(req), st = findSt(b.sid), amount = Math.round(+b.amount);
    if (!st) return send(res, 400, { error: 'צריך לבחור תלמיד' });
    if (!(amount > 0 && amount < 1e6)) return send(res, 400, { error: 'צריך סכום' });
    if (!/^\d{4}-\d{2}-\d{2}$/.test(b.due || '')) return send(res, 400, { error: 'צריך תאריך' });
    db.payments.push({ id: id(), sid: st.id, amount, due: b.due, note: clean(b.note, 120), paid: false, at: now(), rem: {} }); save();
    return send(res, 200, { ok: true });
  }
  if ((m = p.match(/^\/api\/admin\/payment\/(\d+)$/)) && (M === 'PUT' || M === 'DELETE')) {
    const pm = db.payments.find(x => x.id === m[1]); if (!pm) return send(res, 404, { error: 'לא נמצא' });
    if (M === 'DELETE') db.payments = db.payments.filter(x => x !== pm);
    else { const b = await readJSON(req); pm.paid = !!b.paid; pm.paidAt = pm.paid ? now() : ''; }
    save(); return send(res, 200, { ok: true });
  }
  if (p === '/api/admin/dm' && M === 'GET') {
    const by = {}; for (const x of db.dm) { const T = by[x.sid] = by[x.sid] || { sid: x.sid, unread: 0, last: null }; if (x.from === 'st' && !x.readAdm) T.unread++; T.last = x; }
    return send(res, 200, { threads: Object.values(by).filter(T => findSt(T.sid)).map(T => ({ sid: T.sid, name: findSt(T.sid).name, unread: T.unread, last: dmView(T.last) })).sort((a, b) => b.last.at.localeCompare(a.last.at)) });
  }
  if ((m = p.match(/^\/api\/admin\/dm\/(\d+)$/))) {
    const st = findSt(m[1]); if (!st) return send(res, 404, { error: 'לא נמצא' });
    if (M === 'GET') { const L = db.dm.filter(x => x.sid === st.id); let ch = false; L.forEach(x => { if (!x.readAdm) { x.readAdm = true; ch = true; } }); if (ch) save(); return send(res, 200, { msgs: L.slice(-300).map(dmView) }); }
    if (M === 'POST') {
      const b = await readJSON(req), t = clean(b.text, 2000); if (!t) return send(res, 400, { error: 'הודעה ריקה' });
      const kind = b.kind === 'note' ? 'note' : 'msg'; dmAdd(st.id, 'admin', t, kind);
      toStudent(st.id, { title: kind === 'note' ? '📝 הערה חדשה מהמורה' : '✉️ הודעה מ־Export Music', body: t.slice(0, 140), url: '/area#dm' });
      return send(res, 200, { ok: true });
    }
  }
  if ((m = p.match(/^\/api\/admin\/dm-msg\/(\d+)$/)) && M === 'DELETE') { db.dm = db.dm.filter(x => !(x.id === m[1] && x.from !== 'st')); save(); return send(res, 200, { ok: true }); }
  if ((m = p.match(/^\/api\/admin\/gig-req\/(\d+)$/)) && (M === 'PUT' || M === 'DELETE')) {
    const r = db.gigReqs.find(x => x.id === m[1]); if (!r) return send(res, 404, { error: 'לא נמצא' });
    if (M === 'DELETE') db.gigReqs = db.gigReqs.filter(x => x !== r);
    else { const b = await readJSON(req); if (['new', 'handled'].includes(b.status)) r.status = b.status; if (b.eventId) r.eventId = String(b.eventId); }
    save(); return send(res, 200, { ok: true });
  }
  if (p === '/api/admin/live' && M === 'GET') {
    const sid = new URL(req.url, 'http://x').searchParams.get('sid');
    if (sid) return send(res, 200, { feed: db.activity.filter(a => a.sid === String(sid)).slice(-300).reverse(), online: !!(LIVE[sid] && Date.now() - LIVE[sid].at < ONLINE_MS) });
    return send(res, 200, liveView());
  }
  if (p === '/api/admin/state' && M === 'GET') {
    return send(res, 200, adminView());
  }
  if (p === '/api/admin/student' && M === 'POST') {
    const b = await readJSON(req);
    const name = clean(b.name, 60), phone = normPhone(b.phone);
    if (!name || phone.length < 9) return send(res, 400, { error: 'צריך שם וטלפון תקין' });
    if (db.students.some(s => s.phone === phone)) return send(res, 400, { error: 'כבר קיים תלמיד עם הטלפון הזה' });
    const track = SYL.names[b.track] ? b.track : 'group';
    const code = newCode(), salt = crypto.randomBytes(8).toString('hex');
    const st = { id: id(), name, phone, track, group: clean(b.group, 60), done: 0, salt, codeHash: hash(code, salt), created: now(), active: true, nextLesson: clean(b.nextLesson, 80) };
    let refBy = null;
    if (b.refCode) {
      refBy = db.students.find(x => x.refCode && x.refCode === clean(b.refCode, 12).toUpperCase());
      if (!refBy) return send(res, 400, { error: 'קוד החבר לא נמצא' });
      st.referredBy = refBy.id;
    }
    db.students.push(st);
    if (refBy) {
      db.claims.push({ id: id(), sid: refBy.id, type: 'referral', fid: '', text: name, status: 'approved', auto: true, at: now(), decidedAt: now() });
      toStudent(refBy.id, { title: `🎉 ${name.split(' ')[0]} נרשם/ה עם הקוד שלך!`, body: `+${PTS.referral} נקודות. תודה שהבאת חבר 🤝`, url: '/area#home' });
    }
    save();
    return send(res, 200, { ok: true, id: st.id, code, phone, refBy: refBy ? refBy.name : '' });
  }
  if ((m = p.match(/^\/api\/admin\/student\/(\d+)$/)) && M === 'PUT') {
    const st = findSt(m[1]); if (!st) return send(res, 404, { error: 'לא נמצא' });
    const b = await readJSON(req);
    if (b.name !== undefined) st.name = clean(b.name, 60) || st.name;
    if (b.phone !== undefined) { const ph = normPhone(b.phone); if (ph.length >= 9 && !db.students.some(s => s.phone === ph && s.id !== st.id)) st.phone = ph; }
    if (b.track !== undefined && SYL.names[b.track]) st.track = b.track;
    if (b.group !== undefined) st.group = clean(b.group, 60);
    if (b.nextLesson !== undefined) st.nextLesson = clean(b.nextLesson, 80);
    if (b.done !== undefined) st.done = Math.max(0, Math.min((SYL[st.track] || []).length, +b.done || 0));
    if (b.active !== undefined) { st.active = !!b.active; if (!st.active) for (const t in db.sessions) if (db.sessions[t].sid === st.id) delete db.sessions[t]; }
    let code;
    if (b.resetCode) { code = newCode(); st.salt = crypto.randomBytes(8).toString('hex'); st.codeHash = hash(code, st.salt); delete st.forgot; }
    save(); return send(res, 200, { ok: true, code, phone: st.phone });
  }
  if ((m = p.match(/^\/api\/admin\/student\/(\d+)$/)) && M === 'DELETE') {
    const st = findSt(m[1]); if (!st) return send(res, 404, { error: 'לא נמצא' });
    const b = await readJSON(req);
    if (clean(b.confirm, 60) !== st.name) return send(res, 400, { error: 'השם לאישור לא תואם' });
    const sid = st.id, files = [];
    const take = (arr, key) => { const out = []; for (const x of (db[key] || [])) { if (x.sid === sid) { if (x.fid) files.push(x.fid); if (x.sigFid) files.push(x.sigFid); out.push(x); } } db[key] = (db[key] || []).filter(x => x.sid !== sid); return out; };
    const bks = take(0, 'bookings');
    for (const bk of bks) if (bk.gEventId) { try { await GCAL.remove(bk.gEventId); } catch (e) { console.error(e.message); } }
    ['homework', 'mixes', 'claims', 'rewardClaims', 'notes', 'invoices', 'agreements', 'chat', 'pushSubs', 'activity', 'payments', 'dm'].forEach(k => take(0, k)); for (const k in db.att) { const A = db.att[k]; if (A.marks) delete A.marks[sid]; if (A.lesson) delete A.lesson[sid]; } delete LIVE[sid];
    if (st.avatar) files.push(st.avatar);
    for (const t in db.sessions) if (db.sessions[t].sid === sid && db.sessions[t].role === 'st') delete db.sessions[t];
    db.students.forEach(x => { if (x.referredBy === sid) delete x.referredBy; });
    db.students = db.students.filter(x => x !== st);
    files.filter(f => f && !String(f).startsWith('/')).forEach(f => fs.unlink(path.join(FILES, f), () => { }));
    save(); return send(res, 200, { ok: true });
  }
  if (p === '/api/admin/group' && M === 'POST') {
    const b = await readJSON(req); const g = clean(b.name, 60);
    if (g && !db.groups.includes(g)) db.groups.push(g);
    if (b.remove) { db.groups = db.groups.filter(x => x !== clean(b.remove, 60)); delete db.groupSched[clean(b.remove, 60)]; }
    if (b.sched && b.group && db.groups.includes(clean(b.group, 60))) {
      const okT = /^([01]\d|2[0-3]):[0-5]\d$/;
      db.groupSched[clean(b.group, 60)] = (Array.isArray(b.sched) ? b.sched : []).filter(x => x.wd >= 0 && x.wd <= 6 && okT.test(x.start) && okT.test(x.end) && x.start < x.end).slice(0, 4).map(x => { const prev = (db.groupSched[clean(b.group, 60)] || []).find(y => y.wd === +x.wd && y.start === x.start); return { wd: +x.wd, start: x.start, end: x.end, tid: db.teachers.some(t => t.id === x.tid) ? x.tid : '', since: prev && prev.since || now() }; });
    }
    save(); return send(res, 200, adminView());
  }
  if (p === '/api/admin/lesson-done' && M === 'POST') {
    const b = await readJSON(req);
    const lesson = +b.lesson; // 1-based
    let n = 0;
    (b.ids || []).forEach(sid => { const st = findSt(sid); if (st) { const tot = (SYL[st.track] || []).length; if ((st.done || 0) < lesson) { st.done = Math.min(tot, lesson); n++; } } });
    if (b.nextLesson !== undefined) (b.ids || []).forEach(sid => { const st = findSt(sid); if (st) st.nextLesson = clean(b.nextLesson, 80); });
    save(); return send(res, 200, { ok: true, n });
  }
  if (p === '/api/admin/note' && M === 'POST') {
    const b = await readJSON(req); const st = findSt(b.sid);
    const t = clean(b.text, 1000); if (!st || !t) return send(res, 400, { error: 'חסר תלמיד או טקסט' });
    db.notes.push({ id: id(), sid: st.id, text: t, internal: !!b.internal, lesson: st.done || 0, at: now() });
    save(); return send(res, 200, { ok: true });
  }
  if ((m = p.match(/^\/api\/admin\/note\/(\d+)$/)) && M === 'DELETE') {
    db.notes = db.notes.filter(n => n.id !== m[1]); save(); return send(res, 200, { ok: true });
  }
  if (p === '/api/admin/mix-comment' && M === 'POST') {
    const b = await readJSON(req); const mx = db.mixes.find(x => x.id === String(b.mid));
    const t = clean(b.text, 500); if (!mx || !t) return send(res, 400, { error: 'חסר טקסט' });
    mx.comments = mx.comments || []; mx.comments.push({ t: Math.max(0, Math.round(+b.t || 0)), text: t, at: now() });
    mx.comments.sort((a, c) => a.t - c.t); save(); return send(res, 200, { ok: true });
  }
  if (p === '/api/admin/invoice' && M === 'POST') {
    const st = findSt(q.get('sid')); if (!st) return send(res, 400, { error: 'חסר תלמיד' });
    const raw = decodeURIComponent(req.headers['x-name'] || 'מסמך'), name = clean(raw, 80).replace(/\.(pdf|jpe?g|png)$/i, '');
    const kind = ['קבלה', 'חשבונית', 'מסמך'].includes(decodeURIComponent(req.headers['x-kind'] || '')) ? decodeURIComponent(req.headers['x-kind']) : 'מסמך';
    try {
      const { fid } = await saveUpload(req, 10, extOf(raw, ['.pdf', '.jpg', '.jpeg', '.png'], '.pdf'));
      db.invoices.push({ id: id(), sid: st.id, name, kind, fid, at: now() }); save();
      toStudent(st.id, { title: `📄 ${kind} חדש${kind === 'קבלה' ? 'ה' : ''} באזור האישי`, body: name, url: '/area#me' });
      return send(res, 200, { ok: true });
    } catch (e) { return send(res, 413, { error: 'הקובץ גדול מדי (עד 10MB)' }); }
  }
  if ((m = p.match(/^\/api\/admin\/invoice\/(\d+)$/)) && M === 'DELETE') {
    const v = db.invoices.find(x => x.id === m[1]); if (v) { fs.unlink(path.join(FILES, v.fid), () => { }); db.invoices = db.invoices.filter(x => x !== v); save(); }
    return send(res, 200, { ok: true });
  }
  if (p === '/api/admin/remix' && M === 'POST') {
    let meta = {}; try { meta = JSON.parse(decodeURIComponent(req.headers['x-meta'] || '{}')); } catch (e) { }
    const name = clean(meta.name || 'Remix', 80);
    try {
      const up = await saveUpload(req, 60, extOf(meta.file, ['.mp3', '.wav', '.m4a', '.aac', '.aif', '.aiff', '.flac'], '.mp3'));
      const fid = fixAudioExt(up.fid), size = up.size;
      if (meta.newDrop || !db.drops.length) db.drops.push({ n: db.drops.length + 1, at: now() });
      const drop = db.drops.length;
      db.remixes.push({ id: id(), name: name.replace(/\.[^.]+$/, ''), artist: clean(meta.artist, 60), bpm: Math.round(+meta.bpm || 0) || null, genre: clean(meta.genre, 30), fid, size, drop, at: now() });
      save(); return send(res, 200, { ok: true, drop });
    } catch (e) { return send(res, 413, { error: 'הקובץ גדול מדי (עד 60MB)' }); }
  }
  if ((m = p.match(/^\/api\/admin\/remix\/(\d+)$/)) && M === 'DELETE') {
    const r = db.remixes.find(x => x.id === m[1]); if (r) { fs.unlink(path.join(FILES, r.fid), () => { }); db.remixes = db.remixes.filter(x => x !== r); save(); }
    return send(res, 200, { ok: true });
  }
  if ((m = p.match(/^\/api\/admin\/mix\/(\d+)$/)) && M === 'DELETE') {
    const r = db.mixes.find(x => x.id === m[1]); if (r) { fs.unlink(path.join(FILES, r.fid), () => { }); db.mixes = db.mixes.filter(x => x !== r); save(); }
    return send(res, 200, { ok: true });
  }
  if ((m = p.match(/^\/api\/admin\/book\/(\d+)\/reply$/)) && M === 'POST') {
    const bk = db.bookings.find(x => x.id === m[1]); if (!bk) return send(res, 404, { error: 'לא נמצא' });
    const b = await readJSON(req); const t = clean(b.text, 500); if (!t) return send(res, 400, { error: 'הודעה ריקה' });
    bk.replies = bk.replies || []; bk.replies.push({ by: 'admin', text: t, at: now() }); save();
    toStudent(bk.sid, { title: '💬 תגובה על בקשת השיעור שלך', body: t.slice(0, 140), url: '/area#dm' }); dmAdd(bk.sid, 'admin', t);
    return send(res, 200, { ok: true });
  }
  if ((m = p.match(/^\/api\/admin\/book\/(\d+)\/free$/)) && M === 'GET') {
    const bk = db.bookings.find(x => x.id === m[1]); if (!bk) return send(res, 404, { error: 'לא נמצא' });
    const useCh = q.get('change') === '1' && bk.change;
    const s0 = Date.parse(useCh ? bk.change.start : bk.start), e0 = Date.parse(useCh ? bk.change.end : bk.end);
    const { map, gcalOk } = await busyMap(s0 - 864e5, e0 + 864e5, bk.gEventId ? [bk.gEventId] : null);
    if (bk.tid && map[bk.tid]) map[bk.tid] = map[bk.tid].filter(([x, y]) => !(x === Date.parse(bk.start) && y === Date.parse(bk.end)));
    const free = freeTeachers(map, s0, e0).map(t => t.id);
    return send(res, 200, { gcalOk, current: bk.tid || '', teachers: db.teachers.filter(t => t.active).map(t => ({ id: t.id, name: t.name, free: free.includes(t.id) })) });
  }
  if ((m = p.match(/^\/api\/admin\/book\/(\d+)$/)) && M === 'POST') {
    const bk = db.bookings.find(x => x.id === m[1]); if (!bk) return send(res, 404, { error: 'לא נמצא' });
    const b = await readJSON(req); const st = findSt(bk.sid);
    const s0 = Date.parse(bk.start), e0 = Date.parse(bk.end), when = whenText(s0, e0);
    if (b.action === 'approve') {
      if (bk.status !== 'pending') return send(res, 400, { error: 'הבקשה כבר טופלה' });
      if (!db.teachers.some(t => t.id === b.tid)) return send(res, 400, { error: 'צריך לבחור מורה' });
      bk.tid = b.tid;
      if (GCAL.enabled()) {
        try {
          const ev = await GCAL.insert({ summary: `שיעור פרטי · ${st ? st.name : ''} · ${tName(bk.tid)}`, description: `תלמיד: ${st ? st.name + ' ' + st.phone : ''}\nמורה: ${tName(bk.tid)}${bk.note ? '\nהערה: ' + bk.note : ''}\nנקבע דרך האזור האישי של Export Music`, location: 'בן יהודה 34, מגדל העיר, ירושלים', start: { dateTime: bk.start, timeZone: GCAL.TZ }, end: { dateTime: bk.end, timeZone: GCAL.TZ } });
          bk.gEventId = ev.id;
        } catch (e) { return send(res, 502, { error: 'לא הצלחתי ליצור אירוע ביומן גוגל: ' + e.message }); }
      }
      bk.status = 'approved'; bk.decidedAt = now();
      const note0 = clean(b.note, 500); if (note0) { bk.replies = bk.replies || []; bk.replies.push({ by: 'admin', text: note0, at: now() }); }
      if (st) st.nextLesson = when;
      save();
      toStudentBk(bk.sid, { title: 'השיעור אושר! ✅', body: `${when}${note0 ? ' · ' + note0.slice(0, 100) : ' · בן יהודה 34, מגדל העיר'}`, url: '/area#bk' });
      toTeacher(bk.tid, { title: 'שיעור חדש ביומן שלך 🎧', body: `${when} · ${st ? st.name : ''}`, url: '/teacher' });
      return send(res, 200, { ok: true });
    }
    if (b.action === 'reassign') {
      if (bk.status !== 'approved') return send(res, 400, { error: 'אפשר להחליף מורה רק בשיעור מאושר' });
      if (!db.teachers.some(t => t.id === b.tid)) return send(res, 400, { error: 'צריך לבחור מורה' });
      const old = bk.tid; if (old === b.tid) return send(res, 200, { ok: true });
      if (GCAL.enabled()) {
        try {
          const ev = await GCAL.insert({ summary: `שיעור פרטי · ${st ? st.name : ''} · ${tName(b.tid)}`, description: `תלמיד: ${st ? st.name + ' ' + st.phone : ''}\nמורה: ${tName(b.tid)}${bk.note ? '\nהערה: ' + bk.note : ''}\nנקבע דרך האזור האישי של Export Music`, location: 'בן יהודה 34, מגדל העיר, ירושלים', start: { dateTime: bk.start, timeZone: GCAL.TZ }, end: { dateTime: bk.end, timeZone: GCAL.TZ } });
          if (bk.gEventId) { try { await GCAL.remove(bk.gEventId); } catch (e) { console.error(e.message); } }
          bk.gEventId = ev.id;
        } catch (e) { return send(res, 502, { error: 'לא הצלחתי לעדכן את יומן גוגל: ' + e.message }); }
      }
      bk.tid = b.tid; save();
      toTeacher(old, { title: 'שיעור הוסר מהיומן שלך', body: `${when} · ${st ? st.name : ''}`, url: '/teacher' });
      toTeacher(b.tid, { title: 'שיעור חדש ביומן שלך 🎧', body: `${when} · ${st ? st.name : ''}`, url: '/teacher' });
      return send(res, 200, { ok: true });
    }
    if (b.action === 'approve-change' || b.action === 'decline-change') {
      if (bk.status !== 'approved' || !bk.change) return send(res, 400, { error: 'אין בקשת שינוי' });
      const ns = Date.parse(bk.change.start), ne = Date.parse(bk.change.end), nwhen = whenText(ns, ne);
      if (b.action === 'decline-change') {
        bk.change = null; save();
        toStudentBk(bk.sid, { title: 'שינוי המועד לא אושר', body: `השיעור נשאר ב${when}${b.reason ? ' · ' + clean(b.reason, 200) : ''}`, url: '/area#bk' });
        return send(res, 200, { ok: true });
      }
      if (!db.teachers.some(t => t.id === b.tid)) return send(res, 400, { error: 'צריך לבחור מורה' });
      if (GCAL.enabled()) {
        try {
          const ev = await GCAL.insert({ summary: `שיעור פרטי · ${st ? st.name : ''} · ${tName(b.tid)}`, description: `תלמיד: ${st ? st.name + ' ' + st.phone : ''}\nמורה: ${tName(b.tid)}\nהועבר מ: ${when}\nנקבע דרך האזור האישי של Export Music`, location: 'בן יהודה 34, מגדל העיר, ירושלים', start: { dateTime: bk.change.start, timeZone: GCAL.TZ }, end: { dateTime: bk.change.end, timeZone: GCAL.TZ } });
          if (bk.gEventId) { try { await GCAL.remove(bk.gEventId); } catch (e) { console.error(e.message); } }
          bk.gEventId = ev.id;
        } catch (e) { return send(res, 502, { error: 'לא הצלחתי לעדכן את יומן גוגל: ' + e.message }); }
      }
      const oldT = bk.tid;
      bk.start = bk.change.start; bk.end = bk.change.end; bk.tid = b.tid; bk.change = null; bk.rem24 = false; bk.rem2 = false; bk.decidedAt = now();
      if (st) st.nextLesson = nwhen;
      save();
      toStudentBk(bk.sid, { title: 'המועד החדש אושר! 🔁', body: `${nwhen} · בן יהודה 34, מגדל העיר`, url: '/area#bk' });
      if (oldT && oldT !== b.tid) toTeacher(oldT, { title: 'שיעור הוסר מהיומן שלך', body: `${when} · ${st ? st.name : ''}`, url: '/teacher' });
      toTeacher(b.tid, { title: oldT === b.tid ? 'שיעור הועבר למועד חדש 🔁' : 'שיעור חדש ביומן שלך 🎧', body: `${nwhen} · ${st ? st.name : ''}`, url: '/teacher' });
      return send(res, 200, { ok: true });
    }
    if (b.action === 'decline' || b.action === 'cancel') {
      if (bk.gEventId) { try { await GCAL.remove(bk.gEventId); } catch (e) { return send(res, 502, { error: 'לא הצלחתי למחוק מיומן גוגל: ' + e.message }); } bk.gEventId = null; }
      const was = bk.status;
      bk.status = b.action === 'decline' && was === 'pending' ? 'declined' : 'cancelled';
      bk.reason = clean(b.reason, 300); bk.decidedAt = now();
      if (was === 'approved' && st && st.nextLesson === when) st.nextLesson = '';
      if (was === 'approved') toTeacher(bk.tid, { title: 'שיעור בוטל', body: `${when} · ${st ? st.name : ''}`, url: '/teacher' });
      save();
      toStudentBk(bk.sid, was === 'pending'
        ? { title: 'הבקשה לשיעור לא אושרה', body: `${when}${bk.reason ? ' · ' + bk.reason : ''}. אפשר לבחור מועד אחר`, url: '/area#bk' }
        : { title: 'השיעור בוטל', body: `${when}${bk.reason ? ' · ' + bk.reason : ''}`, url: '/area#bk' });
      return send(res, 200, { ok: true });
    }
    return send(res, 400, { error: 'פעולה לא מוכרת' });
  }
  if (p === '/api/admin/teachers' && M === 'PUT') {
    const b = await readJSON(req);
    if (!Array.isArray(b.teachers)) return send(res, 400, { error: 'נתונים לא תקינים' });
    const okT = /^([01]\d|2[0-3]):[0-5]\d$/;
    const prev = Object.fromEntries(db.teachers.map(t => [t.id, t]));
    db.teachers = b.teachers.slice(0, 20).map((t, i) => ({
      ...(prev[clean(t.id, 20)] ? { phone: prev[clean(t.id, 20)].phone, salt: prev[clean(t.id, 20)].salt, codeHash: prev[clean(t.id, 20)].codeHash, lastLogin: prev[clean(t.id, 20)].lastLogin } : {}),
      id: clean(t.id, 20) || 't' + Date.now() + i, name: clean(t.name, 40) || 'מורה', active: t.active !== false,
      hours: Object.fromEntries([0, 1, 2, 3, 4, 5, 6].map(d => [d, ((t.hours || {})[d] || []).filter(r => okT.test(r[0]) && okT.test(r[1]) && r[0] < r[1]).slice(0, 4).map(r => [r[0], r[1]])])),
    }));
    save(); return send(res, 200, { ok: true });
  }
  if (p === '/api/admin/event' && M === 'POST') {
    const b = await readJSON(req);
    const title = clean(b.title, 80), start = Date.parse(b.start);
    if (!title || !start) return send(res, 400, { error: 'צריך שם, תאריך ושעה' });
    const end = Date.parse(b.end) > start ? Date.parse(b.end) : start + 4 * 3600e3;
    const ev = { id: id(), kind: b.kind === 'info' ? 'info' : 'gig', title, start: new Date(start).toISOString(), end: new Date(end).toISOString(), place: clean(b.place, 100), desc: clean(b.desc, 800), need: Math.max(0, Math.min(50, +b.need || 0)), requests: [], at: now() };
    db.events.push(ev); save();
    if (b.notify !== false) {
      const L = GCAL.local(start);
      notify(x => x.role === 'st', { title: ev.kind === 'gig' ? `אירוע חדש: ${title} 🎉` : `${title} 🎉`, body: `${whenText(start, end)}${ev.place ? ' · ' + ev.place : ''}`, url: '/area#home' });
    }
    return send(res, 200, { ok: true });
  }
  if ((m = p.match(/^\/api\/admin\/event\/(\d+)$/)) && M === 'DELETE') {
    db.events = db.events.filter(x => x.id !== m[1]); save(); return send(res, 200, { ok: true });
  }
  if ((m = p.match(/^\/api\/admin\/event\/(\d+)\/req$/)) && M === 'POST') {
    const ev = db.events.find(x => x.id === m[1]); if (!ev) return send(res, 404, { error: 'לא נמצא' });
    const b = await readJSON(req); const r = (ev.requests || []).find(x => x.sid === String(b.sid));
    if (!r) return send(res, 404, { error: 'לא נמצא' });
    r.status = b.action === 'approve' ? 'approved' : 'declined'; r.decidedAt = now(); save();
    toStudent(r.sid, r.status === 'approved'
      ? { title: 'אתה בפנים! 🎧🔥', body: `אושרת לאירוע ${ev.title} · ${whenText(Date.parse(ev.start), Date.parse(ev.end))}`, url: '/area#home' }
      : { title: 'עדכון לגבי האירוע', body: `הפעם לא נמצא מקום ב${ev.title}. יהיו עוד!`, url: '/area#home' });
    return send(res, 200, { ok: true });
  }
  if ((m = p.match(/^\/api\/admin\/teacher\/([\w]+)\/code$/)) && M === 'POST') {
    const tc = db.teachers.find(t => t.id === m[1]); if (!tc) return send(res, 404, { error: 'לא נמצא' });
    const b = await readJSON(req); const ph = normPhone(b.phone);
    if (ph.length < 9) return send(res, 400, { error: 'צריך מספר טלפון תקין' });
    if (db.teachers.some(t => t.id !== tc.id && t.phone === ph)) return send(res, 400, { error: 'הטלפון כבר משויך למורה אחר' });
    const code = newCode(); tc.phone = ph; tc.salt = crypto.randomBytes(8).toString('hex'); tc.codeHash = hash(code, tc.salt);
    for (const k in db.sessions) if (db.sessions[k].role === 'teacher' && db.sessions[k].sid === tc.id) delete db.sessions[k];
    save(); return send(res, 200, { ok: true, code, phone: ph });
  }
  if ((m = p.match(/^\/api\/admin\/claim\/(\d+)$/)) && M === 'POST') {
    const c = db.claims.find(x => x.id === m[1]); if (!c) return send(res, 404, { error: 'לא נמצא' });
    const b = await readJSON(req); const st = findSt(c.sid);
    const before = st ? pointsOf(st).total : 0;
    c.status = b.action === 'approve' ? 'approved' : 'rejected'; c.decidedAt = now(); save();
    if (st) {
      const after = pointsOf(st).total, got = after - before;
      toStudent(st.id, c.status === 'approved' ? { title: got > 0 ? `+${got} נקודות! 🔥` : 'אושר ✓', body: `${{ story: 'הסטורי', review: 'הביקורת בגוגל', referral: 'ההמלצה על חבר' }[c.type]} אושר/ה. יש לך עכשיו ${after} נקודות`, url: '/area#me' } : { title: 'הבקשה לנקודות לא אושרה', body: clean(b.reason, 120) || 'אפשר לשלוח שוב', url: '/area#me' });
    }
    return send(res, 200, { ok: true });
  }
  if ((m = p.match(/^\/api\/admin\/reward\/(\d+)$/)) && M === 'POST') {
    const r = db.rewardClaims.find(x => x.id === m[1]); if (!r) return send(res, 404, { error: 'לא נמצא' });
    r.status = 'given'; r.givenAt = now(); save();
    toStudent(r.sid, { title: 'הפרס שלך מחכה לך! 🎁', body: `${(REWARDS.find(x => x.tier === r.tier) || {}).name} · אפשר לאסוף באקדמיה`, url: '/area#me' });
    return send(res, 200, { ok: true });
  }
  if ((m = p.match(/^\/api\/admin\/student\/(\d+)\/bonus$/)) && M === 'POST') {
    const st = findSt(m[1]); if (!st) return send(res, 404, { error: 'לא נמצא' });
    const b = await readJSON(req); const pts = Math.round(+b.pts || 0);
    if (!pts || Math.abs(pts) > 100) return send(res, 400, { error: 'מספר נקודות לא תקין' });
    st.bonus = st.bonus || []; st.bonus.push({ pts, reason: clean(b.reason, 100), at: now() }); save();
    if (pts > 0) toStudent(st.id, { title: `+${pts} נקודות בונוס! 🎁`, body: clean(b.reason, 100) || 'מהצוות של Export Music', url: '/area#me' });
    return send(res, 200, { ok: true });
  }
  if (p === '/api/admin/biz' && M === 'POST') {
    const b = await readJSON(req, 600000);
    db.biz = { name: clean(b.name, 80) || 'Export Music', bizId: clean(b.bizId, 40), address: clean(b.address, 160), signer: clean(b.signer, 80), sig: /^data:image\/png;base64,[A-Za-z0-9+/=]+$/.test(b.sig || '') && b.sig.length < 500000 ? b.sig : (b.keepSig ? db.biz.sig : '') };
    save(); return send(res, 200, { ok: true });
  }
  if (p === '/api/admin/agreement' && M === 'POST') {
    const b = await readJSON(req); const st = findSt(b.sid);
    if (!st) return send(res, 400, { error: 'תלמיד לא נמצא' });
    const track = SYL.names[b.track] ? b.track : st.track;
    const price = Math.round(+b.price || 0); if (price <= 0) return send(res, 400, { error: 'צריך מחיר' });
    const a = { id: id(), num: 100 + db.agreements.length + 1, sid: st.id, track, trackName: SYL.names[track], lessons: (SYL[track] || []).length, sessionLen: track === 'private' ? 'שעתיים' : '3 שעות', price, payments: clean(b.payments, 60), start: clean(b.start, 60), extra: clean(b.extra, 2000), biz: Object.assign({}, db.biz), prefill: { name: st.name }, status: 'sent', sentAt: now() };
    a.doc = agrDoc(a);
    db.agreements.push(a); save();
    toStudent(st.id, { title: '📝 הסכם הלימודים שלך מחכה לחתימה', body: `${a.trackName} · נכנסים לאזור האישי וחותמים`, url: '/area#home' });
    return send(res, 200, { ok: true, id: a.id });
  }
  if ((m = p.match(/^\/api\/admin\/agreement\/(\d+)$/)) && M === 'DELETE') {
    const a = db.agreements.find(x => x.id === m[1]); if (!a) return send(res, 404, { error: 'לא נמצא' });
    if (a.status === 'signed') return send(res, 400, { error: 'אי אפשר למחוק הסכם חתום' });
    a.status = 'void'; save(); return send(res, 200, { ok: true });
  }
  if (p === '/api/admin/prizes' && M === 'POST') {
    const b = await readJSON(req);
    db.prizeRotation = (Array.isArray(b.list) ? b.list : []).slice(0, 12).map(x => ({ name: clean(x.name, 60), pts: Math.max(0, Math.min(100, Math.round(+x.pts || 0))) })).filter(x => x.name);
    save(); return send(res, 200, { ok: true });
  }
  if (p === '/api/admin/winner-given' && M === 'POST') { const w = closeMonth(); if (w) { w.given = true; save(); } return send(res, 200, { ok: true }); }
  if (p === '/api/admin/ref-discount' && M === 'POST') { const b = await readJSON(req); db.refDiscount = Math.max(0, Math.min(5000, Math.round(+b.discount || 0))); save(); return send(res, 200, { ok: true }); }
  if (p === '/api/admin/store-open' && M === 'POST') { const b = await readJSON(req); db.storeOpen = !!b.open; save(); return send(res, 200, { ok: true, open: db.storeOpen }); }
  if (p === '/api/admin/product' && M === 'POST') {
    const b = await readJSON(req);
    const pr = b.id ? db.products.find(x => x.id === String(b.id)) : null;
    const data = { name: clean(b.name, 80), cat: clean(b.cat, 40), price: Math.max(0, Math.round(+b.price || 0)), desc: clean(b.desc, 1000), active: b.active !== false, stock: b.stock !== false };
    if (!data.name) return send(res, 400, { error: 'צריך שם מוצר' });
    let nid = ''; if (!pr) { do { nid = 'pr' + id(); } while (db.products.some(x => x.id === nid)); }
    if (pr) Object.assign(pr, data); else db.products.push(Object.assign({ id: nid, img: '' }, data));
    save(); return send(res, 200, { ok: true, id: pr ? pr.id : nid });
  }
  if ((m = p.match(/^\/api\/admin\/product\/(\w+)\/img$/)) && M === 'POST') {
    const pr = db.products.find(x => x.id === m[1]); if (!pr) return send(res, 404, { error: 'לא נמצא' });
    const name = clean(decodeURIComponent(req.headers['x-name'] || 'img.jpg'), 80);
    const ext = ['.jpg', '.jpeg', '.png', '.webp'].includes(path.extname(name).toLowerCase()) ? path.extname(name).toLowerCase() : '.jpg';
    try {
      const { fid } = await saveUpload(req, 8, ext);
      if (pr.img && !pr.img.startsWith('/')) fs.unlink(path.join(FILES, pr.img), () => { });
      pr.img = fid; save(); return send(res, 200, { ok: true });
    } catch (e) { return send(res, 413, { error: 'התמונה גדולה מדי (עד 8MB)' }); }
  }
  if ((m = p.match(/^\/api\/admin\/product\/(\w+)$/)) && M === 'DELETE') {
    const pr = db.products.find(x => x.id === m[1]);
    if (pr) { if (pr.img && !pr.img.startsWith('/')) fs.unlink(path.join(FILES, pr.img), () => { }); db.products = db.products.filter(x => x !== pr); save(); }
    return send(res, 200, { ok: true });
  }
  if ((m = p.match(/^\/api\/admin\/order\/(\d+)$/)) && M === 'POST') {
    const o = db.orders.find(x => x.id === m[1]); if (!o) return send(res, 404, { error: 'לא נמצא' });
    const b = await readJSON(req);
    if (['new', 'paid', 'ready', 'done', 'cancelled'].includes(b.status)) o.status = b.status;
    save(); return send(res, 200, { ok: true });
  }
  if (p === '/api/admin/gcal-check' && M === 'POST') { await refreshGcal(); return send(res, 200, gcalStatus); }
  if (p === '/api/admin/push-test' && M === 'POST') { await toAdmins({ title: 'בדיקת התראה 🔔', body: 'אם אתה רואה את זה, ההתראות עובדות', url: '/admin' }); return send(res, 200, { ok: true }); }
  if (p === '/api/admin/chat' && M === 'GET') {
    const g = clean(q.get('group'), 60);
    return send(res, 200, { group: g, mates: db.students.filter(x => x.group === g && x.active !== false).map(x => ({ id: x.id, name: x.name })), msgs: chatView(g, null, +q.get('after') || 0) });
  }
  if (p === '/api/admin/chat' && M === 'POST') {
    const b = await readJSON(req); const t = clean(b.text, 600), g = clean(b.group, 60);
    if (!t || !g) return send(res, 400, { error: 'חסר טקסט' });
    db.chat.push({ id: id(), group: g, sid: null, text: t, at: now() }); save(); return send(res, 200, { ok: true });
  }
  if ((m = p.match(/^\/api\/admin\/chat\/(\d+)$/)) && M === 'DELETE') {
    db.chat = db.chat.filter(c => c.id !== m[1]); save(); return send(res, 200, { ok: true });
  }
  if (p === '/api/admin/hw-grade' && M === 'POST') {
    const b = await readJSON(req); const h = db.homework.find(x => x.id === String(b.id));
    if (!h) return send(res, 404, { error: 'לא נמצא' });
    const g = b.grade === '' || b.grade == null ? null : Math.max(0, Math.min(100, Math.round(+b.grade)));
    if (g !== null && isNaN(g)) return send(res, 400, { error: 'ציון בין 0 ל־100' });
    const first = h.grade == null;
    h.grade = g; h.feedback = clean(b.feedback, 1000); h.gradedAt = now();
    save();
    if (first && g !== null) toStudent(h.sid, { title: `קיבלת ציון: ${g} 🎧`, body: `שיעורי בית, שיעור ${h.lesson + 1}${h.feedback ? ' · ' + h.feedback.slice(0, 80) : ''}`, url: '/area#ls' });
    return send(res, 200, { ok: true });
  }
  if ((m = p.match(/^\/api\/admin\/hw\/(\d+)$/)) && M === 'DELETE') {
    const r = db.homework.find(x => x.id === m[1]); if (r) { fs.unlink(path.join(FILES, r.fid), () => { }); db.homework = db.homework.filter(x => x !== r); save(); }
    return send(res, 200, { ok: true });
  }
  if (p === '/api/admin/lesson-file' && M === 'POST') {
    const syl = q.get('syl') === 'private' ? 'private' : 'group';
    const lesson = +q.get('lesson');
    if (!(lesson >= 0 && lesson < SYL[syl].length)) return send(res, 400, { error: 'שיעור לא תקין' });
    const name = clean(decodeURIComponent(req.headers['x-name'] || 'קובץ'), 90);
    const ext = path.extname(name).toLowerCase();
    if (!LF_EXT.includes(ext)) return send(res, 400, { error: 'סוג קובץ לא נתמך. אפשר: PDF, תמונה, אודיו, וידאו, ZIP' });
    try {
      const { fid, size } = await saveUpload(req, 300, ext);
      db.lessonFiles.push({ id: id(), syl, lesson, name: name.replace(/\.[^.]+$/, ''), fid, size, at: now() });
      save(); return send(res, 200, { ok: true });
    } catch (e) { return send(res, 413, { error: 'הקובץ גדול מדי (עד 300MB)' }); }
  }
  if ((m = p.match(/^\/api\/admin\/lesson-file\/(\d+)$/)) && M === 'DELETE') {
    const r = db.lessonFiles.find(x => x.id === m[1]); if (r) { fs.unlink(path.join(FILES, r.fid), () => { }); db.lessonFiles = db.lessonFiles.filter(x => x !== r); save(); }
    return send(res, 200, { ok: true });
  }
  if (p === '/api/admin/message' && M === 'POST') {
    const b = await readJSON(req); const t = clean(b.text, 600); if (!t) return send(res, 400, { error: 'חסר טקסט' });
    const grp = clean(b.group, 60);
    db.messages.push({ id: id(), text: t, group: grp, at: now() }); save();
    const who = db.students.filter(x => x.active !== false && (!grp || x.group === grp || grp === '__track_' + x.track)).map(x => x.id);
    notify(s => s.role === 'st' && who.includes(s.sid), { title: 'הודעה מ־Export Music 📣', body: t.slice(0, 140), url: '/area#me' });
    return send(res, 200, { ok: true });
  }
  if ((m = p.match(/^\/api\/admin\/message\/(\d+)$/)) && M === 'DELETE') {
    db.messages = db.messages.filter(x => x.id !== m[1]); save(); return send(res, 200, { ok: true });
  }
  if (p === '/api/admin/preview' && M === 'GET') {
    const st = findSt(q.get('sid')); if (!st) return send(res, 404, { error: 'לא נמצא' });
    return send(res, 200, studentView(st));
  }
  if (p === '/api/admin/backup' && M === 'GET') {
    const copy = JSON.parse(JSON.stringify(db)); copy.sessions = {};
    res.writeHead(200, { 'Content-Type': 'application/json', 'Content-Disposition': 'attachment; filename="export-music-backup.json"' });
    return res.end(JSON.stringify(copy, null, 1));
  }
  return send(res, 404, { error: 'לא נמצא' });
}

http.createServer(async (req, res) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'same-origin');
  try {
    const u = new URL(req.url, 'http://x');
    if (u.pathname.startsWith('/api/')) return await api(req, res, u.pathname, u.searchParams);
    if (req.method !== 'GET' && req.method !== 'HEAD') return notFound(res);
    if (u.pathname === '/area' || u.pathname === '/admin' || u.pathname === '/teacher' || u.pathname === '/store' || u.pathname === '/agreement') return serveStatic(req, res, u.pathname + '.html');
    if (/^\/r\/\w+$/.test(u.pathname)) { res.writeHead(302, { Location: '/?ref=' + encodeURIComponent(u.pathname.slice(3).toUpperCase()) }); return res.end(); }
    if (u.pathname === '/sw.js') { res.writeHead(200, { 'Content-Type': 'text/javascript; charset=utf-8', 'Cache-Control': 'no-cache', 'Service-Worker-Allowed': '/' }); return fs.createReadStream(path.join(ROOT, 'sw.js')).pipe(res); }
    if (u.pathname === '/area.webmanifest' || u.pathname === '/admin.webmanifest' || u.pathname === '/teacher.webmanifest') {
      const adm = u.pathname.startsWith('/admin'), tch = u.pathname.startsWith('/teacher');
      res.writeHead(200, { 'Content-Type': 'application/manifest+json', 'Cache-Control': 'no-cache' });
      return res.end(JSON.stringify({ name: adm ? 'Export Music ניהול' : tch ? 'Export Music מורים' : 'Export Music', short_name: adm ? 'EM ניהול' : tch ? 'EM מורים' : 'Export Music', start_url: adm ? '/admin' : tch ? '/teacher' : '/area', scope: '/', display: 'standalone', background_color: '#0a0a0a', theme_color: '#0a0a0a', dir: 'rtl', lang: 'he', icons: [{ src: '/em-192.png', sizes: '192x192', type: 'image/png' }, { src: '/em-512.png', sizes: '512x512', type: 'image/png' }] }));
    }
    return serveStatic(req, res, u.pathname);
  } catch (e) {
    console.error(e);
    if (!res.headersSent) send(res, 500, { error: 'שגיאה בשרת' });
  }
}).listen(PORT, () => console.log('Export Music on ' + PORT + ', data: ' + DATA));
