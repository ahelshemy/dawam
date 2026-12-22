import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { promisify } from 'node:util';
import { DatabaseSync } from 'node:sqlite';
import * as L from './lib.js';

const DIR = import.meta.dirname, DATA = process.env.DATA_DIR || path.join(DIR, 'data');
fs.mkdirSync(DATA, { recursive: true });
const db = new DatabaseSync(path.join(DATA, 'dawam.db'));
db.exec(`PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON;
CREATE TABLE IF NOT EXISTS users(id INTEGER PRIMARY KEY, name TEXT NOT NULL, phone TEXT NOT NULL UNIQUE, title TEXT NOT NULL DEFAULT '', dept TEXT NOT NULL DEFAULT '',
 role TEXT NOT NULL DEFAULT 'employee', pass TEXT, invite TEXT, invite_exp INTEGER, shift_start TEXT NOT NULL DEFAULT '09:00', shift_end TEXT NOT NULL DEFAULT '17:00',
 leave_bal REAL NOT NULL DEFAULT 21, basic REAL NOT NULL DEFAULT 0, allow REAL NOT NULL DEFAULT 0, start_date TEXT NOT NULL, active INTEGER NOT NULL DEFAULT 1);
CREATE TABLE IF NOT EXISTS sessions(token TEXT PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id), exp INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS branches(id INTEGER PRIMARY KEY, name TEXT NOT NULL, lat REAL NOT NULL, lng REAL NOT NULL, radius INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS att(user_id INTEGER NOT NULL REFERENCES users(id), date TEXT NOT NULL, in_ts INTEGER NOT NULL, out_ts INTEGER, mode TEXT NOT NULL,
 in_lat REAL, in_lng REAL, in_dist INTEGER, out_lat REAL, out_lng REAL, out_dist INTEGER, flag TEXT, edited INTEGER NOT NULL DEFAULT 0, PRIMARY KEY(user_id,date));
CREATE TABLE IF NOT EXISTS leaves(id INTEGER PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id), type TEXT NOT NULL, from_date TEXT NOT NULL, to_date TEXT NOT NULL, days INTEGER NOT NULL, reason TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'pending', created INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS news(id INTEGER PRIMARY KEY, text TEXT NOT NULL, ts INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS audit(id INTEGER PRIMARY KEY, ts INTEGER NOT NULL, actor INTEGER NOT NULL, user_id INTEGER NOT NULL, date TEXT NOT NULL, action TEXT NOT NULL, before TEXT, after TEXT, reason TEXT NOT NULL);`);

const q = {}; const sql = s => q[s] ??= db.prepare(s);
const get = (s, ...a) => sql(s).get(...a), all = (s, ...a) => sql(s).all(...a), run = (s, ...a) => sql(s).run(...a);
const tx = f => { db.exec('BEGIN IMMEDIATE'); try { const r = f(); db.exec('COMMIT'); return r; } catch (e) { db.exec('ROLLBACK'); throw e; } };
class Err extends Error { constructor(msg, code = 400) { super(msg); this.code = code; } }
const need = (c, m, code) => { if (!c) throw new Err(m, code); };
const sha = s => crypto.createHash('sha256').update(s).digest('hex');
const token = () => crypto.randomBytes(24).toString('base64url');
const scrypt = promisify(crypto.scrypt);
async function hashPass(p) { const salt = crypto.randomBytes(16); return salt.toString('hex') + ':' + (await scrypt(p, salt, 32)).toString('hex'); }
async function checkPass(p, h) { const [s, k] = (h || '00:' + '0'.repeat(64)).split(':'); const ok = crypto.timingSafeEqual(await scrypt(p, Buffer.from(s, 'hex'), 32), Buffer.from(k, 'hex')); return ok && !!h; }
const goodPass = p => need(typeof p === 'string' && p.length >= 8 && p.length <= 200, 'كلمة السر لازم تكون 8 حروف أو أكتر');
const text = (v, max = 200) => String(v ?? '').trim().slice(0, max);
const number = (v, label, min = 0, max = 1e8) => { const n = Number(v); need(v !== '' && v != null && Number.isFinite(n) && n >= min && n <= max, `${label}: رقم غير صحيح`); return n; };
const LTYPES = ['annual', 'sick', 'casual', 'unpaid'], MODES = ['office', 'remote', 'field'];

