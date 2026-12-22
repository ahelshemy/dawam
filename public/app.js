const $ = s => document.querySelector(s), main = $('#main'), dlg = $('#dlg');
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
const TZ = 'Africa/Cairo', AR = 'ar-EG';
const num = n => Number(n || 0).toLocaleString(AR, { maximumFractionDigits: 1 }), money = n => Math.round(n).toLocaleString(AR) + ' ج.م';
const time = t => t ? new Date(t).toLocaleTimeString(AR, { timeZone: TZ, hour: '2-digit', minute: '2-digit' }) : '—';
const day = s => new Date(s + 'T00:00:00Z').toLocaleDateString(AR, { timeZone: 'UTC', weekday: 'short', day: 'numeric', month: 'short' });
const stamp = t => new Date(t).toLocaleString(AR, { timeZone: TZ, dateStyle: 'medium', timeStyle: 'short' });
const LT = { annual: 'سنوية', sick: 'مرضية', casual: 'عارضة', unpaid: 'بدون أجر' }, LS = { pending: ['قيد المراجعة', 'warn'], approved: ['مقبولة', 'ok'], rejected: ['مرفوضة', 'bad'] };
const MODES = { office: 'من المكتب', remote: 'عن بُعد', field: 'مأمورية' };
const ST = { present: ['حاضر', 'ok'], late: ['متأخر', 'warn'], leave: ['إجازة', 'mut'], weekend: ['عطلة', 'mut'], absent: ['غياب', 'bad'], none: ['لم يسجل', 'mut'], before: ['—', 'mut'] };
const S = { me: null, tab: 'home', sub: 'day', mode: 'office', ym: '', date: '', d: null };

async function api(p, b) {
  let r; try { r = await fetch('/api/' + p, b ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(b) } : {}); } catch { throw new Error('مفيش اتصال بالسيرفر'); }
  const d = await r.json().catch(() => ({ error: 'حصل خطأ في السيرفر' }));
  if (!r.ok) { if (r.status === 401 && S.me) { S.me = null; dlg.close(); auth(); } throw new Error(d.error); } return d;
}
function toast(t) { const e = $('#toast'); (dlg.open ? dlg : document.body).append(e); e.textContent = t; e.classList.add('on'); clearTimeout(toast.t); toast.t = setTimeout(() => e.classList.remove('on'), 3500); }
dlg.addEventListener('close', () => document.body.append($('#toast')));
function bind(f, fn) {
  f.addEventListener('submit', async e => {
    e.preventDefault(); const b = f.querySelector('[data-save]'), er = f.querySelector('.ferr'); if (b.disabled) return; er.textContent = ''; b.disabled = true;
    try { await fn(Object.fromEntries(new FormData(f))); } catch (x) { er.textContent = x.message; } b.disabled = false;
  });
}
function form(title, html, fn, save = 'حفظ') {
  document.body.append($('#toast'));
  dlg.innerHTML = `<form><h3>${title}</h3>${html}<p class="ferr" role="alert"></p><div class="acts"><button type="button" class="btn ghost" data-close>رجوع</button><button class="btn y" data-save>${save}</button></div></form>`;
  const f = dlg.firstChild; bind(f, async d => { await fn(d); dlg.close(); await load(); }); dlg.showModal(); return f;
}
const F = (n, l, v = '', t = 'text', x = '') => `<label>${l}<input name="${n}" type="${t}" value="${esc(v)}" ${x}></label>`;
function gps() { return new Promise((ok, no) => {
  if (!navigator.geolocation) return no(new Error('المتصفح مش بيدعم تحديد الموقع'));
  navigator.geolocation.getCurrentPosition(p => ok({ lat: p.coords.latitude, lng: p.coords.longitude, acc: p.coords.accuracy }), e => no(new Error(e.code === 1 ? 'اسمح للمتصفح بالوصول للموقع من إعدادات الموبايل وجرّب تاني' : 'مقدرناش نحدد موقعك. شغّل الـ GPS وجرّب تاني')), { enableHighAccuracy: true, timeout: 20000, maximumAge: 0 });
}); }

