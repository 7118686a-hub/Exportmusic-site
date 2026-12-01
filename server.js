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

/* ---------- db ---------- */
let db = { students: [], groups: ['קבוצת ראשון בוקר', 'קבוצת שלישי ערב'], notes: [], mixes: [], invoices: [], remixes: [], drops: [], lessonFiles: [], homework: [], chat: [], messages: [], sessions: {}, seq: 1 };
try { db = Object.assign(db, JSON.parse(fs.readFileSync(DB_FILE, 'utf8'))); } catch (e) { }
db.lessonFiles = db.lessonFiles || [];
db.homework = db.homework || [];
db.chat = db.chat || [];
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
  const xp = done * 50 + prac.length * 10 + quizOk * 20 + mixes.length * 30 + hwLessons.size * 40 + hwBonus;
  return {
    id: st.id, name: st.name, phone: st.phone, track: st.track, trackName: SYL.names[st.track], group: st.group,
    nextLesson: st.nextLesson || '', done, total: syl.length, xp, streak, week, practicedToday: prac.includes(today),
    graduated: done >= syl.length,
    lessons: syl.map((l, i) => ({ t: l.t, pts: l.pts, hw: i < done ? (h => h ? { f: h.fid, at: h.at, grade: h.grade, feedback: h.feedback || '' } : null)(hwLast(i)) : null, files: i < done ? db.lessonFiles.filter(f => f.syl === sylKey(st.track) && f.lesson === i).map(f => ({ f: f.fid, name: f.name, ext: path.extname(f.fid).slice(1), size: f.size })) : [], mission: i < done ? l.m : '', q: (i < done && l.q) ? [l.q[0], l.q[1]] : null, ans: quiz[i], correct: (quiz[i] !== undefined && l.q) ? l.q[2] : undefined })),
    notes: db.notes.filter(n => n.sid === st.id && !n.internal).sort((a, b) => b.at.localeCompare(a.at)),
    mixes: mixes.map(m => ({ id: m.id, f: m.fid, name: m.name, at: m.at, comments: m.comments || [] })).sort((a, b) => b.at.localeCompare(a.at)),
    invoices: db.invoices.filter(v => v.sid === st.id).map(v => ({ id: v.id, f: v.fid, name: v.name, at: v.at })).sort((a, b) => b.at.localeCompare(a.at)),
    messages: db.messages.filter(m => !m.group || m.group === st.group || (m.group === '__track_' + st.track)).sort((a, b) => b.at.localeCompare(a.at)).slice(0, 30),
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
    invoices: db.invoices.map(v => ({ id: v.id, f: v.fid, sid: v.sid, name: v.name, at: v.at })),
    remixes: db.remixes.slice().sort((a, b) => b.at.localeCompare(a.at)),
    messages: db.messages.slice().sort((a, b) => b.at.localeCompare(a.at)).slice(0, 50),
    drop: db.drops.length,
    homework: db.homework.slice().sort((a, b) => b.at.localeCompare(a.at)).map(h => ({ id: h.id, sid: h.sid, lesson: h.lesson, f: h.fid, size: h.size, at: h.at, grade: h.grade, feedback: h.feedback || '', gradedAt: h.gradedAt || '' })),
    lessonFiles: db.lessonFiles.map(f => ({ id: f.id, syl: f.syl, lesson: f.lesson, name: f.name, f: f.fid, size: f.size, at: f.at })),
    lessonTitlesBySyl: { group: SYL.group.map(l => l.t), private: SYL.private.map(l => l.t) },
    forgot: db.students.filter(s => s.forgot).map(s => ({ id: s.id, at: s.forgot })),
  };
}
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
const FTYPES = { '.mp3': 'audio/mpeg', '.wav': 'audio/wav', '.m4a': 'audio/mp4', '.aac': 'audio/aac', '.pdf': 'application/pdf', '.mp4': 'video/mp4', '.m4v': 'video/mp4', '.mov': 'video/quicktime', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.png': 'image/png', '.zip': 'application/zip', '.webm': 'video/webm', '.aif': 'audio/aiff', '.aiff': 'audio/aiff', '.flac': 'audio/flac' };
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
  const ip = (req.headers['x-forwarded-for'] || req.socket.remoteAddress || '').split(',')[0].trim();
  const M = req.method;

  if (p === '/api/login' && M === 'POST') {
    if (limited(ip)) return send(res, 429, { error: 'יותר מדי ניסיונות. נסה שוב בעוד 15 דקות.' });
    const b = await readJSON(req);
    const ph = normPhone(b.phone);
    const st = db.students.find(s => s.phone === ph && s.active !== false);
    if (!st || hash(clean(b.code, 10), st.salt) !== st.codeHash) { addTry(ip); return send(res, 401, { error: 'הטלפון או הקוד לא נכונים' }); }
    st.lastLogin = now(); save();
    return send(res, 200, { ok: true, role: 'st' }, startSession(res, 'st', st.id));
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
    const hw = db.homework.find(x => x.fid === fid);
    if (hw && (S.role === 'admin' || hw.sid === S.st.id)) return serveFile(req, res, fid, dl ? 'homework' + path.extname(fid) : null);
    const lf = db.lessonFiles.find(x => x.fid === fid);
    if (lf && (S.role === 'admin' || (sylKey(S.st.track) === lf.syl && lf.lesson < (S.st.done || 0)))) return serveFile(req, res, fid, dl ? lf.name + path.extname(fid) : null);
    const v = db.invoices.find(x => x.fid === fid);
    if (v && (S.role === 'admin' || v.sid === S.st.id)) return serveFile(req, res, fid, v.name + '.pdf');
    return notFound(res);
  }

  let m;
  /* --- תלמיד --- */
  if (S.role === 'st') {
    const st = S.st;
    if (p === '/api/me' && M === 'GET') return send(res, 200, studentView(st));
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
    db.students.push(st); save();
    return send(res, 200, { ok: true, id: st.id, code, phone });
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
  if (p === '/api/admin/group' && M === 'POST') {
    const b = await readJSON(req); const g = clean(b.name, 60);
    if (g && !db.groups.includes(g)) db.groups.push(g);
    if (b.remove) db.groups = db.groups.filter(x => x !== clean(b.remove, 60));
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
    const name = clean(decodeURIComponent(req.headers['x-name'] || 'חשבונית'), 80).replace(/\.pdf$/i, '');
    try {
      const { fid } = await saveUpload(req, 10, '.pdf');
      db.invoices.push({ id: id(), sid: st.id, name, fid, at: now() }); save();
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
    h.grade = g; h.feedback = clean(b.feedback, 1000); h.gradedAt = now();
    save(); return send(res, 200, { ok: true });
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
    db.messages.push({ id: id(), text: t, group: clean(b.group, 60), at: now() }); save(); return send(res, 200, { ok: true });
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
    if (u.pathname === '/area' || u.pathname === '/admin') return serveStatic(req, res, u.pathname + '.html');
    return serveStatic(req, res, u.pathname);
  } catch (e) {
    console.error(e);
    if (!res.headersSent) send(res, 500, { error: 'שגיאה בשרת' });
  }
}).listen(PORT, () => console.log('Export Music on ' + PORT + ', data: ' + DATA));