let setupCode = null;
if (!get("SELECT 1 x FROM users WHERE role='admin'")) { setupCode = process.env.SETUP_CODE || token().slice(0, 10); console.log(process.env.SETUP_CODE ? 'أول تشغيل: استخدم كود الإعداد من SETUP_CODE' : `أول تشغيل — كود الإعداد: ${setupCode}`); }

const fails = new Map(); // محاولات الدخول الفاشلة لكل رقم
function throttle(k) { const f = fails.get(k); if (f && f.until < Date.now()) fails.delete(k); need(!(fails.get(k)?.n >= 8), 'محاولات كتير غلط. جرّب بعد 15 دقيقة', 429); }
function failed(k) { if (fails.size > 5000) fails.clear(); const f = fails.get(k) || { n: 0 }; f.n++; f.until = Date.now() + 9e5; fails.set(k, f); }

const SESSION = 30 * 864e5;
function login(c, id) {
  const t = token(); run('DELETE FROM sessions WHERE exp<?', Date.now());
  run('INSERT INTO sessions VALUES(?,?,?)', sha(t), id, Date.now() + SESSION);
  c.res.setHeader('Set-Cookie', `sid=${t}; HttpOnly; SameSite=Lax; Path=/; Max-Age=${SESSION / 1000}${c.https ? '; Secure' : ''}`);
}
const pub = u => ({ id: u.id, name: u.name, title: u.title, role: u.role, leaveBal: u.leave_bal, shiftStart: u.shift_start, shiftEnd: u.shift_end });
const recOut = r => r ? { in: r.in_ts, out: r.out_ts, mode: r.mode, edited: !!r.edited } : null;
const monthOf = (u, ym) => L.month(u, ym, all('SELECT * FROM att WHERE user_id=? AND date LIKE ?', u.id, ym + '-%'), all('SELECT * FROM leaves WHERE user_id=?', u.id));
const okYm = v => { need(/^\d{4}-(0[1-9]|1[0-2])$/.test(v || ''), 'شهر غير صحيح'); return v; };
const employee = id => { const u = get('SELECT * FROM users WHERE id=?', number(id, 'الموظف')); need(u, 'الموظف غير موجود', 404); return u; };
const audit = (c, uid, date, action, before, after, reason) => run('INSERT INTO audit(ts,actor,user_id,date,action,before,after,reason) VALUES(?,?,?,?,?,?,?,?)', Date.now(), c.me.id, uid, date, action, before && JSON.stringify(before), after && JSON.stringify(after), reason);
const times = r => r ? { in: r.in_ts, out: r.out_ts } : null;

function locate(b, mode) {
  const has = b.lat != null && b.lng != null;
  if (!has) { need(mode !== 'office', 'لازم تسمح بالوصول للموقع علشان تسجل من المكتب'); return { lat: null, lng: null, dist: null, inside: false }; }
  const lat = number(b.lat, 'الموقع', -90, 90), lng = number(b.lng, 'الموقع', -180, 180), acc = number(b.acc ?? 0, 'دقة الموقع', 0, 1e7);
  const bs = all('SELECT * FROM branches').map(x => ({ x, d: L.distance({ lat, lng }, x) })).sort((a, z) => (a.d - a.x.radius) - (z.d - z.x.radius));
  if (!bs.length) { need(mode !== 'office', 'المدير لسه ما حددش موقع الفرع'); return { lat, lng, dist: null, inside: false }; }
  const { x, d } = bs[0], inside = d - Math.min(acc, 50) <= x.radius; // سماح لخطأ الـ GPS بحد أقصى 50 متر
  return { lat, lng, dist: Math.round(d), inside, weak: acc > 200, name: x.name, radius: x.radius };
}

