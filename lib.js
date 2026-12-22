// حسابات الوقت والمسافة والراتب — بدون قاعدة بيانات
export const TZ = process.env.APP_TZ || 'Africa/Cairo';
export const WEEKEND = [5, 6]; // الجمعة والسبت
export const GRACE = 15;
const fmt = new Intl.DateTimeFormat('en-CA', { timeZone: TZ, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' });
export function local(ts = Date.now()) {
  const p = Object.fromEntries(fmt.formatToParts(ts).map(x => [x.type, x.value]));
  return { date: `${p.year}-${p.month}-${p.day}`, time: `${p.hour}:${p.minute}`, min: +p.hour * 60 + +p.minute, asUTC: Date.UTC(+p.year, p.month - 1, +p.day, +p.hour, +p.minute, +p.second) };
}
export function toEpoch(date, hm) { // وقت محلي ← توقيت عالمي (مع مراعاة التوقيت الصيفي)
  const want = Date.parse(`${date}T${hm}:00Z`);
  let t = want;
  for (let i = 0; i < 2; i++) t += want - local(t).asUTC;
  return t;
}
export const isDate = s => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s) && !isNaN(Date.parse(s)) && new Date(s).toISOString().slice(0, 10) === s;
export const isTime = s => typeof s === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(s);
export const weekday = ds => new Date(ds + 'T00:00:00Z').getUTCDay();
export const addDays = (ds, n) => new Date(Date.parse(ds) + n * 864e5).toISOString().slice(0, 10);
export function workdays(a, b) { let n = 0; for (let d = a; d <= b; d = addDays(d, 1)) if (!WEEKEND.includes(weekday(d))) n++; return n; }
export const hmMin = t => { const [h, m] = t.split(':').map(Number); return h * 60 + m; };
export function distance(a, b) { // متر
  const r = Math.PI / 180, dLat = (b.lat - a.lat) * r, dLng = (b.lng - a.lng) * r;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.sin(dLng / 2) ** 2;
  return 2 * 6371000 * Math.asin(Math.min(1, Math.sqrt(h)));
}
export function lateMin(u, r) { if (!r?.in_ts) return 0; const m = local(r.in_ts).min, s = hmMin(u.shift_start); return m > s + GRACE ? m - s : 0; }
export const hours = r => r?.in_ts && r?.out_ts ? (r.out_ts - r.in_ts) / 36e5 : 0;
export const shiftHours = u => Math.max(1, (hmMin(u.shift_end) - hmMin(u.shift_start)) / 60);
export function dayStatus(u, ds, r, leave, today) {
  if (r) return lateMin(u, r) ? 'late' : 'present';
  if (ds < u.start_date) return 'before';
  if (leave) return 'leave';
  if (WEEKEND.includes(weekday(ds))) return 'weekend';
  return ds < today ? 'absent' : 'none';
}
export function month(u, ym, att, leaves, today = local().date) {
  const recs = new Map(att.map(r => [r.date, r])), days = [];
  const s = { present: 0, late: 0, lateMin: 0, absent: 0, leave: 0, unpaid: 0, hours: 0, ot: 0, work: 0 };
  for (let ds = ym + '-01'; ds.startsWith(ym) && ds <= today; ds = addDays(ds, 1)) {
    const r = recs.get(ds), l = leaves.find(x => x.status === 'approved' && x.from_date <= ds && x.to_date >= ds);
    const st = dayStatus(u, ds, r, l, today), wk = WEEKEND.includes(weekday(ds)), h = hours(r), lm = lateMin(u, r);
    if (!wk && st !== 'before') s.work++;
    if (r) { s.present++; if (lm) { s.late++; s.lateMin += lm; } s.hours += h; s.ot += Math.max(0, h - shiftHours(u)); }
    else if (st === 'leave' && !wk) { s.leave++; if (l.type === 'unpaid') s.unpaid++; }
    else if (st === 'absent') s.absent++;
    days.push({ date: ds, status: st, leave: st === 'leave' ? l.type : null, in: r?.in_ts ?? null, out: r?.out_ts ?? null, hours: h, late: lm, edited: !!r?.edited });
  }
  return { days: days.reverse(), stats: s };
}
export function payroll(u, s) {
  const day = u.basic / 30, hr = day / shiftHours(u), mn = hr / 60;
  const p = { basic: u.basic, allow: u.allow, ot: s.ot * hr * 1.35, late: s.lateMin * mn, absent: s.absent * day, unpaid: s.unpaid * day, ins: u.basic * .11 };
  p.net = p.basic + p.allow + p.ot - p.late - p.absent - p.unpaid - p.ins;
  return p;
}
export function phone(v) {
  let s = String(v ?? '').replace(/[٠-٩]/g, d => '٠١٢٣٤٥٦٧٨٩'.indexOf(d)).replace(/\D/g, '');
  if (s.startsWith('0020')) s = s.slice(4); else if (s.startsWith('20') && s.length === 12) s = s.slice(2);
  if (/^1\d{9}$/.test(s)) s = '0' + s;
  return /^01\d{9}$/.test(s) ? s : null;
}
