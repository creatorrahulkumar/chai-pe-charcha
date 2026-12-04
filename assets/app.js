// PG mate app: menu, order tracking, wallet.
{
const { sb, dk, fdw, syncClock, pastClose, today, esc, rs, fd, tm, ft, win, monthName, toast, KUL, itTxt, mealNow, fmtPh, cleanPh, validPh, errMsg, missing } = CPC;
const main = document.getElementById('main'), nav = document.getElementById('nav');

if (!sb) { main.innerHTML = missing; } else {

const LS = 'cpc-me', ST = ['Received', 'Cooking', 'Ready', 'Served'];
let me = null;
try { me = JSON.parse(localStorage.getItem('cpc-me')); } catch (e) {}
const S = { view: 'menu', back: 'menu', meal: mealNow(), mode: 'parcel', cart: {}, menu: [], set: null, my: null,
            loading: true, err: '', busy: false, pending: false, formErr: '', open: {}, picked: false, askStop: false, sure: null, cl: null };

const Meal = () => S.meal === 'lunch' ? 'Lunch' : 'Dinner';
const other = () => S.meal === 'lunch' ? 'dinner' : 'lunch';
const until = () => S.set?.[S.meal + '_until'];
// Jump to whichever meal is open, unless the person picked a tab themselves
function autoMeal() {
  if (S.picked || !S.set) return;
  if (win(S.set, S.meal) !== 'open' && win(S.set, other()) === 'open') { S.meal = other(); S.cart = {}; }
}
async function loadSet() { const [{ data }] = await Promise.all([sb.from('cpc_settings').select('*').single(), syncClock()]); if (data) { S.set = data; autoMeal(); } }
const forMeal = m => m.meal === 'both' || m.meal === S.meal;
const item = id => S.menu.find(m => m.id === id);
const cartTot = () => Object.entries(S.cart).reduce((s, [id, q]) => s + (item(id)?.price || 0) * q, 0);
const cartN = () => Object.values(S.cart).reduce((s, q) => s + q, 0);
const etaMin = o => { const b = S.set?.eta_base ?? 10, p = S.set?.eta_per_order ?? 3; return (o.status === 1 ? Math.ceil(b / 2) : b) + (o.ahead || 0) * p; };
const onPlan = () => { const c = S.my?.customer; return !!(c && c.plan_active && c.plan_start && c.days_left > 0); };

const cap = () => S.set?.meal_cap ?? 100;
const allow = meal => onPlan() ? Math.max(S.my.allow?.[meal || S.meal] ?? 0, 0) : 0;
function preview(t) {
  const cov = Math.min(t, allow());
  return { cov, ext: t - cov };
}
const ML = m => m === 'lunch' ? 'Lunch' : 'Dinner';
// Last order whose dishes are all on this meal's menu right now
function lastOrder() {
  const o = (S.my?.log || []).find(x => x.meal === S.meal && x.status !== 9);
  if (!o || !o.items?.length || !o.items.every(i => item(i.id) && forMeal(item(i.id)))) return null;
  return o;
}
const chTxt = ({ cov, ext }) => cov ? `${rs(cov)} from your plan` + (ext ? ` + ${rs(ext)} to pay` : '') : `${rs(ext)} to pay at the counter`;

async function loadBase() {
  const [m, s] = await Promise.all([
    sb.from('cpc_menu').select('*').eq('is_on', true).order('sort').order('name'),
    sb.from('cpc_settings').select('*').single()
  ]);
  if (m.error || s.error) { S.err = 'Could not load the menu. Check your internet and try again.'; }
  else {
    S.err = ''; S.menu = m.data; S.set = s.data;
    for (const id of Object.keys(S.cart)) if (!item(id) || !forMeal(item(id))) delete S.cart[id];
    autoMeal();
  }
  S.loading = false;
}
const signed = () => !!(me?.phone && me?.pin);
const saveMe = () => { try { localStorage.setItem(LS, JSON.stringify(me)); } catch (e) {} };
// Every PG mate call sends the phone number and its PIN. A wrong or reset PIN signs this phone out.
async function call(fn, args) {
  const { data, error } = await sb.rpc(fn, { p_phone: me.phone, p_pin: me.pin, ...args });
  if (error) return { error };
  if (data && data.error) {
    if (data.code === 'pin' || data.code === 'login') {
      me.pin = ''; saveMe(); S.my = null; S.open = {};
      S.formErr = data.code === 'pin' ? 'Your PIN did not match. Please enter it again.' : 'Please enter your PIN again. If you forgot it, ask Sardaarji to reset it.';
      if (S.view !== 'me') { S.back = S.view; S.view = 'me'; }
    }
    return { error: { message: data.error, code: data.code } };
  }
  return { data };
}
async function loadMy() {
  if (!signed()) return;
  const { data, error } = await call('cpc_my', {});
  if (!error) S.my = data;
}

const mealTabs = () => `<div class="seg" role="group" aria-label="Meal">${['lunch', 'dinner'].map(m => `<button data-act="meal" data-v="${m}" aria-pressed="${S.meal === m}">${m === 'lunch' ? 'Lunch' : 'Dinner'}${win(S.set, m) === 'open' ? ' <i class="dot" aria-label="open"></i>' : ''}</button>`).join('')}</div>`;
const stepper = (id, q) => q
  ? `<div class="step"><button data-act="dec" data-id="${esc(id)}" aria-label="Remove one">−</button><span>${q}</span><button data-act="inc" data-id="${esc(id)}" aria-label="Add one">+</button></div>`
  : `<button class="add" data-act="inc" data-id="${esc(id)}">Add</button>`;
const whoRow = () => me?.phone
  ? `<div class="who"><span class="chip">${esc(me.wing)}-${esc(me.flat)} · ${fmtPh(me.phone)}</span><button class="link" data-act="edit">${me.pin ? 'Edit' : 'Enter your PIN'}</button></div>`
  : `<div class="who"><button class="link" data-act="edit">Add your wing, flat and number</button></div>`;

function menuView() {
  if (S.loading) return `<p class="empty">Loading today's menu…</p>`;
  if (S.err) return `<div class="empty"><p>${esc(S.err)}</p><button class="btn pri" data-act="retry">Try again</button></div>`;
  const st = win(S.set, S.meal), nm = Meal(), items = S.menu.filter(forMeal), t = cartTot(), n = cartN();
  const act = (S.my?.today || []).find(o => o.meal === S.meal && o.status < 3);
  const a = allow();
  const sub = onPlan() ? `Your plan covers ${rs(a)} this ${nm.toLowerCase()}` : signed() ? 'Pay at the counter' : 'Monthly plan or pay per meal';
  const rep = !n && lastOrder();
  const hero = st === 'open'
    ? { k: `${nm} orders are open`, h: `Order by <span style="white-space:nowrap">${esc(tm(until()))}</span>`, s: sub }
    : st === 'closed'
      ? { k: `${nm} orders are closed`, h: S.meal === 'lunch' ? `Dinner menu around <span style="white-space:nowrap">${esc(ft(S.set.dinner_from))}</span>` : 'Back tomorrow for lunch', s: 'Sardaarji has stopped taking orders for now.' }
      : { k: `${nm} menu isn't out yet`, h: `Usually around <span style="white-space:nowrap">${esc(ft(S.set?.[S.meal + '_from']))}</span>`, s: 'Ordering opens here when Sardaarji posts the menu.' };
  const body = st !== 'open' ? `<p class="empty">${st === 'closed' ? `${nm} is done for today.` : `Today's ${nm.toLowerCase()} dishes will show up here.`} This page updates by itself.</p>`
    : `${rep ? `<button class="rep" data-act="repeat"><span><small class="mute">Repeat your last ${nm.toLowerCase()}</small><b>${itTxt(rep.items)}</b></span><span class="pr">${rs(rep.items.reduce((s, i) => s + (item(i.id)?.price || 0) * i.qty, 0))}</span></button>` : ''}
  <div class="seg" role="group" aria-label="Parcel or dine-in">${[['parcel', 'Parcel'], ['dine', 'Dine-in']].map(([k, l]) => `<button data-act="mode" data-v="${k}" aria-pressed="${S.mode === k}">${l}</button>`).join('')}</div>
  ${items.length ? `<ul class="menu">${items.map(m => `<li><div><b>${esc(m.name)}</b>${m.descr ? `<small>${esc(m.descr)}</small>` : ''}<span class="pr">${rs(m.price)}</span></div>${stepper(m.id, S.cart[m.id] || 0)}</li>`).join('')}</ul>`
    : `<p class="empty">No dishes on the ${nm.toLowerCase()} menu right now.</p>`}
  ${n ? `<div class="cartbar"><div><b>${n} item${n > 1 ? 's' : ''} · ${rs(t)}</b><small>${chTxt(preview(t))}</small></div><button class="btn tur" data-act="place"${S.busy ? ' disabled' : ''}>${S.busy ? 'Sending…' : 'Place order'}</button></div>` : ''}`;
  return `${whoRow()}
  <section class="hero${st === 'open' ? '' : ' shut'}"><div><p class="k">${hero.k}</p><h3>${hero.h}</h3><p class="mute">${esc(hero.s)}</p></div>${KUL}</section>
  ${act ? `<button class="banner" data-act="tab" data-v="order">Your order is ${ST[act.status].toLowerCase()}. Track it →</button>` : ''}
  ${mealTabs()}
  ${body}`;
}

function orderView() {
  const list = S.my?.today || [];
  if (!signed() || !list.length) return `<h2>My order</h2><div class="empty"><p>${signed() ? 'No order today yet.' : 'Place an order and track it here.'}</p><button class="btn pri" data-act="tab" data-v="menu">See today's menu</button></div>`;
  return `<h2>My order</h2>` + list.map(o => {
    const x = o.status === 9;
    const head = x ? 'Cancelled' : o.status < 2 ? `~${etaMin(o)} min` : o.status === 2 ? (o.mode === 'dine' ? 'Ready to serve' : 'Ready for pickup') : 'Served';
    return `<div class="card"><div class="row"><span class="pill p">${o.meal === 'lunch' ? 'Lunch' : 'Dinner'} · ${o.mode === 'dine' ? 'Dine-in' : 'Parcel'}</span><small class="mute">Placed ${tm(o.created_at)}</small></div>
    <p class="mute" style="margin:14px 0 0">${x ? 'Status' : o.status < 2 ? 'Estimated time' : o.status === 2 ? 'Status' : 'Done'}</p>
    <div class="big"${x ? ' style="color:var(--bad)"' : ''}>${head}</div>
    ${x ? `<p class="mute">This order was cancelled. You were not charged.</p>`
      : `<ul class="track">${ST.map((s, i) => `<li class="${i < o.status || o.status === 3 ? 'done' : i === o.status ? 'now' : ''}"><span></span>${s}</li>`).join('')}</ul>
         ${o.status < 2 && o.ahead ? `<small class="mute">${o.ahead} order${o.ahead > 1 ? 's' : ''} ahead of yours</small>` : ''}`}
    <p class="items">${itTxt(o.items)}</p>
    <div class="row"><b>${rs(o.total)}</b><small class="mute">${x ? 'Not charged' : chTxt({ cov: o.covered, ext: o.extra }) + (o.extra && o.extra_paid ? ' · paid' : '')}</small></div>
    ${o.status === 0 ? `<div class="acts"><button class="btn${S.sure === o.id ? ' pri' : ''}" data-act="cancelorder" data-id="${o.id}">${S.sure === o.id ? 'Tap again to cancel' : 'Cancel order'}</button>${S.sure === o.id ? '<button class="btn" data-act="keeporder">Keep it</button>' : ''}</div>
      <small class="mute">You can cancel until Sardaarji starts cooking.</small>` : ''}</div>`;
  }).join('') + `<p class="note">This page refreshes by itself. Sardaarji will call ${fmtPh(me.phone)} when it's ready.</p>`;
}

function walletView() {
  if (!signed()) return `<h2>My wallet</h2><div class="empty"><p>${me?.phone ? 'Enter your PIN to see your plan and meals.' : 'Add your details to see your plan and meals.'}</p><button class="btn pri" data-act="edit">${me?.phone ? 'Enter PIN' : 'Add details'}</button></div>`;
  const m = S.my;
  if (!m) return `<h2>My wallet</h2><div class="empty"><p>Your wallet starts with your first order.</p><button class="btn pri" data-act="tab" data-v="menu">See today's menu</button></div><p class="note"><button class="link" data-act="signout">Sign out on this phone</button></p>`;
  const c = m.customer, hasPlan = c.plan_active && c.plan_start, dl = c.days_left;
  const live = hasPlan && dl > 0;
  const stopBox = !live ? '' : c.stop_requested_at
    ? `<div class="card wstop"><b>You asked to stop your plan</b><p class="mute" style="margin:4px 0 0;font-size:14px">Requested on ${fd(String(c.stop_requested_at).slice(0, 10))}. Sardaarji will settle your unused ${rs(Math.max(m.balance, 0))} at the counter. Your plan keeps working until then.</p><div class="acts"><button class="btn" data-act="stopundo">Keep my plan</button></div></div>`
    : S.askStop
      ? `<div class="card wstop"><b>Stop your monthly plan?</b><p class="mute" style="margin:4px 0 0;font-size:14px">Sardaarji will see your request and refund the unused ${rs(Math.max(m.balance, 0))} at the counter.</p><div class="acts"><button class="btn pri" data-act="stopyes">Yes, stop my plan</button><button class="btn" data-act="stopno">No, keep it</button></div></div>`
      : '';
  const planBox = live ? '' : joinBox(m);
  const top = hasPlan
    ? `<small class="mute">Monthly plan · ${dl > 0 ? 'left this month' : 'plan ended'}</small><div class="big">${rs(Math.max(m.balance, 0))}</div>
      <div class="meter"><i style="width:${Math.min(100, c.plan_paid ? m.used / c.plan_paid * 100 : 0)}%"></i></div><small class="mute">${rs(m.used)} used of ${rs(c.plan_paid)} paid</small>
      <div class="stats"><div><small>Used</small><b>${rs(m.used)}</b></div><div><small>Extra due</small><b style="color:${m.due ? 'var(--bad)' : 'inherit'}">${rs(m.due)}</b></div><div><small>${dl > 0 ? 'Renews in' : 'Ended on'}</small><b>${dl > 0 ? dl + ' day' + (dl > 1 ? 's' : '') : fd(c.renew_on)}</b></div></div>
      ${dl <= 3 ? `<p class="err">${dl > 0 ? `Renews on ${fd(c.renew_on)}.` : 'Your plan has ended.'} Pay ${rs(S.set?.plan_price ?? 3300)} to Sardaarji to continue.</p>` : ''}`
    : `<small class="mute">Pay per meal · to pay</small><div class="big" style="color:${m.due ? 'var(--bad)' : 'inherit'}">${rs(m.due)}</div>`;
  return `<h2>My wallet</h2>${whoRow()}${planBox}<div class="card">${top}</div>
  ${live ? `<p class="mute" style="font-size:14px">Your plan covers up to ${rs(cap())} a meal. Anything above that is extra due, paid at the counter.</p>` : ''}
  ${stopBox}
  <h2 style="margin-top:18px">${hasPlan ? 'This plan month' : 'Last 30 days'}</h2>
  ${hasPlan ? `<p class="mute" style="font-size:14px;margin:-6px 0 0">${m.log.length} meal${m.log.length === 1 ? '' : 's'} this plan month</p>` : ''}
  ${m.log.length ? logList(m.log) : '<p class="empty">No meals yet.</p>'}
  ${live && !c.stop_requested_at && !S.askStop ? `<p class="note"><button class="link" data-act="stopask">Stop my monthly plan</button></p>` : ''}
  ${(m.months || []).length ? `<h2 style="margin-top:24px">Earlier months</h2>${m.months.map(x => `<button class="mbtn" data-act="month" data-v="${esc(x.month)}" aria-expanded="${!!S.open[x.month]}">
      <span><b>${monthName(x.month)}</b><small class="mute">${x.meals} meal${x.meals > 1 ? 's' : ''}${x.covered ? ` · ${rs(x.covered)} from plan` : ''}</small></span>
      <span class="r"><b>${rs(x.total)}</b>${x.extra ? `<small style="color:${x.due ? 'var(--bad)' : 'var(--ok)'}">${rs(x.extra)} extra · ${x.due ? rs(x.due) + ' due' : 'paid'}</small>` : ''}</span></button>
      ${S.open[x.month] === 'loading' ? '<p class="mute" style="font-size:14px">Loading…</p>' : Array.isArray(S.open[x.month]) ? logList(S.open[x.month]) : ''}`).join('')}` : ''}
  <p class="note">Signed in as ${esc(me.wing)}-${esc(me.flat)} · ${fmtPh(me.phone)}<br><button class="link" data-act="signout">Sign out on this phone</button></p>`;
}
const logRow = o => `<li><span><b class="ml">${ML(o.meal)}</b>${itTxt(o.items)}${o.status < 3 ? ' <small class="mute">(in progress)</small>' : ''}</span><span class="r">${rs(o.total)}${o.extra ? `<br><small style="color:${o.extra_paid ? 'var(--ok)' : 'var(--bad)'}">+${rs(o.extra)} ${o.extra_paid ? 'paid' : 'due'}</small>` : ''}</span></li>`;
function logList(list) {
  const days = [...new Set(list.map(o => o.day))];
  return days.map(d => `<p class="day">${fdw(d)}</p><ul class="log">${list.filter(o => o.day === d).map(logRow).join('')}</ul>`).join('');
}

function meView() {
  const v = me || {};
  return `<h2>Your details</h2><p class="mute" style="margin-top:0">${S.pending ? 'Add these once and your order goes through.' : 'Saved on this phone, so next time ordering takes 2 taps.'}</p>
  <form id="mef" class="card" novalidate>
    <div class="grid2"><label class="field">Wing<input type="text" name="wing" maxlength="10" placeholder="B" value="${esc(v.wing || '')}" autocapitalize="characters"></label>
    <label class="field">Flat no.<input type="text" name="flat" maxlength="10" placeholder="804" value="${esc(v.flat || '')}" autocapitalize="characters"></label></div>
    <label class="field">Mobile number<div class="ph"><span>+91</span><input type="tel" name="phone" maxlength="14" inputmode="numeric" autocomplete="tel-national" placeholder="8925XXXXXX" value="${esc(v.phone || '')}"></div></label>
    <small class="mute">Sardaarji calls this number when your food is ready.</small>
    <label class="field">4-digit PIN<input type="password" name="pin" maxlength="4" inputmode="numeric" autocomplete="off" placeholder="••••" class="pin"></label>
    <small class="mute">New here? Pick any 4 digits. Ordered before? Use the same PIN. It keeps others from seeing your orders.</small>
    <label class="field">Name <span class="mute">(optional)</span><input type="text" name="name" maxlength="40" autocomplete="given-name" value="${esc(v.name || '')}"></label>
    ${S.formErr ? `<p class="err">${esc(S.formErr)}</p>` : ''}
    <button class="btn pri wide"${S.busy ? ' disabled' : ''}>${S.busy ? 'Checking…' : S.pending ? 'Save and place order' : 'Save'}</button>
    <button type="button" class="btn wide" data-act="cancel">Cancel</button>
    <p class="note" style="margin-top:14px">Forgot your PIN? Ask Sardaarji to reset it.${v.phone ? ` · <button type="button" class="link" data-act="signout">Sign out on this phone</button>` : ''}</p>
  </form>`;
}

// ---------- Joining the plan / telling Sardaarji about a plan you already paid for ----------
function joinBox(m) {
  const c = m.customer, k = m.claim, price = rs(S.set?.plan_price ?? 3300);
  if (k && k.status === 'pending') return `<div class="card wwait"><b>Waiting for Sardaarji to confirm your plan</b>
    <p class="mute" style="margin:4px 0 0;font-size:14px">You said: started ${fd(k.plan_start)} · paid ${rs(k.paid)} · ${k.meals} meal${k.meals === 1 ? '' : 's'} worth ${rs(k.total)} so far. Your wallet updates once he approves it.</p>
    <div class="acts"><button class="btn" data-act="claim">Change details</button></div></div>`;
  if (c.join_requested_at) return `<div class="card wwait"><b>You asked to join the monthly plan</b>
    <p class="mute" style="margin:4px 0 0;font-size:14px">Pay ${price} to Sardaarji and he'll start your plan from the counter.</p>
    <div class="acts"><button class="btn" data-act="joinno">Cancel request</button></div></div>`;
  return `<div class="card"><b>Monthly plan</b>
    ${k && k.status === 'rejected' ? `<p class="err" style="margin-top:6px">Sardaarji couldn't confirm the plan details you sent. Please check with him and send them again.</p>` : ''}
    <p class="mute" style="margin:4px 0 0;font-size:14px">${price} a month, covers up to ${rs(cap())} a meal.</p>
    <div class="acts"><button class="btn pri" data-act="claim">I'm already on the plan</button><button class="btn" data-act="joinyes">I want to join</button></div></div>`;
}
function planView() {
  return `<h2>Are you on the monthly plan?</h2><p class="mute" style="margin-top:0">Sardaarji's plan is ${rs(S.set?.plan_price ?? 3300)} a month and covers up to ${rs(cap())} a meal.</p>
  <button class="choice" data-act="onb" data-v="yes"><b>Yes, I've already paid this month</b><small>Add what you've had since your plan started. Your wallet starts right away.</small></button>
  <button class="choice" data-act="onb" data-v="join"><b>I want to join the plan</b><small>Sardaarji starts it once you pay him.</small></button>
  <button class="choice" data-act="onb" data-v="no"><b>No, I'll pay per meal</b><small>You can join anytime from your Wallet.</small></button>`;
}
function onwards() { S.cl = null; if (S.pending) return place(); S.view = 'menu'; window.scrollTo(0, 0); render(); }
const pd = k => { const [Y, M, D] = k.split('-').map(Number); return new Date(Y, M - 1, D); };
function newClaim() {
  const d = new Date(); d.setDate(1);
  return { start: dk(d), paid: S.set?.plan_price ?? 3300, meals: {} };
}
// lunch & dinner slots from plan start up to today's lunch (if it's over). Newest first.
function claimSlots() {
  const out = [], t = today();
  for (let d = pd(S.cl.start); dk(d) <= t; d.setDate(d.getDate() + 1)) {
    const k = dk(d);
    if (k < t) out.push([k, 'lunch'], [k, 'dinner']);
    else if (pastClose(S.set, 'lunch')) out.push([k, 'lunch']);
  }
  return out.reverse();
}
const dishes = meal => S.menu.filter(m => m.meal === 'both' || m.meal === meal);
function slotVal(day, meal) {
  const key = day + '|' + meal;
  if (!S.cl.meals[key]) { const th = dishes(meal).find(m => m.name === 'Veg Thali'); S.cl.meals[key] = { items: th ? [{ name: th.name, qty: 1, price: th.price }] : [] }; }
  return S.cl.meals[key];
}
const cleanItems = items => items.map(i => ({ name: String(i.name || '').trim(), qty: Math.max(1, Math.round(+i.qty || 1)), price: Math.max(0, Math.round(+i.price || 0)) })).filter(i => i.name && i.price > 0);
const mealAmt = items => cleanItems(items).reduce((s, i) => s + i.qty * i.price, 0);
function claimList() {
  return claimSlots().map(([day, meal]) => { const its = cleanItems(slotVal(day, meal).items); return { day, meal, items: its, amount: its.reduce((s, i) => s + i.qty * i.price, 0) }; });
}
function claimSum() {
  const list = claimList().filter(x => x.amount > 0);
  let left = +S.cl.paid || 0, plan = 0;
  list.slice().reverse().forEach(x => { const c = Math.min(x.amount, cap(), Math.max(left, 0)); left -= c; plan += c; });
  const total = list.reduce((s, x) => s + x.amount, 0);
  return `<div><b>${list.length} meal${list.length === 1 ? '' : 's'} · ${rs(total)}</b><small>${rs(plan)} from plan${total - plan ? ` · ${rs(total - plan)} extra (already paid)` : ''} · ${rs(Math.max(left, 0))} left</small></div>
    <button class="btn tur" data-act="sendclaim"${S.busy ? ' disabled' : ''}>${S.busy ? 'Saving…' : 'Save'}</button>`;
}
const slotId = key => 'ma_' + key.replace(/[^a-z0-9]/gi, '_');
function mealBlock(day, meal) {
  const key = day + '|' + meal, sv = slotVal(day, meal), amt = mealAmt(sv.items);
  return `<div class="cmeal"><div class="row"><b class="ml">${meal === 'lunch' ? 'Lunch' : 'Dinner'}</b><small class="mute" id="${slotId(key)}">${amt ? rs(amt) : 'Skipped'}</small></div>
    ${sv.items.map((it, i) => `<div class="cline">
      <input type="text" list="dishlist" data-cf="${key}|${i}|name" value="${esc(it.name)}" placeholder="Dish" aria-label="Dish" autocomplete="off">
      <input type="number" inputmode="numeric" data-cf="${key}|${i}|qty" value="${esc(it.qty)}" min="1" aria-label="Quantity">
      <input type="number" inputmode="numeric" data-cf="${key}|${i}|price" value="${esc(it.price || '')}" placeholder="₹" aria-label="Price each">
      <button type="button" class="x" data-act="cldel" data-k="${key}" data-i="${i}" aria-label="Remove">×</button></div>`).join('')}
    <button type="button" class="link" data-act="cladd" data-k="${key}">+ Add item</button></div>`;
}
function claimView() {
  if (!S.cl) S.cl = newClaim();
  const slots = claimSlots(), min = new Date(); min.setDate(min.getDate() - 31);
  const names = [...new Set(S.menu.map(m => m.name))];
  let last = '';
  return `<button class="link" data-act="claimback" style="padding:0">← Back</button>
  <h2 style="margin-top:6px">Your plan so far</h2>
  <p class="mute" style="margin-top:0;font-size:14px">Fill this in as best you remember. Your wallet starts as soon as you save, and Sardaarji can see what you added.</p>
  <div class="card"><div class="grid2">
    <label class="field">Plan started on<input type="date" id="clstart" value="${esc(S.cl.start)}" min="${dk(min)}" max="${today()}"></label>
    <label class="field">Amount paid (₹)<input type="number" id="clpaid" inputmode="numeric" value="${esc(S.cl.paid)}"></label></div></div>
  <h2 style="margin-top:18px">What did you have?</h2>
  <p class="mute" style="margin-top:-6px;font-size:14px">Type each dish with how many and the price each. Pick from the suggestions or type your own. Remove everything for a skipped meal.</p>
  <div class="chead"><span>Dish</span><span>Qty</span><span>₹ each</span><span></span></div>
  <datalist id="dishlist">${names.map(n => `<option value="${esc(n)}"></option>`).join('')}</datalist>
  ${slots.length ? slots.map(([day, meal]) => { const head = day !== last ? `<p class="day">${fdw(day)}</p>` : ''; last = day; return head + mealBlock(day, meal); }).join('') : '<p class="empty">No meals yet since that date.</p>'}
  ${S.formErr ? `<p class="err">${esc(S.formErr)}</p>` : ''}
  <div class="cartbar" id="clsum">${claimSum()}</div>`;
}

function render() {
  const live = (S.my?.today || []).filter(o => o.status < 3).length;
  nav.innerHTML = [['menu', 'Menu'], ['order', 'My order', live], ['wallet', 'Wallet']]
    .map(([k, l, b]) => `<button data-act="tab" data-v="${k}" aria-current="${k === S.view}">${l}${b ? `<em>${b}</em>` : ''}</button>`).join('');
  main.innerHTML = { menu: menuView, order: orderView, wallet: walletView, me: meView, plan: planView, claim: claimView }[S.view]();
}

async function place() {
  if (!signed() || !me.wing || !me.flat) { S.pending = true; S.back = 'menu'; S.view = 'me'; render(); return; }
  if (S.busy || !cartN()) return;
  S.busy = true; render();
  const { error } = await call('cpc_place_order', {
    p_meal: S.meal, p_mode: S.mode, p_items: Object.entries(S.cart).map(([id, qty]) => ({ id, qty }))
  });
  S.busy = false;
  if (error) { if (S.view === 'me') S.formErr = errMsg(error); else toast(errMsg(error)); render(); return; }
  S.cart = {}; S.pending = false; S.formErr = '';
  await loadMy();
  S.view = 'order'; window.scrollTo(0, 0);
  toast('Order sent to Sardaarji');
  render();
}

document.addEventListener('click', async e => {
  const b = e.target.closest('[data-act]'); if (!b) return;
  const a = b.dataset.act, v = b.dataset.v, id = b.dataset.id;
  if (a === 'tab') { S.view = v; window.scrollTo(0, 0); if (v !== 'menu') loadMy().then(render); }
  else if (a === 'meal') { S.meal = v; S.cart = {}; S.picked = true; }
  else if (a === 'month') {
    if (S.open[v]) delete S.open[v];
    else {
      S.open[v] = 'loading'; render();
      const { data, error } = await call('cpc_my_month', { p_month: v });
      if (error) { delete S.open[v]; toast(errMsg(error)); } else S.open[v] = data || [];
    }
  }
  else if (a === 'mode') S.mode = v;
  else if (a === 'inc') S.cart[id] = (S.cart[id] || 0) + 1;
  else if (a === 'dec') { S.cart[id] = (S.cart[id] || 0) - 1; if (S.cart[id] <= 0) delete S.cart[id]; }
  else if (a === 'place') return place();
  else if (a === 'repeat') { const o = lastOrder(); if (o) { S.cart = {}; o.items.forEach(i => { S.cart[i.id] = i.qty; }); } }
  else if (a === 'keeporder') S.sure = null;
  else if (a === 'cancelorder') {
    const oid = Number(id);
    if (S.sure !== oid) { S.sure = oid; render(); setTimeout(() => { if (S.sure === oid) { S.sure = null; render(); } }, 6000); return; }
    S.sure = null;
    const { error } = await call('cpc_cancel_order', { p_order: oid });
    await loadMy();
    toast(error ? error.message : 'Order cancelled. You were not charged.');
  }
  else if (a === 'onb') {
    if (v === 'yes') { S.cl = newClaim(); S.formErr = ''; S.view = 'claim'; window.scrollTo(0, 0); }
    else if (v === 'join') { await call('cpc_request_join', { p_join: true }); await loadMy(); toast(`Request sent. Pay ${rs(S.set?.plan_price ?? 3300)} to Sardaarji to start.`); return onwards(); }
    else return onwards();
  }
  else if (a === 'claim') { S.cl = newClaim(); const k = S.my?.claim; if (k && k.status === 'pending') { S.cl.start = String(k.plan_start).slice(0, 10); S.cl.paid = k.paid; } S.formErr = ''; S.back = S.view === 'claim' ? 'wallet' : S.view; S.view = 'claim'; window.scrollTo(0, 0); }
  else if (a === 'claimback') { S.cl = null; S.formErr = ''; S.view = S.pending ? 'plan' : (S.back && S.back !== 'claim' && S.back !== 'me' ? S.back : 'wallet'); }
  else if (a === 'joinyes' || a === 'joinno') {
    const { error } = await call('cpc_request_join', { p_join: a === 'joinyes' });
    if (error) { toast(errMsg(error)); return; }
    await loadMy(); toast(a === 'joinyes' ? `Request sent. Pay ${rs(S.set?.plan_price ?? 3300)} to Sardaarji to start.` : 'Request cancelled');
  }
  else if (a === 'cladd') { const [d, ml] = b.dataset.k.split('|'); slotVal(d, ml).items.push({ name: '', qty: 1, price: '' }); render(); const ins = document.querySelectorAll(`[data-cf^="${b.dataset.k}|"][data-cf$="|name"]`); ins[ins.length - 1]?.focus(); return; }
  else if (a === 'cldel') { const [d, ml] = b.dataset.k.split('|'); slotVal(d, ml).items.splice(+b.dataset.i, 1); }
  else if (a === 'sendclaim') {
    if (S.busy) return;
    const meals = claimList().filter(x => x.amount > 0);
    if (!(+S.cl.paid > 0)) { S.formErr = 'Enter the amount you paid.'; render(); return; }
    S.busy = true; S.formErr = ''; render();
    const { data, error } = await call('cpc_submit_claim', { p_start: S.cl.start, p_paid: Math.round(+S.cl.paid), p_meals: meals });
    S.busy = false;
    if (error) { S.formErr = error.message || errMsg(error); render(); return; }
    await loadMy(); toast('Your plan is set up ✓');
    if (S.pending) return onwards();
    S.cl = null; S.view = 'wallet'; window.scrollTo(0, 0);
  }
  else if (a === 'stopask') S.askStop = true;
  else if (a === 'signout') { me = null; saveMe(); S.my = null; S.open = {}; S.formErr = ''; S.pending = false; S.view = 'menu'; toast('Signed out on this phone'); }
  else if (a === 'stopno') S.askStop = false;
  else if (a === 'stopyes' || a === 'stopundo') {
    const { error } = await call('cpc_request_stop', { p_stop: a === 'stopyes' });
    if (error) { toast(errMsg(error)); return; }
    S.askStop = false; await loadMy();
    toast(a === 'stopyes' ? 'Request sent to Sardaarji' : 'Your plan continues');
  }
  else if (a === 'edit') { S.back = S.view === 'me' ? 'menu' : S.view; S.pending = false; S.formErr = ''; S.view = 'me'; }
  else if (a === 'cancel') { S.view = S.back; S.pending = false; S.formErr = ''; }
  else if (a === 'retry') { S.loading = true; render(); await loadBase(); }
  render();
});

document.addEventListener('change', e => {
  const t = e.target;
  if (t.id === 'clstart' && t.value) { S.cl.start = t.value > today() ? today() : t.value; render(); }
});
document.addEventListener('input', e => {
  const t = e.target;
  if (t.id === 'clpaid') { S.cl.paid = t.value; document.getElementById('clsum').innerHTML = claimSum(); }
  else if (t.dataset.cf) {
    const [d, ml, i, f] = t.dataset.cf.split('|'), sv = slotVal(d, ml), it = sv.items[+i];
    it[f] = t.value;
    if (f === 'name') {  // a menu dish: fill in its price
      const m = S.menu.find(x => x.name.toLowerCase() === t.value.trim().toLowerCase());
      if (m && !+it.price) { it.price = m.price; const pr = document.querySelector(`[data-cf="${d}|${ml}|${i}|price"]`); if (pr) pr.value = m.price; }
    }
    const amt = mealAmt(sv.items), el = document.getElementById(slotId(d + '|' + ml));
    if (el) el.textContent = amt ? rs(amt) : 'Skipped';
    document.getElementById('clsum').innerHTML = claimSum();
  }
});
document.addEventListener('submit', async e => {
  if (e.target.id !== 'mef' || S.busy) return;
  e.preventDefault();
  const f = new FormData(e.target);
  const wing = String(f.get('wing')).trim().toUpperCase(), flat = String(f.get('flat')).trim().toUpperCase();
  const phone = cleanPh(f.get('phone')), name = String(f.get('name')).trim(), pin = String(f.get('pin')).trim();
  const keep = () => { me = { ...(me || {}), wing, flat, phone, name, pin: me?.phone === phone ? me.pin : '' }; };
  if (!wing || !flat) { keep(); S.formErr = 'Please add your wing and flat number.'; render(); return; }
  if (!validPh(phone)) { keep(); S.formErr = 'Please enter a valid 10-digit mobile number.'; render(); return; }
  if (!/^\d{4}$/.test(pin)) { keep(); S.formErr = 'Please enter a 4-digit PIN.'; render(); return; }
  S.busy = true; S.formErr = ''; render();
  const { data, error } = await sb.rpc('cpc_login', { p_phone: phone, p_pin: pin, p_name: name, p_wing: wing, p_flat: flat });
  S.busy = false;
  if (error || data?.error) { keep(); S.formErr = error ? errMsg(error) : data.error; render(); return; }
  const changed = phone !== me?.phone;
  me = { wing, flat, phone, name, pin }; saveMe();
  if (changed) { S.my = null; S.open = {}; }
  await loadMy();
  if (data.new_pin && !(S.my?.customer?.plan_active)) { toast('PIN set. Remember it!'); S.view = 'plan'; window.scrollTo(0, 0); render(); return; }
  if (S.pending) return place();
  S.view = S.back === 'me' ? 'menu' : S.back; toast(data.new_pin ? 'PIN set. Remember it!' : 'Signed in'); render();
});

(async () => { await Promise.all([loadBase(), loadMy(), syncClock()]); autoMeal(); render(); })();
setInterval(async () => {
  if (document.visibilityState !== 'visible' || ['me', 'plan', 'claim'].includes(S.view) || S.busy) return;
  await Promise.all([loadSet(), loadMy()]); if (!['me', 'plan', 'claim'].includes(S.view) && !S.busy) render();
}, 12000);
document.addEventListener('visibilitychange', async () => {
  if (document.visibilityState !== 'visible' || ['me', 'plan', 'claim'].includes(S.view)) return;
  S.picked = false;
  await Promise.all([loadBase(), loadMy()]); if (!['me', 'plan', 'claim'].includes(S.view)) render();
});
}
}