const routes = {
  'GET /api/boot': [0, c => ({ setup: !!setupCode, me: c.me && pub(c.me) })],
  'POST /api/setup': [0, async (c, b) => {
    need(setupCode, 'تم الإعداد قبل كده', 403); throttle('setup');
    if (sha(text(b.code)) !== sha(setupCode)) { failed('setup'); throw new Err('كود الإعداد غلط', 403); }
    const ph = L.phone(b.phone), name = text(b.name); need(name, 'اكتب الاسم'); need(ph, 'رقم الموبايل غير صحيح'); goodPass(b.password);
    const pass = await hashPass(b.password); need(setupCode, 'تم الإعداد قبل كده', 403); setupCode = null;
    const r = run("INSERT INTO users(name,phone,role,title,pass,start_date) VALUES(?,?,'admin','مدير',?,?)", name, ph, pass, L.local().date);
    login(c, Number(r.lastInsertRowid));
  }],
  'POST /api/login': [0, async (c, b) => {
    const ph = L.phone(b.phone); need(ph, 'رقم الموبايل غير صحيح'); throttle(ph);
    const u = get('SELECT * FROM users WHERE phone=? AND active=1', ph);
    if (!await checkPass(String(b.password ?? ''), u?.pass)) { failed(ph); throw new Err('رقم الموبايل أو كلمة السر غلط', 401); }
    fails.delete(ph); login(c, u.id);
  }],
  'POST /api/logout': [0, c => { if (c.sid) run('DELETE FROM sessions WHERE token=?', sha(c.sid)); c.res.setHeader('Set-Cookie', 'sid=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0'); }],
  'POST /api/invite/check': [0, (c, b) => { const u = invited(b.token); return { name: u.name, phone: u.phone }; }],
  'POST /api/invite/accept': [0, async (c, b) => {
    invited(b.token); goodPass(b.password); const pass = await hashPass(b.password), u = invited(b.token);
    run('UPDATE users SET pass=?,invite=NULL,invite_exp=NULL WHERE id=?', pass, u.id); run('DELETE FROM sessions WHERE user_id=?', u.id); fails.delete(u.phone); login(c, u.id);
  }],
  'GET /api/home': [1, c => {
    const t = L.local().date;
    return { today: t, rec: recOut(get('SELECT * FROM att WHERE user_id=? AND date=?', c.me.id, t)), month: monthOf(c.me, t.slice(0, 7)), news: all('SELECT * FROM news ORDER BY ts DESC LIMIT 5') };
  }],
  'POST /api/punch': [1, (c, b) => {
    const t = L.local().date, r = get('SELECT * FROM att WHERE user_id=? AND date=?', c.me.id, t);
    if (b.action === 'in') {
      need(!r, 'حضورك متسجل بالفعل'); need(MODES.includes(b.mode), 'اختار مكان العمل');
      const p = locate(b, b.mode);
      if (b.mode === 'office' && !p.inside) throw new Err(p.weak ? 'إشارة الموقع ضعيفة. قرّب من شباك وجرّب تاني' : `إنت على بعد ${p.dist} متر من ${p.name}، والمسموح ${p.radius} متر`);
      run('INSERT INTO att(user_id,date,in_ts,mode,in_lat,in_lng,in_dist) VALUES(?,?,?,?,?,?,?)', c.me.id, t, Date.now(), b.mode, p.lat, p.lng, p.dist);
    } else if (b.action === 'out') {
      need(r, 'لازم تسجل حضور الأول'); need(!r.out_ts, 'انصرافك متسجل بالفعل');
      const p = locate(b, 'any'); // الانصراف لا يُرفض، لكن يظهر للمدير لو خارج النطاق
      const flag = r.mode === 'office' && !p.inside ? (p.lat == null ? 'انصراف بدون موقع' : 'انصراف خارج النطاق') : null;
      run('UPDATE att SET out_ts=?,out_lat=?,out_lng=?,out_dist=?,flag=? WHERE user_id=? AND date=?', Date.now(), p.lat, p.lng, p.dist, flag, c.me.id, t);
    } else throw new Err('طلب غير صحيح');
  }],
  'GET /api/month': [1, c => { const ym = okYm(c.url.searchParams.get('ym')), id = c.url.searchParams.get('user'); let u = c.me; if (id) { need(c.me.role === 'admin', 'غير مسموح', 403); u = employee(id); } const m = monthOf(u, ym); return { name: u.name, ...m, pay: payrollOf(u, m) }; }],
  'GET /api/leaves': [1, c => all('SELECT * FROM leaves WHERE user_id=? ORDER BY created DESC', c.me.id)],
  'POST /api/leaves': [1, (c, b) => {
    need(LTYPES.includes(b.type), 'نوع إجازة غير صحيح'); need(L.isDate(b.from) && L.isDate(b.to), 'التاريخ غير صحيح'); need(b.from <= b.to, 'تاريخ النهاية قبل البداية'); need(Date.parse(b.to) - Date.parse(b.from) < 366 * 864e5, 'الفترة طويلة جدًا');
    const days = L.workdays(b.from, b.to); need(days, 'الفترة كلها أيام عطلة'); need(!['annual', 'casual'].includes(b.type) || days <= c.me.leave_bal, 'الرصيد غير كافٍ');
    need(!get("SELECT 1 x FROM leaves WHERE user_id=? AND status<>'rejected' AND from_date<=? AND to_date>=?", c.me.id, b.to, b.from), 'عندك طلب تاني في نفس الفترة');
    run('INSERT INTO leaves(user_id,type,from_date,to_date,days,reason,created) VALUES(?,?,?,?,?,?,?)', c.me.id, b.type, b.from, b.to, days, text(b.reason, 500), Date.now());
  }],
  'POST /api/leaves/cancel': [1, (c, b) => need(run("DELETE FROM leaves WHERE id=? AND user_id=? AND status='pending'", number(b.id, 'الطلب'), c.me.id).changes, 'الطلب اتراجع بالفعل')],

  'GET /api/admin/day': [2, c => {
    const today = L.local().date, date = c.url.searchParams.get('date') || today; need(L.isDate(date) && date <= today, 'التاريخ غير صحيح');
    return { today, date, pending: get("SELECT count(*) n FROM leaves WHERE status='pending'").n, branches: get('SELECT count(*) n FROM branches').n, rows: all('SELECT * FROM users WHERE active=1 ORDER BY name').map(u => {
      const r = get('SELECT * FROM att WHERE user_id=? AND date=?', u.id, date), l = get("SELECT * FROM leaves WHERE user_id=? AND status='approved' AND from_date<=? AND to_date>=?", u.id, date, date);
      return { id: u.id, name: u.name, title: u.title, status: L.dayStatus(u, date, r, l, today), leave: l?.type, late: L.lateMin(u, r), ...(r && { ...recOut(r), inTime: L.local(r.in_ts).time, outTime: r.out_ts ? L.local(r.out_ts).time : '', dist: r.in_dist, flag: r.flag }) };
    }) };
  }],
  'POST /api/admin/att/undo-out': [2, (c, b) => tx(() => {
    const u = employee(b.user); need(L.isDate(b.date), 'التاريخ غير صحيح');
    const r = get('SELECT * FROM att WHERE user_id=? AND date=?', u.id, b.date); need(r?.out_ts, 'مفيش انصراف متسجل');
    run('UPDATE att SET out_ts=NULL,out_lat=NULL,out_lng=NULL,out_dist=NULL,flag=NULL,edited=1 WHERE user_id=? AND date=?', u.id, b.date);
    audit(c, u.id, b.date, 'إلغاء انصراف', times(r), { in: r.in_ts, out: null }, text(b.reason, 300) || 'انصراف بالغلط');
  })],
  'POST /api/admin/att/edit': [2, (c, b) => tx(() => {
    const u = employee(b.user), now = Date.now(); need(L.isDate(b.date) && b.date <= L.local().date, 'التاريخ غير صحيح');
    const reason = text(b.reason, 300); need(reason, 'اكتب سبب التعديل');
    const r = get('SELECT * FROM att WHERE user_id=? AND date=?', u.id, b.date);
    if (b.remove) { need(r, 'مفيش حضور متسجل'); run('DELETE FROM att WHERE user_id=? AND date=?', u.id, b.date); return audit(c, u.id, b.date, 'حذف حضور', times(r), null, reason); }
    need(L.isTime(b.in), 'وقت الحضور مطلوب'); need(!b.out || L.isTime(b.out), 'وقت الانصراف غير صحيح');
    const keep = (hm, old) => old && L.local(old).time === hm && L.local(old).date === b.date ? old : L.toEpoch(b.date, hm);
    const i = keep(b.in, r?.in_ts), o = b.out ? keep(b.out, r?.out_ts) : null;
    need(o == null || o > i, 'الانصراف لازم يكون بعد الحضور'); need(i <= now && (o ?? 0) <= now, 'الوقت لسه ما جاش');
    if (r) run('UPDATE att SET in_ts=?,out_ts=?,flag=NULL,edited=1 WHERE user_id=? AND date=?', i, o, u.id, b.date);
    else run("INSERT INTO att(user_id,date,in_ts,out_ts,mode,edited) VALUES(?,?,?,?,'office',1)", u.id, b.date, i, o);
    audit(c, u.id, b.date, r ? 'تعديل مواعيد' : 'إضافة حضور', times(r), { in: i, out: o }, reason);
  })],
  'GET /api/admin/audit': [2, () => all('SELECT a.*,u.name,x.name actor_name FROM audit a JOIN users u ON u.id=a.user_id JOIN users x ON x.id=a.actor ORDER BY a.id DESC LIMIT 100').map(a => ({ ...a, before: JSON.parse(a.before), after: JSON.parse(a.after) }))],
  'GET /api/admin/emps': [2, () => all('SELECT * FROM users ORDER BY active DESC,name').map(({ pass, invite, invite_exp, ...u }) => ({ ...u, joined: !!pass, invited: !!invite && invite_exp > Date.now() }))],
  'POST /api/admin/emps': [2, (c, b) => {
    const name = text(b.name), ph = L.phone(b.phone); need(name, 'اكتب الاسم'); need(ph, 'رقم الموبايل غير صحيح'); need(L.isTime(b.shift_start) && L.isTime(b.shift_end) && b.shift_start < b.shift_end, 'مواعيد الوردية غير صحيحة'); need(L.isDate(b.start_date), 'تاريخ بداية العمل غير صحيح');
    const dup = get('SELECT id FROM users WHERE phone=?', ph); need(!dup || dup.id === Number(b.id), 'رقم الموبايل مسجل لموظف تاني');
    const v = [name, ph, text(b.title), text(b.dept), b.shift_start, b.shift_end, number(b.leave_bal, 'رصيد الإجازات', -365, 365), number(b.basic || 0, 'الراتب'), number(b.allow || 0, 'البدلات'), b.start_date];
    if (b.id) { const u = employee(b.id); run('UPDATE users SET name=?,phone=?,title=?,dept=?,shift_start=?,shift_end=?,leave_bal=?,basic=?,allow=?,start_date=? WHERE id=?', ...v, u.id); return { id: u.id }; }
    return { id: Number(run('INSERT INTO users(name,phone,title,dept,shift_start,shift_end,leave_bal,basic,allow,start_date) VALUES(?,?,?,?,?,?,?,?,?,?)', ...v).lastInsertRowid) };
  }],
  'POST /api/admin/invite': [2, (c, b) => { const u = employee(b.id); need(u.active, 'الموظف موقوف'); const t = token(); run('UPDATE users SET invite=?,invite_exp=? WHERE id=?', sha(t), Date.now() + 7 * 864e5, u.id); return { token: t, name: u.name, phone: u.phone }; }],
  'POST /api/admin/active': [2, (c, b) => { const u = employee(b.id); need(u.id !== c.me.id, 'مينفعش توقف حسابك'); run('UPDATE users SET active=?,invite=NULL WHERE id=?', b.active ? 1 : 0, u.id); run('DELETE FROM sessions WHERE user_id=?', u.id); }],
  'GET /api/admin/branches': [2, () => all('SELECT * FROM branches ORDER BY name')],
  'POST /api/admin/branches': [2, (c, b) => {
    const v = [text(b.name) || 'الفرع', number(b.lat, 'خط العرض', -90, 90), number(b.lng, 'خط الطول', -180, 180), Math.round(number(b.radius, 'المسافة', 20, 5000))];
    b.id ? run('UPDATE branches SET name=?,lat=?,lng=?,radius=? WHERE id=?', ...v, number(b.id, 'الفرع')) : run('INSERT INTO branches(name,lat,lng,radius) VALUES(?,?,?,?)', ...v);
  }],
  'POST /api/admin/branches/delete': [2, (c, b) => { run('DELETE FROM branches WHERE id=?', number(b.id, 'الفرع')); }],
  'GET /api/admin/leaves': [2, () => all("SELECT l.*,u.name FROM leaves l JOIN users u ON u.id=l.user_id ORDER BY l.status='pending' DESC,l.created DESC LIMIT 200")],
  'POST /api/admin/leaves': [2, (c, b) => tx(() => {
    const l = get("SELECT * FROM leaves WHERE id=? AND status='pending'", number(b.id, 'الطلب')); need(l, 'الطلب اتراجع بالفعل');
    run('UPDATE leaves SET status=? WHERE id=?', b.ok ? 'approved' : 'rejected', l.id);
    if (b.ok && ['annual', 'casual'].includes(l.type)) run('UPDATE users SET leave_bal=leave_bal-? WHERE id=?', l.days, l.user_id);
  })],
  'GET /api/admin/report': [2, c => { const ym = okYm(c.url.searchParams.get('ym')); return all('SELECT * FROM users WHERE active=1 ORDER BY name').map(u => { const m = monthOf(u, ym); return { id: u.id, name: u.name, stats: m.stats, pay: payrollOf(u, m) }; }); }],
  'GET /api/admin/news': [2, () => all('SELECT * FROM news ORDER BY ts DESC')],
  'POST /api/admin/news': [2, (c, b) => { const t = text(b.text, 2000); need(t, 'اكتب نص الإعلان'); run('INSERT INTO news(text,ts) VALUES(?,?)', t, Date.now()); }],
  'POST /api/admin/news/delete': [2, (c, b) => { run('DELETE FROM news WHERE id=?', number(b.id, 'الإعلان')); }],
};
const payrollOf = (u, m) => u.basic ? L.payroll(u, m.stats) : null;
function invited(t) { const u = typeof t === 'string' && t ? get('SELECT * FROM users WHERE invite=? AND invite_exp>? AND active=1', sha(t), Date.now()) : null; need(u, 'اللينك ده انتهى أو اتستخدم. اطلب لينك جديد من المدير', 410); return u; }