/* الدخول */
function auth(setup) {
  $('header').hidden = $('#nav').hidden = true;
  const logo = '<div class="logo"><i>د</i>دوام</div>', end = t => `<p class="ferr" role="alert"></p><button class="btn y" data-save>${t}</button></form>`, pass = (l, a) => F('password', l, '', 'password', `required autocomplete="${a}"`);
  const inv = location.pathname === '/invite' ? location.hash.slice(1) : '';
  const done = async () => { history.replaceState(null, '', '/'); await boot(); };
  if (inv) return api('invite/check', { token: inv }).then(u => {
    main.innerHTML = `<form class="auth">${logo}<h1>أهلًا ${esc(u.name)}</h1><p class="mut">اعمل كلمة سر لحسابك. بعد كده هتدخل برقم موبايلك <bdi>${esc(u.phone)}</bdi> وكلمة السر دي.</p><input type="hidden" name="username" value="${esc(u.phone)}">${pass('كلمة السر (8 حروف أو أكتر)', 'new-password')}${end('تفعيل الحساب')}`;
    bind(main.firstChild, async d => { await api('invite/accept', { token: inv, password: d.password }); await done(); });
  }, e => { main.innerHTML = `<div class="auth">${logo}<h1>اللينك مش شغال</h1><p>${esc(e.message)}</p><a class="btn" href="/">دخول برقم الموبايل</a></div>`; });
  main.innerHTML = setup ? `<form class="auth">${logo}<h1>إعداد حساب المدير</h1>${F('code', 'كود الإعداد (بيظهر في سجل السيرفر)', '', 'text', 'required')}${F('name', 'الاسم', '', 'text', 'required')}${F('phone', 'رقم الموبايل', '', 'tel', 'required')}${pass('كلمة السر (8 حروف أو أكتر)', 'new-password')}${end('إنشاء الحساب')}`
    : `<form class="auth">${logo}<h1>تسجيل الدخول</h1>${F('phone', 'رقم الموبايل', '', 'tel', 'required autocomplete="username"')}${pass('كلمة السر', 'current-password')}${end('دخول')}<p class="mut auth">نسيت كلمة السر؟ اطلب من المدير لينك جديد.</p>`;
  bind(main.querySelector('form'), async d => { await api(setup ? 'setup' : 'login', d); await done(); });
}
async function boot() {
  const b = await api('boot'); S.me = b.me;
  if (location.pathname === '/invite' || !b.me) return auth(b.setup);
  S.date = ''; S.ym ||= new Date().toLocaleDateString('en-CA', { timeZone: TZ }).slice(0, 7); if (b.me.role !== 'admin' && S.tab === 'hr') S.tab = 'home';
  $('header').hidden = $('#nav').hidden = false; await load();
}

