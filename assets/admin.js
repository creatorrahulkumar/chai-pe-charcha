// Sardaarji counter: live orders, menu, customers and dues, walk-in meals.
{
const { CFG, sb, fdw, syncClock, esc, rs, fd, tm, ft, win, pastClose, today, toast, KUL, itTxt, itPlain, mealNow, fmtPh, cleanPh, validPh, wa, errMsg, missing } = CPC;
const main = document.getElementById('main'), nav = document.getElementById('nav'), hact = document.getElementById('hact');
document.body.classList.add('counter');

if (!sb) { main.innerHTML = missing; nav.hidden = true; } else {

const ST = ['Received', 'Cooking', 'Ready', 'Served'], NEXT = ['Start cooking', 'Mark ready', 'Mark served'];
const LSK = k => { try { return localStorage.getItem(k); } catch (e) { return null; } };
const LSS = (k, v) => { try { localStorage.setItem(k, v); } catch (e) {} };
const S = { mode: LSK('cpc-mode') || 'simple', lang: LSK('cpc-lang') || 'hi', more: false, sview: 'orders', auth: false, booting: true, busy: false, err: '', view: 'orders', meal: mealNow(), of: 'active',
            orders: [], menu: [], cust: [], set: null, q: '', cid: null, pd: null, sure: '', w: { phone: '', name: '', wing: '', flat: '' }, wcart: {} };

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
const norm = x => String(x || '').toLowerCase().replace(/[^a-z0-9]/g, '');
const ML = m => m === 'lunch' ? 'Lunch' : 'Dinner';
const wantsStop = c => !!(c.stop_requested_at && c.plan_active);
const wantsJoin = c => !!(c.join_requested_at && !c.plan_active);
const hasClaim = c => !!(c.claim && c.claim.status === 'pending');
const needsYou = c => wantsStop(c) || wantsJoin(c) || hasClaim(c);

// ---------- data ----------
async function loadOrders() {
  const { data, error } = await sb.from('cpc_orders')
    .select('*, c:cpc_customers(id,name,phone,wing,flat,plan_active)')
    .eq('day', today()).order('created_at');
  if (!error) S.orders = data;
}
async function loadMenu() { const { data } = await sb.from('cpc_menu').select('*').order('sort').order('name'); if (data) S.menu = data; }
async function loadCust() { const { data } = await sb.rpc('cpc_admin_customers'); if (data) S.cust = data; }
async function loadSet() { const [{ data }] = await Promise.all([sb.from('cpc_settings').select('*').single(), syncClock()]); if (data) S.set = data; }
async function refresh() { await Promise.all([loadOrders(), loadCust(), loadSet()]); await autoServe(); soft(); }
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
      if (p.eventType === 'INSERT' && p.new?.status === 0) { beep(); toast(t('newOrder')); }
      if (p.eventType === 'UPDATE' && p.new?.status === 9) {
        const o = order(p.new.id);
        if (o && o.status !== 9) { o.status = 9; toast(`${label(o.c)} cancelled their order`); }  // not one he cancelled himself
      }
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
  ${S.of === 'done' ? daySummary() : ''}
  ${list.length ? list.map(card).join('') : `<p class="empty">${S.of === 'active' ? 'All caught up. New orders appear here with a ding.' : 'Nothing served yet.'}</p>`}`;
}
// Whole day, both meals
function daySummary() {
  const all = S.orders.filter(o => o.status !== 9);
  const sum = f => all.reduce((s, o) => s + f(o), 0);
  const plan = sum(o => o.covered), extra = sum(o => o.extra), pend = sum(o => o.extra_paid ? 0 : o.extra);
  return `<div class="card"><b>Today so far · lunch + dinner</b><div class="stats"><div><small>Meals</small><b>${all.length}</b></div><div><small>From plans</small><b>${rs(plan)}</b></div><div><small>Extra / cash</small><b>${rs(extra)}</b></div></div>
    ${pend ? `<p class="err" style="margin-top:10px">${rs(pend)} of that still to collect</p>` : `<p class="mute" style="margin:10px 0 0;font-size:14px">All extras collected.</p>`}</div>`;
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
      .map(([k, l]) => `<label class="field">${l}<input type="time" data-set="${k}" value="${esc(String(S.set?.[k] || '').slice(0, 5))}"></label>`).join('')}</div>
</div>
  <div class="card"><b>Post the menu in the WhatsApp group</b><pre>${esc(shareTxt())}</pre>
    <div class="acts"><button class="btn" data-act="copy">Copy text</button><a class="btn pri" href="${esc(wa('', shareTxt()))}" target="_blank" rel="noopener">Open WhatsApp</a></div></div>`;
}

function peopleList() {
  const q = norm(S.q);
  const list = S.cust.filter(c => !q || [c.name, c.phone, loc(c), (c.wing || '') + (c.flat || ''), c.flat].some(f => norm(f).includes(q)))
    .sort((a, b) => (needsYou(b) - needsYou(a)) || (wantsStop(b) - wantsStop(a)) || ((b.due > 0) - (a.due > 0)) || ((a.plan_active ? a.days_left ?? 99 : 99) - (b.plan_active ? b.days_left ?? 99 : 99)));
  return list.map(c => {
    const has = c.plan_active && c.plan_start, flag = has && c.days_left <= 3;
    return `<div class="card"><button class="pbtn" data-act="person" data-id="${esc(c.id)}"><span class="row"><b>${esc(label(c))}</b><span>${wantsStop(c) ? '<span class="pill bad">Wants to stop</span> ' : ''}${hasClaim(c) ? '<span class="pill bad">Check plan details</span> ' : wantsJoin(c) ? '<span class="pill bad">Wants to join</span> ' : c.claim && c.claim.status === 'approved' && c.plan_active ? '<span class="pill">Added own plan</span> ' : ''}<span class="pill${has ? ' p' : ''}">${has ? 'Monthly' : 'Pay per meal'}</span></span></span>
    <small class="mute">${fmtPh(c.phone)} · See details →</small>
    ${has ? `<span class="meter"><i style="width:${Math.min(100, c.plan_paid ? c.used / c.plan_paid * 100 : 0)}%"></i></span>
      <span class="row"><small class="mute">${rs(Math.max(bal(c), 0))} left of ${rs(c.plan_paid)}</small><span class="pill${flag ? ' bad' : ''}">${c.days_left > 0 ? `Renews ${fd(c.renew_on)}` : 'Plan ended'}</span></span>` : ''}
    ${c.due ? `<span style="display:block;margin:8px 0 0;color:var(--bad);font-weight:600">${rs(c.due)} extra to collect</span>` : ''}</button>
    <div class="acts">${actions(c)}</div></div>`;
  }).join('') || `<p class="empty">${S.cust.length ? 'No one matches. Try just the flat number, like 804.' : 'Customers show up here after their first order.'}</p>`;
}
function actions(c, full) {
  const has = c.plan_active && c.plan_start, flag = has && c.days_left <= 3, b = Math.max(bal(c), 0);
  const endLbl = S.sure === 'end' + c.id ? `Tap again: end plan${b ? `, refund ${rs(b)}` : ''}` : `End plan${b ? ` · refund ${rs(b)}` : ''}`;
  return `<a class="btn" href="tel:+91${esc(c.phone)}">Call</a>
    ${flag || c.due ? `<a class="btn pri" href="${esc(wa(c.phone, remindMsg(c)))}" target="_blank" rel="noopener">Remind</a>` : ''}
    ${c.due ? `<button class="btn" data-act="collect" data-id="${esc(c.id)}">Got ${rs(c.due)}</button>` : ''}
    ${flag || !has ? `<button class="btn" data-act="renew" data-id="${esc(c.id)}">${has ? 'Renewed' : 'Start plan'} · ${rs(plan())}</button>` : ''}
    ${has && (full || wantsStop(c)) ? `<button class="btn${S.sure === 'end' + c.id ? ' pri' : ''}" data-act="endplan" data-id="${esc(c.id)}">${endLbl}</button>` : ''}
    ${full && c.has_pin ? `<button class="btn${S.sure === 'pin' + c.id ? ' pri' : ''}" data-act="resetpin" data-id="${esc(c.id)}">${S.sure === 'pin' + c.id ? 'Tap again to reset PIN' : 'Reset PIN'}</button>` : ''}`;
}
function peopleView() {
  if (S.cid) return personView();
  const subs = S.cust.filter(c => c.plan_active && c.plan_start);
  const soon = subs.filter(c => c.days_left <= 3).length, tot = S.cust.reduce((s, c) => s + (c.due || 0), 0), asks = S.cust.filter(needsYou).length;
  return `<h2>Customers</h2><div class="stats" style="margin:0 0 14px"><div><small>On plan</small><b>${subs.length}</b></div><div><small>${asks ? 'Need you' : 'Renewals due'}</small><b style="color:${asks ? 'var(--bad)' : 'inherit'}">${asks || soon}</b></div><div><small>To collect</small><b style="color:${tot ? 'var(--bad)' : 'inherit'}">${rs(tot)}</b></div></div>
  <input type="search" id="q" placeholder="Search flat (B804), name or number" value="${esc(S.q)}" aria-label="Search" style="width:100%;margin-bottom:12px">
  <div id="plist">${peopleList()}</div>`;
}
async function openPerson(id) {
  S.cid = id; S.pd = null; S.sure = ''; render(); window.scrollTo(0, 0);
  const [o, p] = await Promise.all([
    sb.from('cpc_orders').select('*').eq('customer_id', id).neq('status', 9).order('created_at', { ascending: false }).limit(300),
    sb.from('cpc_payments').select('*').eq('customer_id', id).order('created_at', { ascending: false }).limit(30)
  ]);
  if (S.cid !== id) return;
  S.pd = { orders: o.data || [], pays: p.data || [] }; soft();
}
function personView() {
  const c = custById(S.cid);
  if (!c) { S.cid = null; return peopleView(); }
  const has = c.plan_active && c.plan_start, b = Math.max(bal(c), 0);
  const head = `<button class="link" data-act="back" style="padding:0">← All customers</button>
    <h2 style="margin-top:6px">${esc(label(c))}</h2><p class="mute" style="margin:-8px 0 12px">${fmtPh(c.phone)} · ${c.pin_locked ? '<b style="color:var(--bad)">PIN locked (too many wrong tries)</b>' : c.has_pin ? 'PIN set' : 'No PIN yet'}${wantsStop(c) ? ` · <b style="color:var(--bad)">asked to stop on ${fd(String(c.stop_requested_at).slice(0, 10))}</b>` : ''}</p>`;
  const planCard = `<div class="card">${has
    ? `<div class="row"><small class="mute">Monthly plan · started ${fd(c.plan_start)}</small><span class="pill${c.days_left <= 3 ? ' bad' : ' p'}">${c.days_left > 0 ? `Renews ${fd(c.renew_on)}` : 'Plan ended'}</span></div>
       <div class="big">${rs(b)}</div><div class="meter"><i style="width:${Math.min(100, c.plan_paid ? c.used / c.plan_paid * 100 : 0)}%"></i></div>
       <small class="mute">${rs(c.used)} used of ${rs(c.plan_paid)} paid · covers ${rs(c.allow_lunch || 0)} at lunch, ${rs(c.allow_dinner || 0)} at dinner today</small>`
    : `<small class="mute">Pay per meal</small><div class="big">${rs(c.due)}</div><small class="mute">to collect</small>`}
    <div class="acts">${actions(c, true)}</div></div>`;
  const k = c.claim;
  const itemsTxt = x => Array.isArray(x.items) ? x.items.map(i => `${esc(i.name)}${i.qty > 1 ? ' × ' + i.qty : ''}`).join(', ') : esc(x.item || '');
  const note = k && k.status === 'approved' ? `<div class="card"><b>Plan details they added</b>
    <p class="mute" style="margin:4px 0 8px;font-size:14px">${(w => /^(Today|Yesterday)$/.test(w) ? w : 'On ' + w)(fdw(localDay(k.decided_at || k.created_at)))}, ${esc(c.name || 'they')} entered: plan started <b>${fd(k.plan_start)}</b>, paid <b>${rs(k.paid)}</b>, ${(k.meals || []).length} meal${(k.meals || []).length === 1 ? '' : 's'} worth <b>${rs(k.total)}</b> before using the app. These meals are in their list below.</p>
    <details><summary class="link" style="cursor:pointer">See what they entered</summary><ul class="log">${(k.meals || []).slice().reverse().map(x => `<li><span><b class="ml">${ML(x.meal)}</b>${fdw(x.day)} · ${itemsTxt(x)}</span><span class="r">${rs(x.amount)}</span></li>`).join('')}</ul></details></div>` : '';
  const claimCard = hasClaim(c) ? `<div class="card wwait"><b>Plan details to check</b>
    <p class="mute" style="margin:4px 0 8px;font-size:14px">${esc(c.name || 'They')} say${c.name ? 's' : ''} the plan started <b>${fd(k.plan_start)}</b>, paid <b>${rs(k.paid)}</b>, and had these meals before using the app:</p>
    ${(k.meals || []).length ? `<ul class="log">${k.meals.slice().reverse().map(x => `<li><span><b class="ml">${ML(x.meal)}</b>${fdw(x.day)} · ${itemsTxt(x)}</span><span class="r">${rs(x.amount)}</span></li>`).join('')}</ul>` : '<p class="mute">No meals yet.</p>'}
    ${(() => { let left = k.paid, plan = 0; (k.meals || []).forEach(x => { const v = Math.min(x.amount, cap(), Math.max(left, 0)); left -= v; plan += v; });
      return `<p style="margin:10px 0 0;font-size:14px"><b>${rs(plan)} from plan</b> · ${rs(k.total - plan)} extra (marked as already paid) · <b>${rs(Math.max(left, 0))} left</b> after approving</p>`; })()}
    <div class="acts"><button class="btn${S.sure === 'ok' + k.id ? ' tur' : ' pri'}" data-act="claimok" data-id="${k.id}">${S.sure === 'ok' + k.id ? 'Tap again to approve' : 'Approve'}</button>
      <button class="btn" data-act="claimno" data-id="${k.id}">Not correct</button><a class="btn" href="tel:+91${esc(c.phone)}">Call</a></div></div>`
    : wantsJoin(c) ? `<div class="card wwait"><b>Wants to join the monthly plan</b><p class="mute" style="margin:4px 0 0;font-size:14px">Asked on ${fd(String(c.join_requested_at).slice(0, 10))}. Once they pay ${rs(plan())}, tap Start plan.</p>
      <div class="acts"><button class="btn pri" data-act="renew" data-id="${esc(c.id)}">Got ${rs(plan())} · Start plan</button></div></div>` : '';
  if (!S.pd) return head + claimCard + planCard + note + '<p class="empty">Loading their meals…</p>';
  const os = S.pd.orders, inPlan = has ? os.filter(o => o.day >= c.plan_start) : os.filter(o => o.day >= monthAgo());
  const spent = inPlan.reduce((s, o) => s + o.total, 0), fav = {};
  os.forEach(o => o.items.forEach(i => { fav[i.name] = (fav[i.name] || 0) + i.qty; }));
  const top = Object.entries(fav).sort((x, y) => y[1] - x[1])[0];
  const days = [...new Set(os.map(o => o.day))];
  return head + claimCard + planCard + note + `<div class="stats" style="margin:0 0 6px"><div><small>${has ? 'Meals this plan' : 'Meals, 30 days'}</small><b>${inPlan.length}</b></div><div><small>Avg meal</small><b>${rs(inPlan.length ? spent / inPlan.length : 0)}</b></div><div><small>Favourite</small><b style="font-size:14px;white-space:normal">${top ? esc(top[0]) : '–'}</b></div></div>
  <h2 style="margin-top:18px">Meals</h2>
  ${days.length ? days.map(d => `<p class="day">${fdw(d)}</p><ul class="log">${os.filter(o => o.day === d).map(o => `<li><span><b class="ml">${ML(o.meal)}</b>${itTxt(o.items)} <small class="mute">· ${o.mode === 'dine' ? 'dine-in' : 'parcel'}</small></span><span class="r">${rs(o.total)}${o.extra ? `<br><small style="color:${o.extra_paid ? 'var(--ok)' : 'var(--bad)'}">+${rs(o.extra)} ${o.extra_paid ? 'paid' : 'due'}</small>` : ''}</span></li>`).join('')}</ul>`).join('') : '<p class="empty">No meals yet.</p>'}
  ${S.pd.pays.length ? `<h2 style="margin-top:22px">Payments</h2><ul class="log">${S.pd.pays.map(p => `<li><span>${fdw(localDay(p.created_at))} · ${p.kind === 'plan' ? 'Monthly plan' : p.kind === 'refund' ? 'Refund' : 'Extra'}</span><span class="r" style="color:${p.amount < 0 ? 'var(--bad)' : 'var(--ok)'}">${p.amount < 0 ? '−' : '+'}${rs(Math.abs(p.amount))}</span></li>`).join('')}</ul>` : ''}`;
}
const dkey = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const localDay = t => dkey(new Date(t));
const monthAgo = () => { const d = new Date(); d.setDate(d.getDate() - 30); return dkey(d); };

function wPreview(t) {
  const c = custByPh(cleanPh(S.w.phone));
  if (!onPlan(c)) return { cov: 0, ext: t };
  const cov = Math.min(t, Math.max(c['allow_' + S.meal] || 0, 0));
  return { cov, ext: t - cov };
}
function wMatch() {
  const p = cleanPh(S.w.phone), c = custByPh(p);
  if (c) return `<p class="banner">${esc(label(c))} · ${onPlan(c) ? `plan covers ${rs(c['allow_' + S.meal] || 0)} this ${Meal().toLowerCase()}` : 'pay per meal'}</p>`;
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
  <label class="field">Mobile number<div class="ph"><span>+91</span><input type="tel" id="wp" list="cl" inputmode="numeric" maxlength="14" autocomplete="off" value="${esc(S.w.phone)}" placeholder="8925XXXXXX"></div></label>
  <datalist id="cl">${S.cust.map(c => `<option value="${esc(c.phone)}">${esc(label(c))}</option>`).join('')}</datalist>
  <div id="wmatch">${wMatch()}</div>
  <div style="margin-top:14px">${mealTabs()}</div>
  <ul class="menu">${S.menu.filter(m => m.is_on && forMeal(m)).map(m => `<li><div><b>${esc(m.name)}</b><span class="pr">${rs(m.price)}</span></div>${stepper(m.id, S.wcart[m.id] || 0)}</li>`).join('')}</ul>
  <div id="wbar">${wBar()}</div>`;
}

// ================= Simple counter (Sardaarji's default) =================
const TX = {
  hi: { lunch: 'दोपहर', dinner: 'रात', open: 'ऑर्डर चालू हैं', closesAt: t => `${t} पर अपने आप बंद होंगे`, stop: 'बंद करें',
        closed: 'ऑर्डर बंद हैं', notYet: 'ऑर्डर अभी चालू नहीं हुए', openBtn: 'ऑर्डर चालू करें', open30: '30 मिनट के लिए चालू करें', plus30: '+30 मिनट',
        cook: 'बनाना है', fresh: 'नए ऑर्डर', ready: 'तैयार', readyBtn: 'तैयार ✓', plan: 'प्लान ✓', take: n => `₹${n} लेना है`, got: n => `₹${n} मिल गया ✓`,
        parcel: 'पार्सल', dine: 'यहीं खाएंगे', call: 'कॉल', cancel: 'रद्द', sure: 'पक्का रद्द?', none: 'अभी कोई नया ऑर्डर नहीं', noneReady: 'अभी कुछ तैयार नहीं',
        hisaab: 'आज का हिसाब', more: 'और', full: 'पूरा व्यू', menu: 'मेनू', people: 'ग्राहक', walkin: 'वॉक-इन', logout: 'लॉग आउट', close: 'बंद',
        doneMsg: f => `${f} तैयार`, paidMsg: n => `₹${n} मिल गया`, cancelMsg: f => `${f} का ऑर्डर रद्द`, total: 'कुल', planPaid: 'प्लान से', cash: 'नकद / अतिरिक्त', due: 'बाकी',
        nobody: 'आज अभी तक कोई ऑर्डर नहीं', allPaid: 'सब पैसे मिल गए ✓', back: '← वापस', newOrder: 'नया ऑर्डर!', meals: 'खाने' },
  en: { lunch: 'Lunch', dinner: 'Dinner', open: 'Orders are open', closesAt: t => `Closes by itself at ${t}`, stop: 'Stop',
        closed: 'Orders are closed', notYet: 'Orders not open yet', openBtn: 'Open orders', open30: 'Open for 30 minutes', plus30: '+30 min',
        cook: 'To cook', fresh: 'New orders', ready: 'Ready', readyBtn: 'Ready ✓', plan: 'Plan ✓', take: n => `₹${n} to collect`, got: n => `₹${n} received ✓`,
        parcel: 'Parcel', dine: 'Dine-in', call: 'Call', cancel: 'Cancel', sure: 'Sure? Cancel', none: 'No new orders right now', noneReady: 'Nothing ready yet',
        hisaab: "Today's summary", more: 'More', full: 'Full view', menu: 'Menu', people: 'Customers', walkin: 'Walk-in', logout: 'Log out', close: 'Close',
        doneMsg: f => `${f} ready`, paidMsg: n => `₹${n} received`, cancelMsg: f => `${f} order cancelled`, total: 'Total', planPaid: 'From plans', cash: 'Cash / extra', due: 'Still to collect',
        nobody: 'No orders yet today', allPaid: 'Everything collected ✓', back: '← Back', newOrder: 'New order!', meals: 'meals' } };
const t = k => TX[S.lang][k] ?? TX.en[k];
const flat = c => loc(c) || fmtPh(c?.phone) || '–';
function sCard(o) {
  const c = o.c || {}, sureC = S.sure === 'sc' + o.id;
  const money = o.extra ? (o.extra_paid ? `<span class="smoney ok">${t('got')(o.extra)}</span>` : `<button class="smoney bad" data-act="sxp" data-id="${o.id}">${t('take')(o.extra)}</button>`) : `<span class="smoney ok">${t('plan')}</span>`;
  return `<div class="scard"><div class="row"><span class="sflat">${esc(flat(c))}</span><span class="pill${o.mode === 'dine' ? '' : ' p'}">${o.mode === 'dine' ? t('dine') : t('parcel')}</span></div>
    <small class="mute">${esc(c.name || '')}${c.name ? ' · ' : ''}${tm(o.created_at)}</small>
    <p class="sitems">${itTxt(o.items)}</p>
    <div class="row">${money}<button class="slink${sureC ? ' warn' : ''}" data-act="scancel" data-id="${o.id}">${sureC ? t('sure') : t('cancel')}</button></div>
    <button class="sready" data-act="sready" data-id="${o.id}">${t('readyBtn')}</button></div>`;
}
function sReadyRow(o) {
  const c = o.c || {};
  return `<div class="srow"><span><b class="sflat sm">${esc(flat(c))}</b> <span class="mute">${itTxt(o.items)}</span></span>
    <span class="acts" style="margin:0">${o.extra && !o.extra_paid ? `<button class="smoney bad" data-act="sxp" data-id="${o.id}">${t('take')(o.extra)}</button>` : ''}
    ${c.phone ? `<a class="btn" href="tel:+91${esc(c.phone)}">${t('call')}</a>` : ''}</span></div>`;
}
function simpleView() {
  if (S.sview === 'hisaab') return hisaabView();
  const st = win(S.set, S.meal), L = live(), fresh = L.filter(o => o.status < 2), ready = L.filter(o => o.status === 2);
  const agg = {}; fresh.forEach(o => o.items.forEach(i => { agg[i.name] = (agg[i.name] || 0) + i.qty; }));
  const late = pastClose(S.set, S.meal);
  const sw = st === 'open'
    ? `<div class="sswitch on"><div><b>🟢 ${t('open')}</b><small>${t('closesAt')(tm(S.set[S.meal + '_until']))}</small></div>
        <div class="acts" style="margin:0"><button class="btn" data-act="win" data-v="extend">${t('plus30')}</button><button class="btn pri" data-act="win" data-v="stop">${t('stop')}</button></div></div>`
    : `<button class="sswitch off" data-act="win" data-v="open"${S.busy ? ' disabled' : ''}><div><b>🔴 ${st === 'closed' ? t('closed') : t('notYet')}</b><small>${late ? t('open30') : t('openBtn')} →</small></div></button>`;
  return `${S.more ? moreView() : ''}
  <div class="sbar"><div class="seg" role="group" style="margin:0;flex:1">${['lunch', 'dinner'].map(m => `<button data-act="meal" data-v="${m}" aria-pressed="${S.meal === m}">${t(m)}${win(S.set, m) === 'open' ? ' <i class="dot"></i>' : ''}</button>`).join('')}</div></div>
  ${sw}
  ${Object.keys(agg).length ? `<div class="scook"><span class="mute">${t('cook')}:</span> ${Object.entries(agg).sort((a, b) => b[1] - a[1]).map(([n, q]) => `<span><b>${q}</b> ${esc(n)}</span>`).join('')}</div>` : ''}
  <div class="slayout"><section><h2>${t('fresh')} · ${fresh.length}</h2>
    ${fresh.length ? `<div class="sgrid">${fresh.map(sCard).join('')}</div>` : `<p class="empty">${t('none')}</p>`}</section>
    <section class="sside"><h2>${t('ready')} · ${ready.length}</h2>
    ${ready.length ? ready.slice().reverse().map(sReadyRow).join('') : `<p class="empty" style="padding:16px">${t('noneReady')}</p>`}
    <button class="btn wide" data-act="shisaab">📒 ${t('hisaab')}</button></section></div>`;
}
function hisaabView() {
  const all = S.orders.filter(o => o.status !== 9);
  const sum = f => all.reduce((s, o) => s + f(o), 0);
  const plan = sum(o => o.covered), extra = sum(o => o.extra), pend = sum(o => o.extra_paid ? 0 : o.extra);
  const block = meal => { const os = all.filter(o => o.meal === meal); return os.length ? `<h2 style="margin-top:18px">${t(meal)} · ${os.length}</h2><ul class="log">${os.map(o => `<li><span><b class="sflat sm">${esc(flat(o.c))}</b> ${itTxt(o.items)}</span><span class="r">${rs(o.total)}<br><small style="color:${!o.extra ? 'var(--ok)' : o.extra_paid ? 'var(--ok)' : 'var(--bad)'}">${!o.extra ? t('plan') : o.extra_paid ? t('got')(o.extra) : t('take')(o.extra)}</small></span></li>`).join('')}</ul>` : ''; };
  return `<button class="link" data-act="sback" style="padding:0">${t('back')}</button><h2 style="margin-top:6px">📒 ${t('hisaab')} · ${fd(today())}</h2>
  <div class="stats"><div><small>${t('meals')}</small><b>${all.length}</b></div><div><small>${t('planPaid')}</small><b>${rs(plan)}</b></div><div><small>${t('cash')}</small><b>${rs(extra)}</b></div></div>
  ${pend ? `<p class="err" style="font-size:18px">${t('due')}: ${rs(pend)}</p>` : all.length ? `<p style="color:var(--ok);font-weight:700">${t('allPaid')}</p>` : ''}
  ${all.length ? block('lunch') + block('dinner') : `<p class="empty">${t('nobody')}</p>`}`;
}
function moreView() {
  return `<div class="card smore">${[['full', t('full')], ['menu', t('menu')], ['people', t('people')], ['walkin', t('walkin')], ['hisaab', t('hisaab')]]
    .map(([k, l]) => `<button class="btn" data-act="smore" data-v="${k}">${l}</button>`).join('')}
    <button class="btn" data-act="logout">${t('logout')}</button><button class="btn" data-act="smoreclose">${t('close')} ✕</button></div>`;
}
// Ready orders are marked served by themselves an hour after that meal's cutoff
let autoBusy = false;
async function autoServe() {
  if (autoBusy || !S.set) return;
  const ids = S.orders.filter(o => o.status === 2 && pastClose({ ...S.set, [o.meal + '_close']: addHour(S.set[o.meal + '_close']) }, o.meal)).map(o => o.id);
  if (!ids.length) return;
  autoBusy = true;
  const { error } = await sb.from('cpc_orders').update({ status: 3 }).in('id', ids);
  if (!error) S.orders.forEach(o => { if (ids.includes(o.id)) o.status = 3; });
  autoBusy = false;
}
const addHour = tt => { const [h, m] = String(tt || '23:00').split(':').map(Number); return `${Math.min(h + 1, 23)}:${String(m).padStart(2, '0')}:00`; };

function render() {
  document.body.classList.toggle('counter-simple', S.auth && S.mode === 'simple');
  window.CPC_UNDO = S.mode === 'simple' && S.lang === 'hi' ? 'वापस' : 'Undo';
  if (S.auth && S.mode === 'simple') {
    hact.innerHTML = `<button class="hbtn" data-act="lang">${S.lang === 'hi' ? 'EN' : 'हि'}</button> <button class="hbtn" data-act="smoreopen">${t('more')} ☰</button>`;
    nav.hidden = true; main.innerHTML = simpleView(); return;
  }
  hact.innerHTML = S.auth ? '<button class="hbtn" data-act="simple">Simple view</button> <button class="hbtn" data-act="logout">Log out</button>' : '';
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
async function markPaid(o, msg) {
  o.extra_paid = true; render();
  const [{ error }, pay] = await Promise.all([
    sb.from('cpc_orders').update({ extra_paid: true }).eq('id', o.id),
    sb.from('cpc_payments').insert({ customer_id: o.customer_id, kind: 'extra', amount: o.extra }).select('id').single()
  ]);
  if (error) { o.extra_paid = false; toast(errMsg(error)); render(); return; }
  loadCust().then(soft);
  toast(msg || `${rs(o.extra)} marked as paid`, async () => {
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
async function resetPin(c) {
  if (S.sure !== 'pin' + c.id) { S.sure = 'pin' + c.id; render(); setTimeout(() => { if (S.sure === 'pin' + c.id) { S.sure = ''; soft(); } }, 5000); return; }
  S.sure = '';
  const { error } = await sb.from('cpc_customers').update({ pin_hash: null, pin_fails: 0, pin_locked_until: null }).eq('id', c.id);
  if (error) { toast(errMsg(error)); return; }
  await loadCust(); render();
  toast(`PIN reset. ${label(c)} can pick a new one next time they open the app.`);
}
async function endPlan(c) {
  if (S.sure !== 'end' + c.id) { S.sure = 'end' + c.id; render(); setTimeout(() => { if (S.sure === 'end' + c.id) { S.sure = ''; soft(); } }, 5000); return; }
  S.sure = '';
  const refund = Math.max(bal(c), 0), prev = { plan_active: c.plan_active, stop_requested_at: c.stop_requested_at };
  const { error } = await sb.from('cpc_customers').update({ plan_active: false, stop_requested_at: null }).eq('id', c.id);
  if (error) { toast(errMsg(error)); return; }
  const pay = refund ? await sb.from('cpc_payments').insert({ customer_id: c.id, kind: 'refund', amount: -refund }).select('id').single() : {};
  await loadCust(); if (S.cid) openPerson(S.cid); else render();
  toast(`${label(c)}: plan ended${refund ? `. Refund ${rs(refund)}` : ''}`, async () => {
    await sb.from('cpc_customers').update(prev).eq('id', c.id);
    if (pay.data) await sb.from('cpc_payments').delete().eq('id', pay.data.id);
    await loadCust(); if (S.cid) openPerson(S.cid); else soft();
  });
}
async function renew(c) {
  const prev = { plan_active: c.plan_active, plan_start: c.plan_start, plan_started_at: c.plan_started_at ?? null, plan_paid: c.plan_paid, join_requested_at: c.join_requested_at ?? null };
  const { error } = await sb.from('cpc_customers').update({ plan_active: true, plan_start: today(), plan_started_at: new Date().toISOString(), plan_paid: plan(), stop_requested_at: null, join_requested_at: null }).eq('id', c.id);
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
  await syncClock(); S.set = data; render();
  const u = tm(data[S.meal + '_until']);
  if (S.mode === 'simple') toast(action === 'stop' ? t('closed') : `${t('open')} · ${t('closesAt')(u)}`);
  else toast(action === 'stop' ? `${Meal()} orders stopped` : action === 'extend' ? `Open till ${u}` : `${Meal()} orders are open till ${u}. Now post the menu.`);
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
  if (a === 'lang') { S.lang = S.lang === 'hi' ? 'en' : 'hi'; LSS('cpc-lang', S.lang); }
  else if (a === 'smoreopen') { S.more = !S.more; window.scrollTo(0, 0); }
  else if (a === 'smoreclose') S.more = false;
  else if (a === 'smore') { S.more = false; if (v === 'hisaab') { S.sview = 'hisaab'; } else { S.mode = 'full'; LSS('cpc-mode', 'full'); S.view = v === 'full' ? 'orders' : v; S.cid = null; if (v === 'people' || v === 'walkin') loadCust().then(soft); } window.scrollTo(0, 0); }
  else if (a === 'simple') { S.mode = 'simple'; LSS('cpc-mode', 'simple'); S.sview = 'orders'; window.scrollTo(0, 0); }
  else if (a === 'shisaab') { S.sview = 'hisaab'; window.scrollTo(0, 0); }
  else if (a === 'sback') { S.sview = 'orders'; window.scrollTo(0, 0); }
  else if (a === 'sready') { const o = order(id); if (o) return setStatus(o, 2, t('doneMsg')(flat(o.c))); }
  else if (a === 'sxp') { const o = order(id); if (o) return markPaid(o, t('paidMsg')(o.extra)); }
  else if (a === 'scancel') {
    const o = order(id); if (!o) return;
    if (S.sure !== 'sc' + id) { S.sure = 'sc' + id; render(); setTimeout(() => { if (S.sure === 'sc' + id) { S.sure = ''; soft(); } }, 5000); return; }
    S.sure = ''; return setStatus(o, 9, t('cancelMsg')(flat(o.c)));
  }
  else if (a === 'tab') { S.view = v; S.cid = null; S.sure = ''; window.scrollTo(0, 0); if (v === 'people' || v === 'walkin') loadCust().then(soft); }
  else if (a === 'person') return openPerson(id);
  else if (a === 'back') { S.cid = null; S.pd = null; window.scrollTo(0, 0); }
  else if (a === 'endplan') { const c = custById(id); if (c) return endPlan(c); }
  else if (a === 'resetpin') { const c = custById(id); if (c) return resetPin(c); }
  else if (a === 'claimok' || a === 'claimno') {
    const key = (a === 'claimok' ? 'ok' : 'no') + id;
    if (a === 'claimok' && S.sure !== key) { S.sure = key; render(); setTimeout(() => { if (S.sure === key) { S.sure = ''; soft(); } }, 5000); return; }
    S.sure = '';
    const { data, error } = await sb.rpc('cpc_admin_decide_claim', { p_claim: Number(id), p_approve: a === 'claimok' });
    if (error || data?.error) { toast(error ? errMsg(error) : data.error); return; }
    await loadCust(); if (S.cid) openPerson(S.cid); else render();
    toast(a === 'claimok' ? 'Approved. Their plan and meals are now in their wallet.' : 'Marked not correct. They can send it again.');
    return;
  }
  else if (a === 'meal') { S.meal = v; S.wcart = {}; }
  else if (a === 'of') S.of = v;
  else if (a === 'inc') S.wcart[id] = (S.wcart[id] || 0) + 1;
  else if (a === 'dec') { S.wcart[id] = (S.wcart[id] || 0) - 1; if (S.wcart[id] <= 0) delete S.wcart[id]; }
  else if (a === 'adv') { const o = order(id); if (o) return setStatus(o, o.status + 1, `${label(o.c)}: ${ST[o.status + 1]}`); }
  else if (a === 'cancel') { const o = order(id); if (o) return setStatus(o, 9, `${label(o.c)}: order cancelled`); }
  else if (a === 'xp') { const o = order(id); if (o) return markPaid(o); }
  else if (a === 'collect') { const c = custById(id); if (c) { await collect(c); if (S.cid) openPerson(S.cid); } return; }
  else if (a === 'renew') { const c = custById(id); if (c) { await renew(c); if (S.cid) openPerson(S.cid); } return; }
  else if (a === 'walk') return walkIn();
  else if (a === 'win') return setWin(v);
  else if (a === 'addm') return addDish();
  else if (a === 'copy') {
    try { await navigator.clipboard.writeText(shareTxt()); toast('Menu copied. Paste it in the group.'); }
    catch (err) { toast('Copy blocked. Long-press the text to copy it.'); }
    return;
  }
  else if (a === 'logout') {
    S.more = false;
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
