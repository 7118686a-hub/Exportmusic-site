// חיבור ליומן גוגל דרך Service Account, בלי ספריות חיצוניות
// משתנים ב-Render: GOOGLE_SA_JSON (תוכן קובץ המפתח), GCAL_ID (מזהה היומן)
'use strict';
const crypto = require('crypto');

const TZ = 'Asia/Jerusalem';
let sa = null;
try { if (process.env.GOOGLE_SA_JSON) sa = JSON.parse(process.env.GOOGLE_SA_JSON); } catch (e) { console.error('GOOGLE_SA_JSON לא תקין'); }
const CAL = process.env.GCAL_ID || '';
const enabled = () => !!(sa && sa.client_email && sa.private_key && CAL);

const b64u = b => Buffer.from(b).toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
let tok = null, tokExp = 0;
async function token() {
  if (tok && Date.now() < tokExp - 60e3) return tok;
  const now = Math.floor(Date.now() / 1000);
  const head = b64u(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
  const body = b64u(JSON.stringify({ iss: sa.client_email, scope: 'https://www.googleapis.com/auth/calendar', aud: 'https://oauth2.googleapis.com/token', iat: now, exp: now + 3600 }));
  const sig = crypto.createSign('RSA-SHA256').update(head + '.' + body).sign(sa.private_key);
  const r = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: 'grant_type=' + encodeURIComponent('urn:ietf:params:oauth:grant-type:jwt-bearer') + '&assertion=' + head + '.' + body + '.' + b64u(sig),
  });
  const j = await r.json();
  if (!r.ok) throw new Error('Google auth: ' + (j.error_description || j.error || r.status));
  tok = j.access_token; tokExp = Date.now() + j.expires_in * 1000;
  return tok;
}
const base = () => 'https://www.googleapis.com/calendar/v3/calendars/' + encodeURIComponent(CAL);
async function api(method, path, body) {
  const r = await fetch(base() + path, { method, headers: { Authorization: 'Bearer ' + await token(), 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined });
  if (r.status === 204) return {};
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error('Google Calendar: ' + ((j.error && j.error.message) || r.status));
  return j;
}

// אירועים בטווח: [{title, start(ms), end(ms)}]
let cache = { key: '', at: 0, list: [] };
async function events(fromMs, toMs) {
  if (!enabled()) return [];
  const key = fromMs + '-' + toMs;
  if (cache.key === key && Date.now() - cache.at < 60e3) return cache.list;
  const out = []; let pageToken = '';
  do {
    const q = `?timeMin=${encodeURIComponent(new Date(fromMs).toISOString())}&timeMax=${encodeURIComponent(new Date(toMs).toISOString())}&singleEvents=true&orderBy=startTime&maxResults=2500${pageToken ? '&pageToken=' + pageToken : ''}`;
    const j = await api('GET', '/events' + q);
    (j.items || []).forEach(e => {
      if (e.status === 'cancelled' || e.transparency === 'transparent') return;
      const s = e.start.dateTime ? Date.parse(e.start.dateTime) : zoned(e.start.date, '00:00');
      const en = e.end.dateTime ? Date.parse(e.end.dateTime) : zoned(e.end.date, '00:00');
      out.push({ id: e.id, title: (e.summary || '') + ' ' + (e.description || ''), start: s, end: en });
    });
    pageToken = j.nextPageToken || '';
  } while (pageToken);
  cache = { key, at: Date.now(), list: out };
  return out;
}
async function insert(ev) { cache.at = 0; return api('POST', '/events', ev); }
async function remove(id) { cache.at = 0; try { await api('DELETE', '/events/' + encodeURIComponent(id)); } catch (e) { if (!/404|410|deleted/i.test(e.message)) throw e; } }
async function check() { if (!enabled()) return { ok: false, error: 'לא מוגדר' }; try { const j = await api('GET', ''); return { ok: true, name: j.summary || CAL }; } catch (e) { return { ok: false, error: e.message }; } }

/* ---------- זמן ישראל ---------- */
const fmt = new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', weekday: 'short', hourCycle: 'h23' });
function parts(ms) { const o = {}; fmt.formatToParts(new Date(ms)).forEach(p => o[p.type] = p.value); return o; }
function offsetMin(ms) { const p = parts(ms); return (Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute) - Math.floor(ms / 60000) * 60000) / 60000; }
// "2026-12-08", "18:00" (שעון ישראל) -> ms
function zoned(date, hm) {
  const [y, m, d] = date.split('-').map(Number), [h, mi] = hm.split(':').map(Number);
  const guess = Date.UTC(y, m - 1, d, h, mi);
  let t = guess - offsetMin(guess) * 60000;
  const o2 = offsetMin(t); t = guess - o2 * 60000;
  return t;
}
const WD = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };
function local(ms) { const p = parts(ms); return { date: `${p.year}-${p.month}-${p.day}`, time: `${p.hour}:${p.minute}`, wd: WD[p.weekday] }; }

module.exports = { enabled, events, insert, remove, check, zoned, local, TZ };