/* الشاشات */
const stat = (v, l, c = '', k = '') => `<div class="stat ${k}"><b class="${c}">${v}</b><span>${l}</span></div>`;
const moveYm = n => { const [y, m] = S.ym.split('-').map(Number); S.ym = new Date(Date.UTC(y, m - 1 + n, 1)).toISOString().slice(0, 7); };
const ymNav = () => `<div class="bar"><button class="btn ghost" data-ym="-1" aria-label="الشهر السابق">›</button><b>${new Date(S.ym + '-01T00:00:00Z').toLocaleDateString(AR, { timeZone: 'UTC', month: 'long', year: 'numeric' })}</b><button class="btn ghost" data-ym="1" aria-label="الشهر التالي">‹</button></div>`;
const list = (a, f, none) => a.length ? `<div class="list">${a.map(f).join('')}</div>` : `<div class="empty">${none}</div>`;
const edited = r => r.edited ? ' <span class="tag">عدّله المدير</span>' : '';
const leaveInfo = l => `<b>إجازة ${LT[l.type]}</b><small>${day(l.from_date)} ← ${day(l.to_date)} · ${num(l.days)} يوم${l.reason ? ' · ' + esc(l.reason) : ''}</small>`;
const leaveTag = l => `<span class="tag ${LS[l.status][1]}">${LS[l.status][0]}</span>`;
function slip({ stats: s, pay: p }) {
  if (!p) return '<div class="empty">بيانات الراتب لسه ما اتسجلتش</div>'; const L = (a, b, c = '') => `<div><span>${a}</span><b class="${c}">${b}</b></div>`;
  return `<div class="slip">${L('الراتب الأساسي', money(p.basic))}${L('البدلات', money(p.allow))}${L(`إضافي (${num(s.ot)} ساعة)`, '+ ' + money(p.ot), 'ok')}${L(`تأخير (${num(s.lateMin)} دقيقة)`, '− ' + money(p.late), 'bad')}${L(`غياب (${num(s.absent)} يوم)`, '− ' + money(p.absent), 'bad')}${L(`بدون أجر (${num(s.unpaid)} يوم)`, '− ' + money(p.unpaid), 'bad')}${L('تأمينات (11%)', '− ' + money(p.ins), 'bad')}<div class="tot"><span>الصافي</span><span>${money(p.net)}</span></div></div>`;
}
const V = {
  home: ['home', d => { const r = d.rec, s = d.month.stats, late = d.month.days[0]?.late;
    return `<section class="hero"><div><p class="mut" style="margin:0">${day(d.today)}</p><h1>أهلًا ${esc(S.me.name.split(' ')[0])}</h1><div class="clock" id="clock"></div><div class="stats">${stat(time(r?.in), 'الحضور', '', 'key')}${stat(time(r?.out), 'الانصراف')}${stat(num(late), 'دقائق تأخير', late ? 'warn' : '')}${stat(num(S.me.leaveBal), 'رصيد الإجازات')}</div>${r ? edited(r) : ''}</div>
    <div>${!r ? `<button class="punch" data-act="in">تسجيل حضور<small>وردية ${esc(S.me.shiftStart)}</small></button><div class="chips mid">${Object.entries(MODES).map(([k, v]) => `<button class="chip" data-mode="${k}" aria-pressed="${S.mode === k}">${v}</button>`).join('')}</div>` : !r.out ? '<button class="punch out" data-act="out">تسجيل انصراف</button>' : '<div class="punch done">اكتمل يومك ✓<small>انصرفت بالغلط؟ كلّم المدير يلغيه</small></div>'}</div></section>
    <h2>هذا الشهر</h2><div class="stats">${stat(num(s.present), 'أيام حضور')}${stat(num(s.late), 'مرات تأخير', 'warn')}${stat(num(s.absent), 'أيام غياب', 'bad')}${stat(num(s.hours), 'ساعات عمل')}</div><h2>إعلانات الشركة</h2>${list(d.news, n => `<div class="row"><div class="grow">${esc(n.text)}<small>${stamp(n.ts)}</small></div></div>`, 'مفيش إعلانات')}`; }],
  log: [() => 'month?ym=' + S.ym, d => `<h1>سجل الحضور</h1>${ymNav()}<div class="stats">${stat(num(d.stats.present), 'حضور', '', 'key')}${stat(num(d.stats.lateMin), 'دقائق تأخير', 'warn')}${stat(num(d.stats.absent), 'غياب', 'bad')}${stat(num(d.stats.ot), 'ساعات إضافي')}</div>${list(d.days.filter(x => x.status !== 'before'), x => `<div class="row"><div class="grow"><b>${day(x.date)}</b><small>${x.in ? time(x.in) + ' ← ' + time(x.out) + (x.hours ? ` · ${num(x.hours)} ساعة` : '') : ''}</small></div>${edited(x)}<span class="tag ${ST[x.status][1]}">${ST[x.status][0]}</span></div>`, 'مفيش أيام في الشهر ده')}`],
  leave: ['leaves', d => `<div class="bar"><h1 class="grow">الإجازات</h1><button class="btn y" data-act="leave">+ طلب إجازة</button></div>${list(d, l => `<div class="row"><div class="grow">${leaveInfo(l)}</div>${leaveTag(l)}${l.status === 'pending' ? `<button class="btn sm ghost" data-act="cancel" data-id="${l.id}">إلغاء</button>` : ''}</div>`, 'لسه ما قدمتش أي طلب')}`],
  pay: [() => 'month?ym=' + S.ym, d => `<h1>مفردات الراتب</h1>${ymNav()}${slip(d)}<p class="mut">الشهر الجاري محسوب لحد النهارده.</p>`],
};
const H = {
  day: ['اليوم', () => 'admin/day' + (S.date ? '?date=' + S.date : ''), d => { const n = f => num(d.rows.filter(f).length); return `<div class="bar"><h1 class="grow">حضر ${n(r => r.in)} من ${num(d.rows.length)}</h1><input type="date" id="date" aria-label="اليوم" value="${d.date}" max="${d.today}"></div>
    ${d.branches ? '' : '<div class="note"><b>موقع الفرع لسه مش متسجل.</b> محدش يقدر يسجل «من المكتب» قبل ما تضيفه. <button class="btn sm y" data-sub="branches">إضافة الفرع</button></div>'}
    <div class="stats">${stat(n(r => r.status === 'present'), 'في الموعد', '', 'key')}${stat(n(r => r.status === 'late'), 'متأخر', 'warn')}${stat(n(r => r.status === 'leave'), 'إجازة')}${stat(n(r => ['none', 'absent'].includes(r.status)), 'لم يحضر', 'bad')}</div>
    ${list(d.rows, r => `<div class="row"><div class="grow"><b>${esc(r.name)}</b><small>${r.in ? `${time(r.in)} ← ${r.out ? time(r.out) : 'لسه موجود'} · ${MODES[r.mode]}${r.dist != null ? ` · على بعد ${num(r.dist)} م` : ''}` : esc(r.title)}</small>${r.flag ? `<small class="warn">${esc(r.flag)}</small>` : ''}</div>${edited(r)}<span class="tag ${ST[r.status][1]}">${ST[r.status][0]}${r.late ? ` ${num(r.late)} د` : ''}</span>${r.out && d.date === d.today ? `<button class="btn sm y" data-act="undo" data-id="${r.id}">إلغاء الانصراف</button>` : ''}<button class="btn sm ghost" data-act="edit" data-id="${r.id}">${r.in ? 'تعديل المواعيد' : 'إضافة حضور'}</button></div>`, 'مفيش موظفين')}`; }],
  emps: ['الموظفين', 'admin/emps', d => `<div class="bar"><h1 class="grow">الموظفين</h1><button class="btn y" data-act="emp">+ إضافة موظف</button></div>${list(d, e => `<div class="row"><div class="grow"><b>${esc(e.name)}</b><small><bdi>${esc(e.phone)}</bdi> · وردية <bdi>${e.shift_start}–${e.shift_end}</bdi></small></div><span class="tag ${!e.active ? 'bad' : e.joined ? 'ok' : 'warn'}">${!e.active ? 'موقوف' : e.joined ? 'مفعّل' : e.invited ? 'لينك لسه ما اتفتحش' : 'محتاج لينك'}</span>${e.active ? `<button class="btn sm y" data-act="invite" data-id="${e.id}">${e.joined ? 'لينك باسورد جديد' : 'لينك الدخول'}</button>` : ''}<button class="btn sm ghost" data-act="emp" data-id="${e.id}">تعديل</button></div>`, '')}`],
  branches: ['موقع الفرع', 'admin/branches', d => `<div class="bar"><h1 class="grow">موقع الفرع</h1><button class="btn y" data-act="branch">+ إضافة فرع</button></div>${list(d, b => `<div class="row"><div class="grow"><b>${esc(b.name)}</b><small>مسموح التسجيل لحد ${num(b.radius)} متر · <a href="https://www.google.com/maps?q=${b.lat},${b.lng}" target="_blank" rel="noopener">شوفه على الخريطة</a></small></div><button class="btn sm ghost" data-act="branch" data-id="${b.id}">تعديل</button><button class="btn sm ghost bad" data-act="delBranch" data-id="${b.id}">حذف</button></div>`, 'افتح الصفحة دي من موبايلك وإنت في الفرع، واضغط «إضافة فرع»')}`],
  req: ['الإجازات', 'admin/leaves', d => `<h1>طلبات الإجازة</h1>${list(d, l => `<div class="row"><div class="grow"><b>${esc(l.name)}</b><br>${leaveInfo(l)}</div>${leaveTag(l)}${l.status === 'pending' ? `<button class="btn sm" data-act="decide" data-ok="1" data-id="${l.id}">موافقة</button><button class="btn sm ghost" data-act="decide" data-id="${l.id}">رفض</button>` : ''}</div>`, 'مفيش طلبات')}`],
  rep: ['التقرير', () => 'admin/report?ym=' + S.ym, d => `<h1>التقرير الشهري</h1>${ymNav()}<div class="scroll"><table><tr><th>الموظف</th><th>حضور</th><th>دقائق تأخير</th><th>غياب</th><th>إجازة</th><th>ساعات</th><th>صافي</th><th></th></tr>${d.map(r => `<tr><td>${esc(r.name)}</td><td>${num(r.stats.present)}</td><td>${num(r.stats.lateMin)}</td><td>${num(r.stats.absent)}</td><td>${num(r.stats.leave)}</td><td>${num(r.stats.hours)}</td><td>${r.pay ? money(r.pay.net) : '—'}</td><td><button class="btn sm ghost" data-act="slip" data-id="${r.id}">القسيمة</button></td></tr>`).join('')}</table></div>`],
  news: ['الإعلانات', 'admin/news', d => `<div class="bar"><h1 class="grow">الإعلانات</h1><button class="btn y" data-act="news">+ إعلان</button></div>${list(d, n => `<div class="row"><div class="grow">${esc(n.text)}<small>${stamp(n.ts)}</small></div><button class="btn sm ghost" data-act="delNews" data-id="${n.id}">حذف</button></div>`, 'مفيش إعلانات')}`],
  audit: ['سجل التعديلات', 'admin/audit', d => { const t = x => x ? `${time(x.in)} ← ${time(x.out)}` : 'لا يوجد'; return `<h1>سجل التعديلات</h1>${list(d, a => `<div class="row"><div class="grow"><b>${esc(a.action)} — ${esc(a.name)}</b><small>يوم ${day(a.date)} · قبل: ${t(a.before)} · بعد: ${t(a.after)}</small><small>${esc(a.actor_name)} · ${stamp(a.ts)} · السبب: ${esc(a.reason)}</small></div></div>`, 'مفيش تعديلات')}`; }],
};
let seq = 0;
async function load() {
  if (!S.me) return; const n = ++seq, hr = S.tab === 'hr', [src, view] = hr ? H[S.sub].slice(1) : V[S.tab];
  const T = [['home', 'الرئيسية'], ['log', 'سجلي'], ['leave', 'الإجازات'], ['pay', 'الراتب']]; if (S.me.role === 'admin') T.push(['hr', 'الإدارة']);
  $('#nav').innerHTML = T.map(([k, l]) => `<button data-tab="${k}" aria-current="${S.tab === k}">${l}</button>`).join(''); $('#who').textContent = S.me.name;
  try { if (S.tab === 'home') { const b = await api('boot'); if (!b.me) return auth(b.setup); S.me = b.me; } const d = await api(typeof src === 'function' ? src() : src); if (n !== seq) return; S.d = d;
    main.innerHTML = (hr ? `<div class="chips">${Object.entries(H).map(([k, v]) => `<button class="chip" data-sub="${k}" aria-pressed="${S.sub === k}">${v[0]}</button>`).join('')}</div>` : '') + view(d); tick();
  } catch (e) { if (n === seq && S.me) main.innerHTML = `<div class="empty">${esc(e.message)}<br><button class="btn" data-act="reload">جرّب تاني</button></div>`; }
}
const tick = () => { const c = $('#clock'); if (c) c.textContent = new Date().toLocaleTimeString('en-GB', { timeZone: TZ }); }; setInterval(tick, 1000);
document.addEventListener('visibilitychange', () => { if (!document.hidden && S.me && !dlg.open) load(); });