const FILES = { '/': ['index.html', 'text/html'], '/invite': ['index.html', 'text/html'], '/app.js': ['app.js', 'text/javascript'], '/style.css': ['style.css', 'text/css'] };
async function body(req) {
  need((req.headers['content-type'] || '').startsWith('application/json'), 'طلب غير صحيح', 415);
  let s = 0; const a = []; for await (const x of req) { s += x.length; need(s < 1e5, 'الطلب كبير', 413); a.push(x); }
  let o; try { o = JSON.parse(Buffer.concat(a).toString()); } catch { } need(o && typeof o === 'object' && !Array.isArray(o), 'طلب غير صحيح'); return o;
}
export const server = http.createServer(async (req, res) => {
  const send = (code, o) => { res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }); res.end(JSON.stringify(o ?? { ok: true })); };
  try {
    res.setHeader('Content-Security-Policy', "default-src 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src https://fonts.gstatic.com; frame-ancestors 'none'; base-uri 'none'; form-action 'self'");
    res.setHeader('X-Content-Type-Options', 'nosniff'); res.setHeader('Referrer-Policy', 'no-referrer');
    let url; try { url = new URL(req.url, 'http://x'); } catch { return send(400, { error: 'طلب غير صحيح' }); }
    const f = FILES[url.pathname];
    if (f && req.method === 'GET') { res.writeHead(200, { 'Content-Type': f[1] + '; charset=utf-8', 'Cache-Control': 'no-cache' }); return res.end(fs.readFileSync(path.join(DIR, 'public', f[0]))); }
    const key = `${req.method} ${url.pathname}`; need(Object.hasOwn(routes, key), 'غير موجود', 404);
    const [level, fn] = routes[key];
    const sid = /(?:^|;\s*)sid=([\w-]+)/.exec(req.headers.cookie || '')?.[1];
    const me = sid ? get('SELECT u.* FROM sessions s JOIN users u ON u.id=s.user_id WHERE s.token=? AND s.exp>? AND u.active=1', sha(sid), Date.now()) : undefined;
    need(!level || me, 'سجّل الدخول الأول', 401); need(level < 2 || me.role === 'admin', 'غير مسموح', 403);
    const c = { req, res, url, sid, me, https: req.headers['x-forwarded-proto'] === 'https' };
    send(200, await fn(c, req.method === 'POST' ? await body(req) : null));
  } catch (e) { if (!(e instanceof Err)) console.error(e); if (!res.headersSent) send(e instanceof Err ? e.code : 500, { error: e instanceof Err ? e.message : 'حصل خطأ في السيرفر' }); }
});
server.listen(process.env.PORT ?? 8080, () => console.log('دوام شغال على بورت', server.address().port));
