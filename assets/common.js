// Shared helpers for both pages.
window.CPC = (() => {
  const CFG = window.CPC_CONFIG || {};
  const ready = CFG.supabaseUrl && !CFG.supabaseUrl.includes('YOUR-') && window.supabase;
  const baseUrl = ready ? String(CFG.supabaseUrl).trim().replace(/\/rest\/v1\/?$/, '').replace(/\/+$/, '') : '';
  const sb = ready ? window.supabase.createClient(baseUrl, String(CFG.supabaseAnonKey).trim()) : null;

  const pad = n => String(n).padStart(2, '0');
  const dk = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  const today = () => dk(new Date());
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const rs = n => '₹' + Math.round(Number(n) || 0).toLocaleString('en-IN');
  const fd = s => { if (!s) return ''; const [y, m, d] = String(s).slice(0, 10).split('-').map(Number); return new Date(y, m - 1, d).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' }); };
  const tm = t => new Date(t).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' });
  const mealNow = () => new Date().getHours() < 16 ? 'lunch' : 'dinner';
  const itTxt = items => (items || []).map(i => `${esc(i.name)}${i.qty > 1 ? ' × ' + i.qty : ''}`).join(', ');
  const itPlain = items => (items || []).map(i => `${i.name}${i.qty > 1 ? ' x' + i.qty : ''}`).join(', ');
  const fmtPh = p => p ? `${String(p).slice(0, 5)} ${String(p).slice(5)}` : '';
  const cleanPh = p => String(p || '').replace(/\D/g, '').slice(-10);
  const validPh = p => /^[6-9]\d{9}$/.test(p);
  const wa = (phone, text) => `https://wa.me/${phone ? '91' + phone : ''}?text=${encodeURIComponent(text)}`;
  const errMsg = e => (e && e.message && !/fetch|network/i.test(e.message)) ? e.message : 'Could not reach the server. Check your internet and try again.';

  // '13:30:00' -> '1:30 pm'
  const ft = t => { if (!t) return ''; const [h, m] = String(t).split(':').map(Number); const d = new Date(); d.setHours(h, m, 0, 0); return d.toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' }); };
  // Ordering window for a meal: 'open', 'closed' (was open earlier today) or 'soon' (not opened yet today)
  // Phone clocks drift. Measure the gap to the server once in a while and use server time for open / closed.
  let skew = 0;
  const nowMs = () => Date.now() + skew;
  async function syncClock() {
    if (!sb) return;
    try {
      const t0 = Date.now(), { data } = await sb.rpc('cpc_now'), t1 = Date.now();
      if (data) skew = new Date(data).getTime() - (t0 + t1) / 2;
    } catch (e) {}
  }
  const win = (set, meal) => {
    const u = set?.[meal + '_until']; if (!u) return 'soon';
    const d = new Date(u); if (d.getTime() > nowMs()) return 'open';
    return dk(d) === today() ? 'closed' : 'soon';
  };
  const pastClose = (set, meal) => {
    const t = set?.[meal + '_close']; if (!t) return false;
    const [h, m] = String(t).split(':').map(Number); const d = new Date(); d.setHours(h, m, 0, 0); return d.getTime() <= nowMs();
  };
  // 'Today', 'Yesterday' or 'Wed, 3 Dec'
  const fdw = s => {
    const k = String(s).slice(0, 10); if (k === today()) return 'Today';
    const y = new Date(); y.setDate(y.getDate() - 1); if (k === dk(y)) return 'Yesterday';
    const [Y, M, D] = k.split('-').map(Number); return new Date(Y, M - 1, D).toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short' });
  };
  const monthName = m => { const [y, mo] = String(m).split('-').map(Number); return new Date(y, mo - 1, 1).toLocaleDateString('en-IN', { month: 'long', year: 'numeric' }); };

  let tt;
  function toast(msg, undo) {
    const t = document.getElementById('toast');
    t.innerHTML = `<span>${esc(msg)}</span>${undo ? `<button type="button">${esc(window.CPC_UNDO || 'Undo')}</button>` : ''}`;
    t.hidden = false;
    clearTimeout(tt);
    tt = setTimeout(() => { t.hidden = true; }, 5000);
    if (undo) t.querySelector('button').onclick = () => { t.hidden = true; undo(); };
  }

  const KUL = `<svg viewBox="0 0 96 96" aria-hidden="true"><ellipse cx="48" cy="86" rx="30" ry="5" fill="#0002"/><path d="M18 34h60l-7 44a7 7 0 0 1-7 6H32a7 7 0 0 1-7-6z" fill="#c46a3a"/><path d="M18 34h60l-1.2 8H19.2z" fill="#8e4523"/><path d="M62 40l-5 40" stroke="#e9a36a" stroke-width="3" opacity=".5"/><ellipse cx="48" cy="34" rx="30" ry="7" fill="#e9a36a"/><ellipse cx="48" cy="34.8" rx="24" ry="4.6" fill="#b86b2d"/><path d="M38 24c0-6 6-6 6-13M52 24c0-6 6-6 6-13" stroke="#8a1c2b" stroke-width="3" fill="none" stroke-linecap="round" opacity=".55"/></svg>`;

  const missing = `<div class="card login">${KUL}<h2 style="text-align:center">Almost there</h2><p class="mute" style="text-align:center">Add your Supabase URL and key in <b>assets/config.js</b>, then reload. The README has the steps.</p></div>`;

  return { CFG, sb, dk, fdw, syncClock, nowMs, today, esc, ft, win, pastClose, monthName, rs, fd, tm, mealNow, itTxt, itPlain, fmtPh, cleanPh, validPh, wa, errMsg, toast, KUL, missing };
})();