/* الأفعال */
const row = id => S.d.find?.(x => x.id === +id) ?? S.d.rows?.find(x => x.id === +id);
const ask = (t, msg, fn, save) => form(t, `<p>${msg}</p>`, fn, save);
const A = {
  reload: load, logout: async () => { await api('logout', {}); S.me = null; S.tab = 'home'; auth(); },
  in: async b => { b.disabled = true; b.firstChild.textContent = 'جارِ تحديد موقعك…'; try { let p = {}; try { p = await gps(); } catch (e) { if (S.mode === 'office') throw e; } await api('punch', { action: 'in', mode: S.mode, ...p }); toast('تم تسجيل الحضور'); } finally { await load(); } },
  out: () => ask('تسجيل انصراف؟', 'متأكد إنك خلصت شغل النهارده؟', async () => { let p = {}; try { p = await gps(); } catch { } await api('punch', { action: 'out', ...p }); toast('تم تسجيل الانصراف'); }, 'أيوه، انصراف'),
  leave: () => form('طلب إجازة', `<label>النوع<select name="type">${Object.entries(LT).map(([k, v]) => `<option value="${k}">${v}</option>`).join('')}</select></label><div class="two">${F('from', 'من', '', 'date', 'required')}${F('to', 'إلى', '', 'date', 'required')}</div>${F('reason', 'السبب (اختياري)')}`, d => api('leaves', d), 'إرسال'),
  cancel: async (b, id) => { await api('leaves/cancel', { id }); await load(); },
  decide: async (b, id) => { await api('admin/leaves', { id, ok: !!b.dataset.ok }); await load(); },
  undo: (b, id) => { const r = row(id); form('إلغاء الانصراف', `<p>هيتلغي انصراف <b>${esc(r.name)}</b> الساعة ${time(r.out)}، ووقت الحضور هيفضل زي ما هو. الموظف يقدر يسجل انصراف تاني في معاده.</p>${F('reason', 'السبب', 'انصراف بالغلط')}`, async d => { await api('admin/att/undo-out', { user: id, date: S.d.date, reason: d.reason }); toast('تم إلغاء الانصراف'); }, 'إلغاء الانصراف'); },
  edit: (b, id) => { const r = row(id), date = S.d.date; const f = form(`مواعيد ${esc(r.name)}`, `<p class="mut">${day(date)} · سيب الانصراف فاضي لو لسه موجود</p><div class="two">${F('in', 'الحضور', r.inTime, 'time', 'required')}${F('out', 'الانصراف', r.outTime, 'time')}</div>${F('reason', 'سبب التعديل', '', 'text', 'required')}${r.in ? '<label style="display:flex;align-items:center;gap:8px"><input type="checkbox" name="remove" style="width:22px;min-height:22px">حذف حضور اليوم كله</label>' : ''}`, async d => { await api('admin/att/edit', { user: id, date, ...d, remove: !!d.remove }); toast('تم التعديل'); }); return f; },
  emp: (b, id) => { const e = id ? row(id) : { shift_start: '08:30', shift_end: '15:30', leave_bal: 21, start_date: new Date().toLocaleDateString('en-CA', { timeZone: TZ }) };
    const f = form(id ? 'تعديل موظف' : 'إضافة موظف', `${F('name', 'الاسم', e.name, 'text', 'required')}${F('phone', 'رقم الموبايل', e.phone, 'tel', 'required')}<div class="two">${F('title', 'المسمى الوظيفي', e.title)}${F('dept', 'القسم', e.dept)}</div><div class="two">${F('shift_start', 'بداية الوردية', e.shift_start, 'time', 'required')}${F('shift_end', 'نهاية الوردية', e.shift_end, 'time', 'required')}</div><div class="two">${F('basic', 'الراتب الأساسي', e.basic, 'number', 'min="0" step="any"')}${F('allow', 'البدلات', e.allow, 'number', 'min="0" step="any"')}</div><div class="two">${F('leave_bal', 'رصيد الإجازات', e.leave_bal, 'number', 'step="0.5" required')}${F('start_date', 'يتحسب الحضور من', e.start_date, 'date', 'required')}</div>${id && +id !== S.me.id ? `<button type="button" class="btn ghost" data-act="active" data-id="${id}" data-on="${e.active ? '' : 1}">${e.active ? 'إيقاف الموظف' : 'إعادة تفعيل'}</button>` : ''}`, d => api('admin/emps', { ...d, id: id || undefined })); return f; },
  active: async (b, id) => { if (!b.dataset.on && !b.dataset.sure) { b.dataset.sure = 1; b.textContent = 'اضغط تاني للتأكيد'; return; } await api('admin/active', { id, active: !!b.dataset.on }); dlg.close(); await load(); },
  invite: async (b, id) => { const r = await api('admin/invite', { id }), link = `${location.origin}/invite#${r.token}`, msg = `أهلًا ${r.name}، ده لينك دخولك على نظام دوام:\n${link}\nاللينك ليك إنت بس، وشغال مرة واحدة لمدة 7 أيام.`; await load();
    dlg.innerHTML = `<form method="dialog"><h3>لينك ${esc(r.name)}</h3><p class="mut">شغال مرة واحدة لمدة 7 أيام. أي لينك قديم للموظف ده اتلغى.</p><input readonly dir="ltr" aria-label="اللينك" value="${esc(link)}"><div class="acts"><button class="btn ghost">إغلاق</button><button type="button" class="btn ghost" data-act="copy">نسخ</button><a class="btn y" target="_blank" rel="noopener" href="https://wa.me/2${r.phone}?text=${encodeURIComponent(msg)}">إرسال واتساب</a></div></form>`; dlg.showModal(); },
  copy: async () => { const i = dlg.querySelector('input'); try { await navigator.clipboard.writeText(i.value); toast('تم النسخ'); } catch { i.select(); toast('انسخ اللينك المحدد'); } },
  branch: (b, id) => { const e = id ? row(id) : { name: 'الفرع الرئيسي', radius: 100 }; form(id ? 'تعديل الفرع' : 'إضافة فرع', `${F('name', 'اسم الفرع', e.name, 'text', 'required')}<button type="button" class="btn" data-act="here">استخدم موقعي الحالي</button><p class="mut" id="acc" style="margin:0">اضغط الزرار وإنت جوّه الفرع، أو اكتب الرقمين من خرائط جوجل.</p><div class="two">${F('lat', 'خط العرض', e.lat, 'text', 'required inputmode="decimal" dir="ltr"')}${F('lng', 'خط الطول', e.lng, 'text', 'required inputmode="decimal" dir="ltr"')}</div>${F('radius', 'المسافة المسموحة (متر)', e.radius, 'number', 'min="20" max="5000" required')}`, d => api('admin/branches', { ...d, id })); },
  here: async b => { b.disabled = true; b.textContent = 'جارِ التحديد…'; try { const p = await gps(), f = b.form; f.lat.value = p.lat.toFixed(6); f.lng.value = p.lng.toFixed(6); $('#acc').textContent = `تم. الدقة حوالي ${num(Math.round(p.acc))} متر${p.acc > 50 ? ' — ضعيفة، قرّب من شباك وجرّب تاني' : ''}`; } finally { b.disabled = false; b.textContent = 'استخدم موقعي الحالي'; } },
  delBranch: (b, id) => ask('حذف الفرع؟', 'الموظفين مش هيقدروا يسجلوا «من المكتب» فيه.', () => api('admin/branches/delete', { id }), 'حذف'),
  slip: async (b, id) => { const d = await api(`month?ym=${S.ym}&user=${id}`); dlg.innerHTML = `<form method="dialog"><h3>${esc(d.name)}</h3>${slip(d)}<div class="acts"><button class="btn">إغلاق</button></div></form>`; dlg.showModal(); },
  news: () => form('إعلان جديد', '<label>النص<textarea name="text" rows="4" required></textarea></label>', d => api('admin/news', d), 'نشر'), delNews: async (b, id) => { await api('admin/news/delete', { id }); await load(); },
};
document.addEventListener('click', async e => {
  const b = e.target.closest('button'); if (!b) return; const d = b.dataset;
  if ('close' in d) return dlg.close(); if (d.tab) { S.tab = d.tab; load(); } else if (d.sub) { S.sub = d.sub; load(); } else if (d.ym) { moveYm(+d.ym); load(); }
  else if (d.mode) { S.mode = d.mode; document.querySelectorAll('[data-mode]').forEach(x => x.setAttribute('aria-pressed', x === b)); }
  else if (d.act) try { await A[d.act](b, d.id); } catch (x) { toast(x.message); }
});
document.addEventListener('change', e => { if (e.target.id === 'date' && e.target.value) { S.date = e.target.value; load(); } });
addEventListener('hashchange', boot);
boot().catch(e => { main.innerHTML = `<div class="empty">${esc(e.message)}</div>`; });
