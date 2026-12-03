// Sardaarji counter: live orders, menu, customers and dues, walk-in meals.
{
const { CFG, sb, esc, rs, fd, tm, ft, win, pastClose, today, toast, KUL, itTxt, itPlain, mealNow, fmtPh, cleanPh, validPh, wa, errMsg, missing } = CPC;
const main = document.getElementById('main'), nav = document.getElementById('nav'), hact = document.getElementById('hact');

if (!sb) { main.innerHTML = missing; nav.hidden = true; } else {

const ST = ['Received', 'Cooking', 'Ready', 'Served'], NEXT = ['Start cooking', 'Mark ready', 'Mark served'];
const S = { auth: false, booting: true, busy: false, err: '', view: 'orders', meal: mealNow(), of: 'active',
            orders: [], menu: [], cust: [], set: null, q: '', w: { phone: '', name: '', wing: '', flat: '' }, wcart: {} };

const Meal = () => S.meal === 'lunch' ? 'Lunch' : 'Dinner';
const forMeal = m => m.meal === 'both' || m.meal === S.meal;
const item = id => S.menu.find(m => m.id === id);
const order = id => S.orders.find(o => String(o.id) === String(id));
const custById = id => S.cust.find(c => c.id === id);
const custByPh = p => S.cust.find(c => c.phone === p);
const loc = c => [c?.wing, c?.flat].filter(Boolean).join('-');
const label = c => c ? ([loc(c), c.name].filter(Boolean).join(' · ') || fmtPh(c.phone)) : 'Unknown';
const live = () => S.orders.filter(o => o.meal === S.meal);
const cap = () => S.set?.meal_cap ?? 100, plan = () => S.set?.plan_price ?? 3300;
const onPlan = c => !!(c && c.plan_active && c.plan_start && c.days_left > 0);
const bal = c => (c.plan_paid || 0) - (c.used || 0);

// ---------- data ----------
async function loadOrders() {
  const { data, error } = await sb.from('cpc_orders')
    .select('*, c:cpc_customers(id,name,phone,wing,flat,plan_active)')
    .eq('day', today()).order('created_at');
  if (!error) S.orders = data;
}
async function loadMenu() { const { data } = await sb.from('cpc_menu').select('*').order('sort').order('name'); if (data) S.menu = data; }
async function loadCust() { const { data } = await sb.rpc('cpc_admin_customers'); if (data) S.cust = data; }
async function loadSet() { const { data } = await sb.from('cpc_settings').select('*').single(); if (data) S.set = data; }
async function refresh() { await Promise.all([loadOrders(), loadCust(), loadSet()]); soft(); }
const soft = () => { const a = document.activeElement; if (a && /INPUT|SELECT|TEXTAREA/.test(a.tagName)) return; render(); };

let ac;
function beep() {
  try {
    ac = ac || new (window.AudioContext || window.webkitAudioContext)();
    const o = ac.createOscillator(), g = ac.createGain();
    o.frequency.value = 880; g.gain.setValueAtTime(0.25, ac.currentTime);
    g.gain.exponentialRampToValueAtTime(0.001, ac.currentTime + 0.5);
    o.connect(g).connect(ac.destination); o.start(); o.stop(ac.currentTime + 0.5);
  } catch (e) {}
}

let ch, rt, poll;
function goLive() {
  if (ch) return;
  ch = sb.channel('cpc-orders')
    .on('postgres_changes', { event: '*', schema: 'public', table: 'cpc_orders' }, p => {
      if (p.eventType === 'INSERT' && p.new?.status === 0) { beep(); toast('New order'); }
      clearTimeout(rt); rt = setTimeout(refresh, 400);
    }).subscribe();
  poll = setInterval(() => { if (document.visibilityState === 'visible') refresh(); }, 30000);
}

async function boot() {
  const { data: { session } } = await sb.auth.getSession();
  if (!session) { S.auth = false; S.booting = false; render(); return; }
  const { data: ok } = await sb.rpc('cpc_is_admin');
  if (!ok) { await sb.auth.signOut(); S.auth = false; S.booting = false; S.err = 'This login is not set up as the counter.'; render(); return; }
  S.auth = true;
  await Promise.all([loadOrders(), loadMenu(), loadCust(), loadSet()]);
  S.booting = false; goLive(); render();
}

// ---------- shared bits ----------
const mealTabs = () => `<div class="seg" role="group" aria-label="Meal">${['lunch', 'dinner'].map(m => `<button data-act="meal" data-v="${m}" aria-pressed="${S.meal === m}">${m === 'lunch' ? 'Lunch' : 'Dinner'}${win(S.set, m) === 'open' ? ' <i class="dot" aria-label="open"></i>' : ''}</button>`).join('')}</div>`;
const stepper = (id, q) => q
  ? `<div class="step"><button data-act="dec" data-id="${esc(id)}" aria-label="Remove one">−</button><span>${q}</span><button data-act="inc" data-id="${esc(id)}" aria-label="Add one">+</button></div>`
  : `<button class="add" data-act="inc" data-id="${esc(id)}">Add</button>`;
const chTxt = ({ cov, ext }) => cov ? `${rs(cov)} from plan` + (ext ? ` + ${rs(ext)} to collect` : '') : `${rs(ext)} to collect`;
const readyMsg = o => `Sat Sri Akal! Your ${o.meal} order from Chai pe Charcha is ready${o.mode === 'parcel' ? ' for pickup' : ''}: ${itPlain(o.items)}.` + (o.extra && !o.extra_paid ? ` Please bring ₹${o.extra}.` : '');
function remindMsg(c) {
  const d = c.due || 0, dl = c.days_left;
  let t = `Sat Sri Akal${c.name ? ' ' + c.name + ' ji' : ''}! Chai pe Charcha here. `;
  if (c.plan_active && c.plan_start) t += dl > 0 ? (dl <= 3 ? `Your monthly plan renews on ${fd(c.renew_on)}. Please pay ₹${plan()} to continue. ` : `Your plan has ₹${Math.max(bal(c), 0)} left. `) : `Your monthly plan has ended. Please pay ₹${plan()} to continue. `;
  if (d) t += `Extra due: ₹${d}. `;
  return t + 'Thank you!';
}

// ---------- views ----------
function loginView() {
  return `<form id="lf" class="card login">${KUL}<h2 style="text-align:center">Sardaarji counter</h2>
    <p class="mute" style="text-align:center;margin-top:0">Enter the counter password.</p>
    <input type="password" name="pw" autocomplete="current-password" aria-label="Password" style="width:100%">
    ${S.err ? `<p class="err">${esc(S.err)}</p>` : ''}
    <button class="btn pri wide"${S.busy ? ' disabled' : ''}>${S.busy ? 'Opening…' : 'Open counter'}</button></form>`;
}

function card(o) {
  const c = o.c || {}, x = o.status === 9;
  return `<div class="card${x ? ' off' : ''}"><div class="row"><b>${esc(label(c))}</b><span class="pill${o.mode === 'dine' ? '' : ' p'}">${o.mode === 'dine' ? 'Dine-in' : 'Parcel'}</span></div>
  <p class="items">${itTxt(o.items)}</p>
  <div class="row"><span><b>${rs(o.total)}</b> ${x ? '<span class="pill bad">Cancelled</span>' : o.extra ? `<span class="pill ${o.extra_paid ? 'ok' : 'bad'}">${rs(o.extra)} ${o.extra_paid ? 'paid' : 'to collect'}</span>` : '<span class="pill ok">On plan</span>'}</span><small class="mute">${tm(o.created_at)} · ${x ? 'Cancelled' : ST[o.status]}</small></div>
  ${x ? '' : `<div class="acts">
    ${o.status < 3 ? `<button class="btn ${o.status === 2 ? 'tur' : 'pri'}" data-act="adv" data-id="${o.id}">${NEXT[o.status]}</button>` : ''}
    ${c.phone ? `<a class="btn" href="tel:+91${esc(c.phone)}">Call</a>` : ''}
    ${o.status === 2 && c.phone ? `<a class="btn" href="${esc(wa(c.phone, readyMsg(o)))}" target="_blank" rel="noopener">WhatsApp</a>` : ''}
    ${o.extra && !o.extra_paid ? `<button class="btn" data-act="xp" data-id="${o.id}">Got ${rs(o.extra)}</button>` : ''}
    ${o.status < 2 ? `<button class="btn" data-act="cancel" data-id="${o.id}">Cancel</button>` : ''}</div>`}</div>`;
}
function windowCard() {
  const st = win(S.set, S.meal), nm = Meal(), u = S.set?.[S.meal + '_until'];
  if (st === 'open') return `<div class="card wopen"><div class="row"><b>${nm} orders are open</b><span class="pill ok">Live</span></div>
    <small class="mute">Closes by itself at ${esc(tm(u))}</small>
    <div class="acts"><a class="btn pri" href="${esc(wa('', shareTxt()))}" target="_blank" rel="noopener">Post menu on WhatsApp</a>
    <button class="btn" data-act="win" data-v="extend"${S.busy ? ' disabled' : ''}>+30 min</button>
    <button class="btn" data-act="win" data-v="stop"${S.busy ? ' disabled' : ''}>Stop orders</button></div></div>`;
  const late = pastClose(S.set, S.meal);
  return `<div class="card"><b>${nm} orders are ${st === 'closed' ? 'closed' : 'not open yet'}</b>
    <p class="mute" style="margin:4px 0 0;font-size:14px">${late ? `It's past the ${esc(ft(S.set?.[S.meal + '_close']))} cutoff. You can still open for 30 more minutes.` : `Check the menu first, then open. Orders close by themselves at ${esc(ft(S.set?.[S.meal + '_close']))}.`}</p>
    <button class="btn tur wide" data-act="win" data-v="open"${S.busy ? ' disabled' : ''}>${late ? 'Open for 30 minutes' : `Open ${nm.toLowerCase()} orders`}</button></div>`;
}
function ordersView() {
  const L = live(), act = L.filter(o => o.status < 3), done = L.filter(o => o.status >= 3).reverse();
  const list = S.of === 'active' ? act : done;
  const agg = {}; act.filter(o => o.status < 2).forEach(o => o.items.forEach(i => { agg[i.name] = (agg[i.name] || 0) + i.qty; }));
  return `<h2>${Meal()} orders · ${L.filter(o => o.status !== 9).length}</h2>${mealTabs()}
  ${windowCard()}
  ${Object.keys(agg).length ? `<p class="mute" style="margin:0 0 6px;font-size:14px">To cook now</p><div class="cook">${Object.entries(agg).sort((a, b) => b[1] - a[1]).map(([n, q]) => `<span><b>${q}</b>${esc(n)}</span>`).join('')}</div>` : ''}
  <div class="seg" role="group">${[['active', `Active (${act.length})`], ['done', 'Done']].map(([k, l]) => `<button data-act="of" data-v="${k}" aria-pressed="${S.of === k}">${l}</button>`).join('')}</div>
  ${list.length ? list.map(card).join('') : `<p class="empty">${S.of === 'active' ? 'All caught up. New orders appear here with a ding.' : 'Nothing served yet.'}</p>`}`;
}

function shareTxt() {
  const on = S.menu.filter(m => m.is_on && forMeal(m));
  const cut = win(S.set, S.meal) === 'open' ? tm(S.set[S.meal + '_until']) : ft(S.set?.[S.meal + '_close']);
  return `*Chai pe Charcha · ${Meal()} menu, ${fd(today())}*\n\n` + on.map(m => `• ${m.name}: ₹${m.price}`).join('\n') +
    `\n\nOrder here by ${cut}: ${location.origin}/\nNo need to message in the group 🙏`;
}
function menuView() {
  const rows = S.menu.filter(forMeal);
  return `<h2>Today's menu</h2>${mealTabs()}<p class="mute" style="font-size:14px;margin-top:0">Switch dishes on or off. Price changes save when you leave the box.</p>
  ${rows.map(m => `<div class="mrow${m.is_on ? '' : ' off'}"><div><b>${esc(m.name)}</b>${m.meal === 'both' ? '<small class="mute"> · lunch &amp; dinner</small>' : ''}</div>
    <input type="number" inputmode="numeric" data-price="${esc(m.id)}" value="${m.price}" aria-label="Price of ${esc(m.name)}">
    <label class="sw"><input type="checkbox" data-tog="${esc(m.id)}"${m.is_on ? ' checked' : ''} aria-label="${esc(m.name)} available"><i></i></label></div>`).join('')}
  <div class="card" style="margin-top:14px"><b>Add a dish</b><div class="form" style="margin-top:8px">
    <input type="text" id="nn" placeholder="Dish name" maxlength="60" aria-label="Dish name"><input type="number" id="np" placeholder="₹" inputmode="numeric" aria-label="Price">
    <select id="nm" aria-label="Meal"><option value="both">Lunch &amp; dinner</option><option value="lunch">Lunch only</option><option value="dinner">Dinner only</option></select>
    <button class="btn pri" data-act="addm">Add</button></div></div>
  <div class="card"><b>Timings</b><p class="mute" style="margin:4px 0 0;font-size:14px">PG mates see when the menu usually comes out. Orders close by themselves at the cutoff.</p>
    <div class="grid2">${[['lunch_from', 'Lunch menu around'], ['lunch_close', 'Lunch orders close'], ['dinner_from', 'Dinner menu around'], ['dinner_close', 'Dinner orders close']]
      .map(([k, l]) => `<label class="field">${l}<input type="time" data-set="${k}" value="${esc(String(S.set?.[k] || '').slice(0, 5))}"></label>`).join('')}</div></div>
  <div class="card"><b>Post the menu in the WhatsApp group</b><pre>${esc(shareTxt())}</pre>
    <div class="acts"><button class="btn" data-act="copy">Copy text</button><a class="btn pri" href="${esc(wa('', shareTxt()))}" target="_blank" rel="noopener">Open WhatsApp</a></div></div>`;
}

function peopleList() {
  const q = S.q.trim().toLowerCase();
  const list = S.cust.filter(c => !q || [c.name, c.phone, c.wing, c.flat, loc(c)].join(' ').toLowerCase().includes(q))
    .sort((a, b) => ((b.due > 0) - (a.due > 0)) || ((a.plan_active ? a.days_left ?? 99 : 99) - (b.plan_active ? b.days_left ?? 99 : 99)));
  return list.map(c => {
    const has = c.plan_active && c.plan_start, flag = has && c.days_left <= 3;
    return `<div class="card"><div class="row"><b>${esc(label(c))}</b><span class="pill${has ? ' p' : ''}">${has ? 'Monthly' : 'Pay per meal'}</span></div>
    <small class="mute">${fmtPh(c.phone)}</small>
    ${has ? `<div class="meter"><i style="width:${Math.min(100, c.plan_paid ? c.used / c.plan_paid * 100 : 0)}%"></i></div>
      <div class="row"><small class="mute">${rs(Math.max(bal(c), 0))} left of ${rs(c.plan_paid)}</small><span class="pill${flag ? ' bad' : ''}">${c.days_left > 0 ? `Renews ${fd(c.renew_on)}` : 'Plan ended'}</span></div>` : ''}
    ${c.due ? `<p style="margin:8px 0 0;color:var(--bad);font-weight:600">${rs(c.due)} extra to collect</p>` : ''}
    <div class="acts"><a class="btn" href="tel:+91${esc(c.phone)}">Call</a>
      ${flag || c.due ? `<a class="btn pri" href="${esc(wa(c.phone, remindMsg(c)))}" target="_blank" rel="noopener">Remind</a>` : ''}
      ${c.due ? `<button class="btn" data-act="collect" data-id="${esc(c.id)}">Got ${rs(c.due)}</button>` : ''}
      ${flag || !has ? `<button class="btn" data-act="renew" data-id="${esc(c.id)}">${has ? 'Renewed' : 'Start plan'} · ${rs(plan())}</button>` : ''}</div></div>`;
  }).join('') || `<p class="empty">${S.cust.length ? 'No one matches.' : 'Customers show up here after their first order.'}</p>`;
}
function peopleView() {
  const subs = S.cust.filter(c => c.plan_active && c.plan_start);
  const soon = subs.filter(c => c.days_left <= 3).length, tot = S.cust.reduce((s, c) => s + (c.due || 0), 0);
  return `<h2>Customers</h2><div class="stats" style="margin:0 0 14px"><div><small>On plan</small><b>${subs.length}</b></div><div><small>Renewals due</small><b>${soon}</b></div><div><small>To collect</small><b style="color:${tot ? 'var(--bad)' : 'inherit'}">${rs(tot)}</b></div></div>
  <input type="search" id="q" placeholder="Search flat, name or number" value="${esc(S.q)}" aria-label="Search" style="width:100%;margin-bottom:12px">
  <div id="plist">${peopleList()}</div>`;
}

function wPreview(t) {
  const c = custByPh(cleanPh(S.w.phone));
  if (!onPlan(c)) return { cov: 0, ext: t };
  const already = S.orders.filter(o => o.customer_id === c.id && o.meal === S.meal && o.status !== 9).reduce((a, o) => a + o.covered, 0);
  const cov = Math.min(t, Math.max(cap() - already, 0), Math.max(bal(c), 0));
  return { cov, ext: t - cov };
}
function wMatch() {
  const p = cleanPh(S.w.phone), c = custByPh(p);
  if (c) return `<p class="banner">${esc(label(c))} · ${onPlan(c) ? `${rs(Math.max(bal(c), 0))} left on plan` : 'pay per meal'}</p>`;
  if (validPh(p)) return `<p class="mute" style="font-size:14px;margin:10px 0 0">New customer. Wing and flat are optional here.</p>
    <div class="grid2"><label class="field">Wing<input type="text" data-w="wing" maxlength="10" value="${esc(S.w.wing)}"></label><label class="field">Flat no.<input type="text" data-w="flat" maxlength="10" value="${esc(S.w.flat)}"></label></div>
    <label class="field">Name<input type="text" data-w="name" maxlength="40" value="${esc(S.w.name)}"></label>`;
  return `<p class="mute" style="font-size:14px;margin:8px 0 0">Type their number. Saved customers pop up as you type.</p>`;
}
function wBar() {
  const n = Object.values(S.wcart).reduce((s, q) => s + q, 0);
  const t = Object.entries(S.wcart).reduce((s, [id, q]) => s + (item(id)?.price || 0) * q, 0);
  if (!n) return '';
  const ok = validPh(cleanPh(S.w.phone));
  return `<div class="cartbar"><div><b>${n} item${n > 1 ? 's' : ''} · ${rs(t)}</b><small>${ok ? chTxt(wPreview(t)) : 'Add their number first'}</small></div><button class="btn tur" data-act="walk"${!ok || S.busy ? ' disabled' : ''}>Log meal</button></div>`;
}
function walkView() {
  return `<h2>Log a walk-in meal</h2><p class="mute" style="margin-top:0;font-size:14px">For people eating at the canteen. It goes straight to their wallet.</p>
  <label class="field">Mobile number<div class="ph"><span>+91</span><input type="tel" id="wp" list="cl" inputmode="numeric" maxlength="14" autocomplete="off" value="${esc(S.w.phone)}" placeholder="98765 43210"></div></label>
  <datalist id="cl">${S.cust.map(c => `<option value="${esc(c.phone)}">${esc(label(c))}</option>`).join('')}</datalist>
  <div id="wmatch">${wMatch()}</div>
  <div style="margin-top:14px">${mealTabs()}</div>
  <ul class="menu">${S.menu.filter(m => m.is_on && forMeal(m)).map(m => `<li><div><b>${esc(m.name)}</b><span class="pr">${rs(m.price)}</span></div>${stepper(m.id, S.wcart[m.id] || 0)}</li>`).join('')}</ul>
  <div id="wbar">${wBar()}</div>`;
}

function render() {
  hact.innerHTML = S.auth ? '<button class="hbtn" data-act="logout">Log out</button>' : '';
  if (S.booting) { nav.hidden = true; main.innerHTML = '<p class="empty">Opening the counter…</p>'; return; }
  if (!S.auth) { nav.hidden = true; main.innerHTML = loginView(); return; }
  nav.hidden = false;
  const a = S.orders.filter(o => o.status < 3).length;
  nav.innerHTML = [['orders', 'Orders', a], ['menu', 'Menu'], ['people', 'Customers'], ['walkin', 'Walk-in']]
    .map(([k, l, b]) => `<button data-act="tab" data-v="${k}" aria-current="${k === S.view}">${l}${b ? `<em>${b}</em>` : ''}</button>`).join('');
  main.innerHTML = { orders: ordersView, menu: menuView, people: peopleView, walkin: walkView }[S.view]();
}

// ---------- actions ----------
async function setStatus(o, st, msg) {
  const prev = o.status; o.status = st; render();
  const { error } = await sb.from('cpc_orders').update({ status: st }).eq('id', o.id);
  if (error) { o.status = prev; toast(errMsg(error)); render(); return; }
  if (st === 9) loadCust().then(soft);
  toast(msg, async () => {
    o.status = prev; render();
    await sb.from('cpc_orders').update({ status: prev }).eq('id', o.id);
    if (st === 9) loadCust().then(soft);
  });
}
async function markPaid(o) {
  o.extra_paid = true; render();
  const [{ error }, pay] = await Promise.all([
    sb.from('cpc_orders').update({ extra_paid: true }).eq('id', o.id),
    sb.from('cpc_payments').insert({ customer_id: o.customer_id, kind: 'extra', amount: o.extra }).select('id').single()
  ]);
  if (error) { o.extra_paid = false; toast(errMsg(error)); render(); return; }
  loadCust().then(soft);
  toast(`${rs(o.extra)} marked as paid`, async () => {
    o.extra_paid = false; render();
    await sb.from('cpc_orders').update({ extra_paid: false }).eq('id', o.id);
    if (pay.data) await sb.from('cpc_payments').delete().eq('id', pay.data.id);
    loadCust().then(soft);
  });
}
async function collect(c) {
  const amt = c.due;
  const { data, error } = await sb.from('cpc_orders').update({ extra_paid: true })
    .eq('customer_id', c.id).gt('extra', 0).eq('extra_paid', false).neq('status', 9).select('id');
  if (error) { toast(errMsg(error)); return; }
  const pay = await sb.from('cpc_payments').insert({ customer_id: c.id, kind: 'extra', amount: amt }).select('id').single();
  await refresh();
  toast(`${rs(amt)} collected from ${label(c)}`, async () => {
    const ids = (data || []).map(r => r.id);
    if (ids.length) await sb.from('cpc_orders').update({ extra_paid: false }).in('id', ids);
    if (pay.data) await sb.from('cpc_payments').delete().eq('id', pay.data.id);
    await refresh();
  });
}
async function renew(c) {
  const prev = { plan_active: c.plan_active, plan_start: c.plan_start, plan_paid: c.plan_paid };
  const { error } = await sb.from('cpc_customers').update({ plan_active: true, plan_start: today(), plan_paid: plan() }).eq('id', c.id);
  if (error) { toast(errMsg(error)); return; }
  const pay = await sb.from('cpc_payments').insert({ customer_id: c.id, kind: 'plan', amount: plan() }).select('id').single();
  await loadCust(); render();
  toast(`${label(c)}: plan started today`, async () => {
    await sb.from('cpc_customers').update(prev).eq('id', c.id);
    if (pay.data) await sb.from('cpc_payments').delete().eq('id', pay.data.id);
    await loadCust(); soft();
  });
}
async function walkIn() {
  const p = cleanPh(S.w.phone);
  if (!validPh(p) || S.busy) return;
  S.busy = true; render();
  const { error } = await sb.rpc('cpc_admin_walkin', {
    p_phone: p, p_name: S.w.name, p_wing: S.w.wing, p_flat: S.w.flat, p_meal: S.meal,
    p_items: Object.entries(S.wcart).map(([id, qty]) => ({ id, qty }))
  });
  S.busy = false;
  if (error) { toast(errMsg(error)); render(); return; }
  const who = custByPh(p) ? label(custByPh(p)) : fmtPh(p);
  S.wcart = {}; S.w = { phone: '', name: '', wing: '', flat: '' };
  await refresh(); render();
  toast(`Meal logged for ${who}`);
}
async function setWin(action) {
  if (S.busy) return;
  S.busy = true; render();
  const { data, error } = await sb.rpc('cpc_admin_window', { p_meal: S.meal, p_action: action });
  S.busy = false;
  if (error || !data) { toast(errMsg(error)); render(); return; }
  S.set = data; render();
  const u = tm(data[S.meal + '_until']);
  toast(action === 'stop' ? `${Meal()} orders stopped` : action === 'extend' ? `Open till ${u}` : `${Meal()} orders are open till ${u}. Now post the menu.`);
}
async function addDish() {
  const name = document.getElementById('nn').value.trim(), price = +document.getElementById('np').value, meal = document.getElementById('nm').value;
  if (!name || !(price > 0)) { toast('Add a dish name and a price'); return; }
  const { data, error } = await sb.from('cpc_menu').insert({ name, price, meal, sort: 100 + S.menu.length }).select().single();
  if (error) { toast(errMsg(error)); return; }
  S.menu.push(data); render();
  toast(`${name} added`, async () => { await sb.from('cpc_menu').delete().eq('id', data.id); S.menu = S.menu.filter(m => m.id !== data.id); render(); });
}

document.addEventListener('click', async e => {
  const b = e.target.closest('[data-act]'); if (!b) return;
  const a = b.dataset.act, v = b.dataset.v, id = b.dataset.id;
  if (ac && ac.state === 'suspended') ac.resume();
  if (a === 'tab') { S.view = v; window.scrollTo(0, 0); if (v === 'people' || v === 'walkin') loadCust().then(soft); }
  else if (a === 'meal') { S.meal = v; S.wcart = {}; }
  else if (a === 'of') S.of = v;
  else if (a === 'inc') S.wcart[id] = (S.wcart[id] || 0) + 1;
  else if (a === 'dec') { S.wcart[id] = (S.wcart[id] || 0) - 1; if (S.wcart[id] <= 0) delete S.wcart[id]; }
  else if (a === 'adv') { const o = order(id); if (o) return setStatus(o, o.status + 1, `${label(o.c)}: ${ST[o.status + 1]}`); }
  else if (a === 'cancel') { const o = order(id); if (o) return setStatus(o, 9, `${label(o.c)}: order cancelled`); }
  else if (a === 'xp') { const o = order(id); if (o) return markPaid(o); }
  else if (a === 'collect') { const c = custById(id); if (c) return collect(c); }
  else if (a === 'renew') { const c = custById(id); if (c) return renew(c); }
  else if (a === 'walk') return walkIn();
  else if (a === 'win') return setWin(v);
  else if (a === 'addm') return addDish();
  else if (a === 'copy') {
    try { await navigator.clipboard.writeText(shareTxt()); toast('Menu copied. Paste it in the group.'); }
    catch (err) { toast('Copy blocked. Long-press the text to copy it.'); }
    return;
  }
  else if (a === 'logout') {
    await sb.auth.signOut(); if (ch) { sb.removeChannel(ch); ch = null; } clearInterval(poll);
    S.auth = false; S.err = '';
  }
  render();
});

document.addEventListener('submit', async e => {
  if (e.target.id !== 'lf') return;
  e.preventDefault();
  try { ac = ac || new (window.AudioContext || window.webkitAudioContext)(); } catch (err) {}
  const pw = new FormData(e.target).get('pw');
  if (!pw) return;
  S.busy = true; S.err = ''; render();
  const { error } = await sb.auth.signInWithPassword({ email: CFG.adminEmail, password: String(pw) });
  S.busy = false;
  if (error) { S.err = /invalid/i.test(error.message) ? 'Wrong password. Try again.' : errMsg(error); render(); return; }
  S.booting = true; render(); await boot();
});

document.addEventListener('change', async e => {
  const t = e.target;
  if (t.dataset.tog) {
    const m = item(t.dataset.tog); m.is_on = t.checked; render();
    const { error } = await sb.from('cpc_menu').update({ is_on: m.is_on }).eq('id', m.id);
    if (error) { m.is_on = !m.is_on; toast(errMsg(error)); render(); return; }
    toast(`${m.name} is ${m.is_on ? 'on' : 'off'} the menu`);
  } else if (t.dataset.set) {
    const k = t.dataset.set, v = t.value;
    if (!/^\d{2}:\d{2}$/.test(v)) return;
    const old = S.set[k]; S.set[k] = v + ':00';
    const { error } = await sb.from('cpc_settings').update({ [k]: v }).eq('id', 1);
    if (error) { S.set[k] = old; toast(errMsg(error)); soft(); return; }
    toast(`Saved: ${ft(v)}`);
  } else if (t.dataset.price) {
    const m = item(t.dataset.price), p = Math.round(+t.value);
    if (!(p > 0) || p === m.price) { t.value = m.price; return; }
    const old = m.price; m.price = p;
    const { error } = await sb.from('cpc_menu').update({ price: p }).eq('id', m.id);
    if (error) { m.price = old; t.value = old; toast(errMsg(error)); return; }
    toast(`${m.name} is now ${rs(p)}`); soft();
  }
});

document.addEventListener('input', e => {
  const t = e.target;
  if (t.id === 'q') { S.q = t.value; document.getElementById('plist').innerHTML = peopleList(); }
  else if (t.id === 'wp') {
    S.w.phone = t.value;
    document.getElementById('wmatch').innerHTML = wMatch();
    document.getElementById('wbar').innerHTML = wBar();
  } else if (t.dataset.w) { S.w[t.dataset.w] = t.value; }
});

document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && S.auth) refresh(); });

render();
boot();
}
}
