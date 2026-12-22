import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'dawam-')); process.env.PORT = '0'; process.env.SETUP_CODE = 'code';
const { server } = await import('../server.js'); const L = await import('../lib.js');
if (!server.listening) await new Promise(r => server.once('listening', r));
const base = `http://127.0.0.1:${server.address().port}`;
function client() { let ck = ''; return async (p, b) => { const r = await fetch(base + p, { method: b ? 'POST' : 'GET', headers: { cookie: ck, ...(b && { 'content-type': 'application/json' }) }, body: b && JSON.stringify(b) }); const s = r.headers.get('set-cookie'); if (s) ck = s.split(';')[0]; return { s: r.status, d: await r.json() }; }; }
test.after(() => server.close());
const today = L.local().date, near = { lat: 30.0444, lng: 31.2357, acc: 10 }, far = { lat: 30.06, lng: 31.2357, acc: 10 };

test('الوقت والمسافة والموبايل', () => {
  for (const d of ['2026-01-10', '2026-07-10', '2026-12-22']) { const l = L.local(L.toEpoch(d, '08:30')); assert.equal(l.date + l.time, d + '08:30'); }
  assert.ok(Math.abs(L.distance(near, far) - 1735) < 10);
  assert.equal(L.phone('+20 100 000 0001'), '01000000001'); assert.equal(L.phone('٠١٠٠٠٠٠٠٠٠١'), '01000000001'); assert.equal(L.phone('123'), null);
  assert.equal(L.isDate('2026-02-31'), false);
});
test('الدورة الكاملة', async () => {
  const A = client(), E = client(), E2 = client(), ok = async p => { const r = await p; assert.equal(r.s, 200, r.d.error); return r.d; };
  const no = async (p, s) => { const r = await p; assert.equal(r.s, s, JSON.stringify(r.d)); return r.d.error; };
  await no(A('/api/setup', { code: 'x', name: 'م', phone: '01000000009', password: '12345678' }), 403);
  await ok(A('/api/setup', { code: 'code', name: 'مدير', phone: '01000000009', password: '12345678' }));
  await no(E('/api/setup', { code: 'code', name: 'م', phone: '01000000008', password: '12345678' }), 403);
  const e = { name: 'موظف', phone: '01000000001', title: '', dept: '', shift_start: '08:30', shift_end: '15:30', leave_bal: 21, basic: 6000, allow: 0, start_date: today };
  const { id } = await ok(A('/api/admin/emps', e)); await no(A('/api/admin/emps', e), 400);
  const old = (await ok(A('/api/admin/invite', { id }))).token, { token } = await ok(A('/api/admin/invite', { id }));
  await no(E('/api/invite/check', { token: old }), 410);
  assert.equal((await ok(E('/api/invite/check', { token }))).name, 'موظف');
  await no(E('/api/invite/accept', { token, password: '123' }), 400);
  await ok(E('/api/invite/accept', { token, password: 'secret-pass' }));
  await no(E2('/api/invite/accept', { token, password: 'secret-pass' }), 410);
  await no(E2('/api/login', { phone: e.phone, password: 'wrong' }), 401); await ok(E2('/api/login', { phone: e.phone, password: 'secret-pass' }));
  for (const p of ['day', 'emps', 'audit', 'branches', 'leaves', 'news', 'report?ym=' + today.slice(0, 7)]) { await no(E('/api/admin/' + p), 403); await no(client()('/api/admin/' + p), 401); }
  await no(E(`/api/month?ym=${today.slice(0, 7)}&user=1`), 403);
  await no(E('/api/admin/att/undo-out', { user: id, date: today }), 403);
  // GPS
  assert.match(await no(E('/api/punch', { action: 'in', mode: 'office', ...near }), 400), /موقع الفرع/);
  await ok(A('/api/admin/branches', { name: 'الفرع', ...near, radius: 100 }));
  assert.match(await no(E('/api/punch', { action: 'in', mode: 'office', ...far }), 400), /متر/);
  await no(E('/api/punch', { action: 'in', mode: 'office', ...far, acc: 99999 }), 400);
  await no(E('/api/punch', { action: 'in', mode: 'office' }), 400);
  await ok(E('/api/punch', { action: 'in', mode: 'office', ...near })); await no(E('/api/punch', { action: 'in', mode: 'office', ...near }), 400);
  // انصراف بالغلط ثم إلغاؤه
  const first = (await ok(E('/api/home'))).rec.in;
  await ok(E('/api/punch', { action: 'out', ...far })); await no(E('/api/punch', { action: 'out', ...near }), 400);
  assert.equal((await ok(A('/api/admin/day'))).rows.find(r => r.id === id).flag, 'انصراف خارج النطاق');
  await ok(A('/api/admin/att/undo-out', { user: id, date: today }));
  const h = (await ok(E('/api/home'))).rec; assert.equal(h.out, null); assert.equal(h.in, first); assert.equal(h.edited, true);
  await no(A('/api/admin/att/undo-out', { user: id, date: today }), 400);
  await ok(E('/api/punch', { action: 'out', ...near }));
  // تعديل المواعيد
  const y = L.addDays(today, -1), ed = { user: id, date: y, in: '08:30', out: '15:30' };
  await no(A('/api/admin/att/edit', ed), 400); await no(A('/api/admin/att/edit', { ...ed, out: '08:00', reason: 'س' }), 400);
  await ok(A('/api/admin/att/edit', { ...ed, reason: 'نسي' }));
  const row = (await ok(A('/api/admin/day?date=' + y))).rows.find(r => r.id === id); assert.equal(row.inTime + row.outTime, '08:3015:30');
  await ok(A('/api/admin/att/edit', { user: id, date: y, remove: true, reason: 'س' }));
  assert.equal((await ok(A('/api/admin/audit'))).length, 3);
  // إجازة
  let mon = L.addDays(today, 7); while (L.weekday(mon) !== 1) mon = L.addDays(mon, 1);
  await ok(E('/api/leaves', { type: 'annual', from: mon, to: mon })); await no(E('/api/leaves', { type: 'sick', from: mon, to: mon }), 400);
  const lid = (await ok(A('/api/admin/leaves')))[0].id; await ok(A('/api/admin/leaves', { id: lid, ok: true })); await no(A('/api/admin/leaves', { id: lid, ok: true }), 400);
  assert.equal((await ok(E('/api/boot'))).me.leaveBal, 20);
  // إيقاف
  await ok(A('/api/admin/active', { id, active: false })); await no(E('/api/home'), 401); await no(E('/api/login', { phone: e.phone, password: 'secret-pass' }), 401);
  for (let i = 0; i < 9; i++) await E('/api/login', { phone: '01000000009', password: 'bad' }); await no(E('/api/login', { phone: '01000000009', password: '12345678' }), 429);
});
test('الراتب', () => {
  const u = { basic: 6000, allow: 0, shift_start: '09:00', shift_end: '17:00', start_date: '2026-12-01' };
  const m = L.month(u, '2026-12', [{ date: '2026-12-01', in_ts: L.toEpoch('2026-12-01', '09:30'), out_ts: L.toEpoch('2026-12-01', '18:00') }], [], '2026-12-03');
  assert.deepEqual([m.stats.present, m.stats.lateMin, m.stats.absent, m.stats.ot], [1, 30, 1, .5]);
  assert.equal(Math.round(L.payroll(u, m.stats).net), Math.round(6000 + .5 * 25 * 1.35 - 12.5 - 200 - 660));
});
