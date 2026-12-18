/* Travel Runway - UI. Vanilla JS, no build step. Reads/writes state S, asks Engine for every number. */
(() => {
  'use strict';
  const E = window.Engine;
  let S = E.emptyState();
  const UI = { sheet: false, tripMenu: false, editTrip: false, fold: {}, cityList: [], tab: 'dash', statsBy: 'country', editing: null, expCat: 'food', expAcc: null, paying: null, showTrip: false, sim: null, stayFor: null };

  // ---------- helpers ----------
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const uid = () => (crypto.randomUUID ? crypto.randomUUID() : 'id' + Date.now().toString(36) + Math.random().toString(36).slice(2, 9));
  const pad = (n) => String(n).padStart(2, '0');
  const today = () => { const d = new Date(); return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()); };
  const num = (v) => { const n = parseFloat(String(v == null ? '' : v).replace(',', '.')); return isFinite(n) ? n : NaN; };
  const fdate = (iso, y) => (iso ? new Date(iso + 'T00:00:00').toLocaleDateString('en-AU', Object.assign({ weekday: 'short', day: 'numeric', month: 'short' }, y ? { year: 'numeric' } : {})) : '');
  const fshort = (iso, y) => (iso ? new Date(iso + 'T00:00:00').toLocaleDateString('en-AU', Object.assign({ day: 'numeric', month: 'short' }, y && iso.slice(0, 4) !== today().slice(0, 4) ? { year: 'numeric' } : {})) : '');
  const fdateY = (iso) => fdate(iso, iso && iso.slice(0, 4) !== today().slice(0, 4));
  const plural = (n, a, b) => n + ' ' + (n === 1 ? a : b);
  const fmtCache = {};
  function money(n, cur, digits) {
    cur = cur || S.settings.mainCurrency;
    const zero = ['JPY', 'KRW', 'VND', 'IDR', 'CLP', 'COP', 'ARS'].includes(cur);
    const d = digits != null ? digits : zero || Math.abs(n) >= 1000 ? 0 : 2;
    const k = cur + d;
    if (!fmtCache[k]) { try { fmtCache[k] = new Intl.NumberFormat('en-AU', { style: 'currency', currency: cur, minimumFractionDigits: d, maximumFractionDigits: d }); } catch (e) { fmtCache[k] = { format: (x) => cur + ' ' + x.toFixed(d) }; } }
    return fmtCache[k].format(n);
  }
  const mc = (n) => money(n, S.settings.mainCurrency);
  const mcode = (n) => { const c = S.settings.mainCurrency; return c + '\u00a0' + new Intl.NumberFormat('en-AU', { maximumFractionDigits: Math.abs(n) >= 1000 ? 0 : 2, minimumFractionDigits: Math.abs(n) >= 1000 ? 0 : 2 }).format(n); };
  // Local currency (where you are now) first, main currency small in brackets.
  const LSYM = { CNY: '¥', JPY: '¥', KRW: '₩', USD: 'US$', AUD: 'A$', EUR: '€', GBP: '£', THB: '฿', INR: '₹', VND: '₫', TWD: 'NT$', NZD: 'NZ$', SGD: 'S$', MXN: 'MX$', PEN: 'S/', BRL: 'R$', IDR: 'Rp', MYR: 'RM', PHP: '₱', TRY: '₺' };
  const localCur = () => {
    const tr = trip(), sy = tr ? E.stayFor(S, today(), tr.id) : null, c = sy && E.COUNTRY_CUR[sy.country];
    return c && currencies().includes(c) ? c : S.settings.mainCurrency;
  };
  const mcs = (n) => (Math.abs(n) >= 10 || Math.abs(n) < 0.005 ? money(n, S.settings.mainCurrency, 0) : mc(n));
  function lfmt(n) {
    const lc = localCur(); if (lc === S.settings.mainCurrency) return mc(n);
    const v = E.fromMain(S, n, lc), d = Math.abs(v) >= 10 || Math.abs(v) < 0.05 ? 0 : 1;
    return (v < 0 ? '−' : '') + (LSYM[lc] || lc + ' ') + Math.abs(v).toLocaleString('en-AU', { minimumFractionDigits: d, maximumFractionDigits: d });
  }
  const dual = (n) => (localCur() === S.settings.mainCurrency ? mc(n) : `${lfmt(n)} <small class="sub">(${mcs(n)})</small>`);
  const currencies = () => Object.keys(S.settings.rates).sort();
  // The account used first: your chosen default, otherwise the one you used last.
  const defAcc = () => {
    const ok = (id) => id && S.accounts.some((a) => a.id === id);
    return ok(S.settings.defaultAccountId) ? S.settings.defaultAccountId : ok(UI.expAcc) ? UI.expAcc : S.accounts[0].id;
  };
  // New spending defaults to the currency of the country you are in; the account never decides it.
  const defCur = (accId) => {
    const tr = trip(), sy = tr ? E.stayFor(S, today(), tr.id) : null, c = sy && E.COUNTRY_CUR[sy.country];
    return c && currencies().includes(c) ? c : accCur(accId);
  };
  const curOpts = (sel) => currencies().map((c) => `<option ${c === sel ? 'selected' : ''}>${c}</option>`).join('');
  const accOpts = (sel) => S.accounts.map((a) => `<option value="${a.id}" ${a.id === sel ? 'selected' : ''}>${esc(a.name)} (${a.currency})</option>`).join('');
  const catColor = (c) => `style="--c:var(--c-${c})"`;
  const trip = () => E.activeTrip(S, today());
  // Exchange rates are stored as units per 1 USD; screens show "1 CNY = x <main currency>".
  const mainPer = (c) => S.settings.rates[S.settings.mainCurrency] / S.settings.rates[c];
  const fmtRate = (c) => String(+mainPer(c).toPrecision(4));
  const setHdr = () => { const h = $('.top'); if (h) document.documentElement.style.setProperty('--hdr', h.offsetHeight + 'px'); };

  // In-page confirmation (works where the browser's confirm() is blocked, and looks better on iPad).
  function ask(msg) {
    return new Promise((res) => {
      const d = document.createElement('div'); d.className = 'modal';
      d.innerHTML = `<div class="dlg" role="alertdialog" aria-modal="true" aria-label="Confirm"><p>${esc(msg)}</p><div class="actions"><button class="btn" data-y type="button">Yes</button><button class="btn alt" data-n type="button">Cancel</button></div></div>`;
      document.body.appendChild(d);
      const done = (v) => { d.remove(); res(v); };
      $('[data-y]', d).onclick = () => done(true); $('[data-n]', d).onclick = () => done(false);
      d.addEventListener('keydown', (e) => { if (e.key === 'Escape') done(false); });
      $('[data-n]', d).focus();
    });
  }

  let toastTimer;
  function toast(msg) { const t = $('#toast'); t.textContent = msg; t.hidden = false; clearTimeout(toastTimer); toastTimer = setTimeout(() => (t.hidden = true), 3800); }

  async function save(store, obj) {
    const arr = S[store]; const i = arr.findIndex((x) => x.id === obj.id);
    if (i >= 0) arr[i] = obj; else arr.push(obj);
    await DB.put(store, obj);
  }
  async function remove(store, id) { S[store] = S[store].filter((x) => x.id !== id); await DB.del(store, id); }
  const saveSettings = () => DB.saveSettings(S.settings);

  // ---------- icons ----------
  const ICON = {
    dash: '<path d="M4 18a8 8 0 1 1 16 0"/><path d="M12 18l4-6"/>',
    dest: '<path d="M12 21s7-6.2 7-11a7 7 0 1 0-14 0c0 4.8 7 11 7 11z"/><circle cx="12" cy="10" r="2.5"/>',
    acc: '<rect x="3" y="6" width="18" height="13" rx="2"/><path d="M3 10h18"/><circle cx="16.5" cy="14.5" r="1"/>',
    exp: '<circle cx="12" cy="12" r="9"/><path d="M12 8v8M8 12h8"/>',
    book: '<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M3 10h18M8 3v4M16 3v4"/>',
    sim: '<path d="M4 7h10M18 7h2M4 17h2M10 17h10"/><circle cx="16" cy="7" r="2"/><circle cx="8" cy="17" r="2"/>'
  };
  const TABS = [['dash', 'Dashboard'], ['dest', 'Destinations'], ['exp', 'Expenses'], ['sim', 'Simulator'], ['acc', 'Accounts']];

  // ---------- shared text ----------
  function srcText(r) {
    const c = r.country || 'this trip', t = S.settings.trustDays;
    if (r.src === 'actual') return `Your own spending: average of ${plural(r.n, 'logged day', 'logged days')} in ${c}.`;
    if (r.src === 'blend') return `Mixing ${c} price estimates with ${r.n} of ${t} logged days. Your own numbers take over after ${t}.`;
    if (r.src === 'seed') return `Typical ${c} prices (starter estimates). Log ${t} days and this switches to your own spending.`;
    if (r.src === 'history') return `Based on your earlier visits to ${c}.`;
    if (r.src === 'overall') return 'Based on your spending in other places so far.';
    return 'No spending data or price estimates yet. Add expenses, or add prices for this country in Settings.';
  }

  // ---------- Dashboard ----------
  function setupView() {
    const countries = Object.keys(S.settings.destPrices).sort();
    return `<section>
      <h1 style="font-size:1.5rem;font-weight:750">Set up your first trip</h1>
      <p class="muted" style="margin-top:6px">Four things, about a minute. You can change all of them later.</p>
    </section>
    <section><form class="form" data-form="setup">
      <div class="row"><label>Trip name<input name="trip" required value="Summer 2027" autocomplete="off"></label>
        <label>Start date<input type="date" name="start" required value="${today()}"></label></div>
      <div class="row"><label>First country<input name="country" list="countries" placeholder="Thailand" autocomplete="off"></label>
        <label>First city (optional)<input name="city" placeholder="Bangkok" autocomplete="off"></label></div>
      <datalist id="countries">${countries.map((c) => `<option>${esc(c)}</option>`).join('')}</datalist>
      <div class="row"><label>Main currency (totals are shown in this)<select name="main">${curOpts(S.settings.mainCurrency)}</select></label>
        <label>Emergency reserve, in main currency<input name="reserve" inputmode="decimal" placeholder="300"></label></div>
      <div class="row"><label>First account<input name="accName" placeholder="Alipay" autocomplete="off"></label>
        <label>Account currency<select name="accCur">${curOpts(S.settings.mainCurrency)}</select></label>
        <label>Balance now<input name="accBal" inputmode="decimal" placeholder="2000"></label></div>
      <div class="actions"><button class="btn" type="submit">Start tracking</button></div>
    </form></section>`;
  }

  function alertsFor(f) {
    const A = [], t = today();
    const un = f.warnings.find((w) => w.kind === 'unrecorded');
    if (un) A.push({ tone: '', text: `${plural(un.n, 'day has', 'days have')} no expenses. The forecast uses an estimate of ${mc(un.amount)} until you review ${un.n === 1 ? 'it' : 'them'}.`, tab: 'exp', label: 'Review days' });
    if (f.trip && f.trip.start <= t && !S.expenses.some((e) => e.date === t && E.DAY_CATS.concat('occasional').includes(e.category))) A.push({ tone: 'info', text: 'Nothing recorded for today yet.', tab: 'exp', label: 'Add expense' });
    S.accounts.filter((x) => x.floor > 0 && E.accountBalance(S, x.id) < x.floor).forEach((x) => A.push({ tone: 'bad', text: `${esc(x.name)} is below your minimum of ${money(x.floor, x.currency)}.`, tab: 'acc', label: 'Top up' }));
    f.warnings.forEach((w) => {
      if (w.kind === 'beyond') A.push({ tone: 'bad', text: `Due after your money runs out: ${w.items.map((i) => esc(i.name)).join(', ')}.`, tab: 'exp', label: 'See upcoming' });
      if (w.kind === 'reserve-breach') A.push({ tone: 'bad', text: 'Your spendable money is already below your reserve. You are living on the reserve.', tab: 'sim', label: 'Try changes' });
      if (w.kind === 'no-data') A.push({ tone: 'info', text: 'No cost data for this country yet. Add price estimates in Settings, or log a few days.', tab: 'settings', label: 'Open settings' });
      if (w.kind === 'missing-rates') A.push({ tone: 'bad', text: `No exchange rate for ${w.cur.join(', ')}. Amounts are counted 1:1 until you add one.`, tab: 'settings', label: 'Add rate' });
    });
    if (!S.settings.ratesConfirmed) A.push({ tone: 'info', text: 'Exchange rates are starter values, not live. Check them against your bank or Alipay.', tab: 'settings', label: 'Update rates' });
    return A;
  }

  // The whole trip on one bar: days used so far (hatched), today (white line), days left, reserve, bookings due.
  function runwayHtml(f) {
    const tr = f.trip, unl = f.unlimitedNormal, left = unl ? 120 : f.daysNormal;
    const elapsed = tr ? Math.max(0, E.dn(f.today) - E.dn(tr.start)) : 0;
    const resDays = f.unlimitedReserve ? 0 : Math.max(0, f.daysReserve - f.daysNormal);
    const total = Math.max(1, elapsed + left + resDays), x = (d) => (d / total) * 100;
    const at = (pct) => `calc(22px + (100% - 22px) * ${pct / 100})`;
    const marks = f.unpaid.map((c) => ({ c, d: E.dn(c.due) - E.dn(f.today) })).filter((m) => m.d >= 0 && m.d <= left + resDays)
      .map((m) => `<i class="mk" style="left:${at(x(elapsed + m.d))}" title="${esc(m.c.name)}: ${mc(m.c.amount)}, ${fdate(m.c.due)}"></i>`).join('');
    const todayPct = x(elapsed), showToday = elapsed > 0 && todayPct > 30 && todayPct < 72;
    return `<div class="strip" role="img" aria-label="Trip runway: ${elapsed} days used, ${Math.floor(f.daysNormal)} days of spendable money left">
      <span class="thr"></span>${elapsed ? `<span class="past" style="left:22px;width:calc((100% - 22px) * ${todayPct / 100})"></span>` : ''}
      <span class="fuel" style="left:${at(todayPct)};width:calc((100% - 22px) * ${x(left) / 100})"></span>
      ${resDays ? `<span class="res" style="left:${at(x(elapsed + left))}"></span>` : ''}${elapsed ? `<span class="tod" style="left:${at(todayPct)}"></span>` : ''}
      <span class="cl"></span>${marks}</div>
      <div class="dts"><span>${tr ? 'Start ' + fshort(tr.start) : ''}</span>${showToday ? `<span class="tl" style="left:${at(todayPct)}">Today</span>` : ''}<span>${unl ? '2+ years' : fshort(f.runOut, true)}</span></div>`;
  }

  // A closed row that opens on tap. Open/closed state is remembered while the app is open.
  const fold = (key, title, val, body) => `<details class="fold" data-fold="${key}" ${UI.fold[key] ? 'open' : ''}><summary><b>${title}</b><span class="v">${val}</span></summary>${body}</details>`;

  const checkRef = (a) => a.lastReconciled || S.settings.lastFullReconcile || (trip() || {}).start || null;
  function dueAccounts() { const t = today(); return S.accounts.filter((a) => { const r = checkRef(a); return r && E.dn(t) - E.dn(r) >= 3; }); }
  function checkDueHtml() {
    if (!trip()) return '';
    const sn = S.settings.checkSnooze; if (sn && E.dn(today()) - E.dn(sn) < 3) return '';
    const due = dueAccounts(); if (!due.length) return '';
    const oldest = Math.max.apply(null, due.map((a) => E.dn(today()) - E.dn(checkRef(a))));
    return `<section class="goals"><div class="goal" style="position:relative"><button class="xbtn" data-act="dismiss-check" aria-label="Close" type="button">✕</button>
      <b>Check your money</b><small class="muted" style="display:block;margin:4px 34px 8px 0">${due.map((a) => esc(a.name)).join(', ')} not checked for ${plural(oldest, 'day', 'days')}.</small>
      <div class="actions"><button class="btn sm" data-act="check-now" type="button">Check now</button></div></div></section>`;
  }
  function yesterdayHtml(f) {
    const tr = f.trip; if (!tr) return '';
    const y = E.addDays(f.today, -1), r = E.buildDays(S, f.today).find((x) => x.date === y && x.tripId === tr.id && x.prov);
    if (!r) return '';
    const tot = Object.values(r.prov).reduce((t, v) => t + v, 0); if (!(tot > 0)) return '';
    return `<section class="goals"><div class="goal"><div class="row2"><b>Yesterday</b><small class="muted">nothing logged</small></div>
      <small class="muted">Your usual day is ${dual(tot)} without the bed.</small>
      <div class="actions" style="margin-top:8px"><button class="btn sm" data-act="accept-yday">Accept ${lfmt(tot)}</button><button class="btn alt sm" data-act="day-total">Type the total</button></div></div></section>`;
  }
  // Travel-until date, what you can spend a day to reach it, today's meter and the weekly pace.
  function todayHtml(f, t, bed, every) {
    const nb = S.settings.noBed === f.today, spent = f.todaySpent, over = spent > every, left = every - spent, pct = every > 0 ? Math.min(100, (spent / every) * 100) : 100, c = f.todayByCat;
    const tomorrow = over ? (spent - every) / Math.max(1, t.days - 1) : 0;
    return `<div class="today"><div class="row2"><b>Today</b><small class="muted">${lfmt(every)} to spend${nb ? ' · bed money included' : ''}</small></div>
      <div class="gbig" style="font-size:1.7rem">${dual(Math.abs(left))} <small>${over ? 'over' : 'left'}</small></div>
      <small class="muted">spent ${dual(spent)}</small>
      <div class="meter"><i class="${over ? 'bad' : pct > 85 ? 'amb' : ''}" style="width:${pct}%"></i></div>
      <small class="muted" style="display:block;margin-top:6px">Food ${lfmt(c.food)} · Transport ${lfmt(c.local)} · Extras ${lfmt(c.other)} · Activities ${lfmt(c.activities)}</small>
      ${f.pantry > 0 ? `<small class="muted" style="display:block;margin-top:4px">Groceries still to eat: ${lfmt(f.pantry)} over ${plural(f.pantryDays, 'day', 'days')}</small>` : ''}
      ${over ? `<small class="wup" style="display:block;margin-top:4px">Tomorrow's limit drops by about ${lfmt(tomorrow)}.</small>` : ''}
      ${bed > 0 ? `<button type="button" class="lv" data-act="no-bed" aria-pressed="${nb}"><span class="lt">No bed tonight<small class="muted">Night train? The bed money (about ${lfmt(bed)}) is yours to spend today.</small></span><i class="sw"></i></button>` : ''}</div>`;
  }
  function goalHtml(f, bed, perDay) {
    const tr = f.trip; if (!tr || !f.dailyTotal) return '';
    const t = f.target, pc = E.pace(S, f.today), show = pc && Math.abs(pc.pct) >= 10;
    const form = UI.editTarget ? `<form class="form" data-form="target" style="margin-top:10px"><div class="row"><label>I want to travel until<input type="date" name="target" required min="${E.addDays(f.today, 1)}" value="${t ? t.date : ''}"></label></div>
      <div class="actions"><button class="btn sm" type="submit">Save</button>${t ? '<button type="button" class="btn alt sm" data-act="clear-target">Remove</button>' : ''}<button type="button" class="link" data-act="edit-target">Cancel</button></div></form>` : '';
    let card;
    if (!t) card = `<div class="goal"><button class="goalrow" data-act="edit-target" type="button"><b>Travel until</b><span class="muted">set a date ›</span></button>${form}</div>`;
    else {
      const nb = S.settings.noBed === f.today, every = Math.max(0, t.afford - (nb ? 0 : bed)), spent = f.todaySpent, over = spent > every, left = every - spent, pct = every > 0 ? Math.min(100, (spent / every) * 100) : 100;
      const dd = f.daily, k = perDay > 0 ? t.afford / perDay : 0;
      const parts = [['Food', dd.food], ['Local transport', dd.local], ['Attractions', dd.activities], ['Other', dd.other + dd.discretionary], ['Bed', bed]];
      const tile = (l, v) => `<div class="tile"><div class="tk">${l}</div><div class="tv">${dual(v * k)}</div></div>`;
      card = `<div class="goal"><div class="row2"><b>Travel until</b><button class="tag" data-act="edit-target" type="button">${fshort(t.date, true)} · ${plural(t.days, 'day', 'days')} ✎</button></div>
        ${form}
        <div style="margin-top:8px"><div class="gbig">${dual(t.afford)}</div><small class="muted">a day to reach that date</small></div>
        <div class="tiles">${parts.map((x) => tile(x[0], x[1])).join('')}<div class="tile tot"><div class="tk">Total</div><div class="tv">${dual(t.afford)}</div></div></div>
        <small class="muted" style="display:block;margin-top:8px">Your normal day: <b class="${perDay > t.afford + 0.5 ? 'wup' : 'wdown'}">${dual(perDay)}</b>. Split like your own spending.</small>
        ${every > 0 || bed > 0 ? todayHtml(f, t, bed, every) : ''}</div>`;
    }
    const week = show ? `<div class="goal"><div class="row2"><b>This week</b><b class="${pc.pct > 0 ? 'wup' : 'wdown'}">spending ${pc.pct > 0 ? '+' : '−'}${Math.round(Math.abs(pc.pct))}%</b></div><small class="muted">${mc(pc.week)} in the last 7 days, against ${mc(pc.usual)} in your usual week</small></div>` : '';
    return `<section class="goals">${card}${week}</section>`;
  }

  // ---------- Money in and out (income, subscriptions, bookings) ----------
  function viewPlan(f) {
    const inc = incomeListHtml(), subs = subsHtml(f), up = upcomingHtml();
    return `<section><div class="head"><h2>Money in and out</h2><button class="btn alt sm" data-act="tab" data-tab="exp">Back</button></div>
      <p class="muted"><small>Things that repeat or are coming: subscriptions, income and bookings still to pay.</small></p></section>${up}${subs}${inc}`;
  }
  // ---------- Trip summary: where the money went ----------
  const SUM_COL = { food: 'var(--c-food)', accommodation: 'var(--c-accommodation)', local: 'var(--c-local)', activities: 'var(--c-activities)', intl: 'var(--c-intl)', occasional: 'var(--c-occasional)', other: 'var(--c-other)', subs: 'var(--c-subs)', fee: 'var(--c-fee)', rest: 'var(--ink-2)' };
  function sumData(f) {
    const tr = f.trip; if (!tr) return null;
    const all = S.expenses.filter((e) => e.tripId === tr.id && e.date <= today());
    const country = (e) => { const st = E.stayFor(S, e.date, tr.id); return st && st.country ? st.country : 'Unknown'; };
    const opts = [['all', 'Whole trip']];
    [...new Set(all.map(country))].sort().forEach((c) => opts.push(['c:' + c, c]));
    [...new Set(all.map((e) => e.date.slice(0, 7)))].sort().forEach((m) => opts.push(['m:' + m, new Date(m + '-01T00:00:00').toLocaleDateString('en-AU', { month: 'long', year: 'numeric' })]));
    const sel = opts.some((o) => o[0] === UI.sumF) ? UI.sumF : 'all';
    const list = all.filter((e) => sel === 'all' || (sel[0] === 'c' ? country(e) === sel.slice(2) : e.date.slice(0, 7) === sel.slice(2)));
    const keyOf = (e) => (e.subId ? 'subs' : e.fee ? 'fee' : e.category);
    const tot = {}; list.forEach((e) => { const k = keyOf(e); tot[k] = (tot[k] || 0) + E.mainOf(S, e); });
    const label = (k) => (k === 'subs' ? 'Subscriptions' : k === 'fee' ? 'Bank and exchange fees' : E.CAT_LABEL[k]);
    const total = Object.values(tot).reduce((a, b) => a + b, 0);
    let rows = Object.keys(tot).filter((k) => tot[k] > 0).map((k) => ({ k, label: label(k), v: tot[k] })).sort((a, b) => b.v - a.v);
    const small = rows.filter((r) => r.v / total < 0.03);
    if (small.length > 1) { rows = rows.filter((r) => !small.includes(r)); rows.push({ k: 'rest', label: 'Smaller items', v: small.reduce((a, r) => a + r.v, 0), keys: small.map((r) => r.k) }); }
    return { opts, sel, rows, total, count: list.length, days: Math.max(1, E.nightsOf(tr.start, today()) + 1) };
  }
  function donutSvg(rows, total) {
    const R = 52, C = 2 * Math.PI * R; let off = 0;
    return `<svg viewBox="0 0 140 140" class="donut" role="img" aria-label="Spending split by category"><g transform="rotate(-90 70 70)"><circle cx="70" cy="70" r="${R}" fill="none" stroke="var(--line)" stroke-width="22"/>${rows.map((r) => { const len = (r.v / total) * C; const c = `<circle cx="70" cy="70" r="${R}" fill="none" stroke="${SUM_COL[r.k]}" stroke-width="22" stroke-dasharray="${Math.max(0, len - 1.2).toFixed(2)} ${(C - len + 1.2).toFixed(2)}" stroke-dashoffset="${(-off).toFixed(2)}" data-act="sum-pick" data-k="${r.k}"/>`; off += len; return c; }).join('')}</g></svg>`;
  }
  function summaryHtml(f) {
    const d = sumData(f); if (!d || !d.rows.length) return '';
    const pick = UI.sumPick && d.rows.find((r) => r.k === UI.sumPick);
    const legend = d.rows.map((r) => `<li data-act="sum-pick" data-k="${r.k}" ${pick && pick.k === r.k ? 'class="on"' : ''}><i style="background:${SUM_COL[r.k]}"></i><span>${r.label}</span><b>${(r.v / d.total * 100).toFixed(r.v / d.total < 0.1 ? 1 : 0)}%</b><small>${mc(r.v)}</small></li>`).join('');
    const bars = d.rows.map((r) => `<li data-act="sum-pick" data-k="${r.k}"><span>${r.label}</span><div class="bar"><i style="width:${(r.v / d.rows[0].v * 100).toFixed(1)}%;background:${SUM_COL[r.k]}"></i></div><b>${(r.v / d.total * 100).toFixed(0)}%</b></li>`).join('');
    const body = `<div class="sum-top"><select data-change="sum-filter" aria-label="Period">${d.opts.map((o) => `<option value="${o[0]}" ${o[0] === d.sel ? 'selected' : ''}>${esc(o[1])}</option>`).join('')}</select>
      <div class="seg"><button class="${UI.sumView === 'bars' ? '' : 'on'}" data-act="sum-view" data-v="pie">Pie</button><button class="${UI.sumView === 'bars' ? 'on' : ''}" data-act="sum-view" data-v="bars">Bars</button></div></div>
      ${UI.sumView === 'bars' ? `<ul class="sum-bars">${bars}</ul>` : `<div class="donut-wrap">${donutSvg(d.rows, d.total)}<div class="donut-c"><small>Total</small><b>${mcode(d.total)}</b></div></div>`}
      <ul class="sum-leg">${legend}</ul>
      ${pick ? `<p class="muted"><small>${pick.label}: ${mc(pick.v)}${pick.keys ? ' (' + pick.keys.map((k) => (k === 'subs' ? 'Subscriptions' : k === 'fee' ? 'Fees' : E.CAT_LABEL[k].split(' (')[0])).join(', ') + ')' : ''}</small></p>` : ''}
      <p class="muted"><small>${plural(d.count, 'expense', 'expenses')}${d.sel === 'all' ? ' · ' + mc(d.total / d.days) + ' a day' : ''}. International transport, SIM and insurance show here even though they are not in the daily numbers.</small></p>`;
    return fold('summary', 'Where the money went', mcode(d.total), body);
  }
  function viewDash(f) {
    if (!S.trips.length || !S.accounts.length) return setupView();
    const days = f.unlimitedNormal ? '2+' : String(Math.floor(f.daysNormal));
    const noData = f.dailyTotal <= 0;
    const alerts = alertsFor(f);
    const d = f.daily, r = f.rates;
    // Accommodation shown is the real average per night from all bookings; the forecast itself counts each booking once, on its due date.
    const bed = f.accAvg.nights ? f.accAvg.perNight : r.rates.accommodation;
    const perDay = d.food + bed + d.local + d.activities + d.other + d.discretionary;
    const row = (label, v, small) => `<tr><td>${label}${small ? `<small>${small}</small>` : ''}</td><td>${dual(v)}</td></tr>`;
    const tr = f.trip, sy = tr ? E.stayFor(S, f.today, tr.id) : null;
    const place = sy ? [sy.city, sy.country].filter(Boolean).join(', ') : tr ? tr.name : '';
    const dayN = tr && f.today >= tr.start ? 'day ' + (E.dn(f.today) - E.dn(tr.start) + 1) + ' of trip' : tr ? 'starts ' + fdate(tr.start) : '';
    return `<section class="hero ${noData ? 'is-empty' : ''}">
      ${noData ? `<p class="hero-k">You can keep travelling for</p><div class="hero-n"><b>No data</b></div><p class="hero-s">Add an expense or a destination price to see your runway.</p>` : `<div class="rowtop"><div class="hero-n"><b>${days}</b><span>${f.unlimitedNormal ? 'years' : f.daysNormal >= 1.5 || f.daysNormal < 1 ? 'days' : 'day'}</span></div><div class="side"><b>${esc(place)}</b>${dayN}</div></div>${runwayHtml(f)}`}
    </section>
    ${checkDueHtml()}${yesterdayHtml(f)}
    ${goalHtml(f, bed, perDay)}
    <section class="folds">
      ${summaryHtml(f)}
      ${fold('money', 'Where your money stands', mc(f.spendable) + ' spendable', `<table class="ledger">
        <tr><td>In your accounts</td><td>${mcode(f.total)}</td></tr>
        <tr class="minus"><td>Days not recorded yet<small>estimate</small></td><td>${f.provisional ? '−' + mc(f.provisional) : mc(0)}</td></tr>
        <tr class="minus"><td>Bookings still to pay</td><td>${f.commitments ? '−' + mc(f.commitments) : mc(0)}</td></tr>
        <tr class="minus"><td>Protected reserve</td><td>${f.reserve ? '−' + mc(f.reserve) : mc(0)}</td></tr>
        <tr class="sum"><td>Spendable</td><td>${mcode(f.spendable)}</td></tr></table>${f.incomeAhead > 0 ? `<p class="muted" style="margin:8px 0 0"><small>Income still to arrive (${mc(f.incomeAhead)}) is added to the days left on the day it is due.</small></p>` : ''}${f.reserve > 0 && !noData ? `<p class="muted" style="margin:8px 0 0"><small>${f.unlimitedReserve ? 'With the reserve you could go beyond two years.' : `The ${mc(f.reserve)} reserve would add ${Math.max(0, Math.floor(f.daysReserve) - Math.floor(f.daysNormal))} days, until ${fdateY(f.runOutReserve)}. Emergency only.`}</small></p>` : ''}`)}
      ${fold('day', 'What a normal day costs' + (r.country ? ' in ' + esc(r.country) : ''), lfmt(perDay) + ' a day', `<table class="ledger">
        ${row('Food', d.food)}${row('Accommodation', bed, f.accAvg.nights ? 'average of ' + plural(f.accAvg.nights, 'booked night', 'booked nights') : 'estimate')}${row('Local transport', d.local)}${row('Activities and tours', d.activities)}${row('Other', d.other)}${row('Souvenirs and extras', d.discretionary, mc(f.disc) + ' a week')}
        <tr class="sum"><td>Per day</td><td>${dual(perDay)}</td></tr></table>
        <details class="how"><summary>How is this worked out?</summary><p class="muted"><small>${srcText(r)} The days-left number counts each booking once, on its due date, so booked nights are not counted again as a daily cost. <button class="link" data-act="tab" data-tab="sim">Try changes</button></small></p></details>`)}
      ${alerts.length ? fold('notes', 'To review', `<i class="cnt">${alerts.length}</i>`, `<div class="alerts">${alerts.map((a) => `<div class="alert ${a.tone}"><span>${a.text}</span><button class="btn alt sm" data-act="tab" data-tab="${a.tab}">${a.label}</button></div>`).join('')}</div>`) : ''}
    </section>`;
  }

  // ---------- Destinations ----------
  function routeHtml(f) {
    const rows = E.route(S, f), cmp = E.compareCountries(S, f.today, f);
    const stay = (x) => [x.city, x.country].filter(Boolean).join(', ');
    const tl = rows.length ? `<div class="rt">${rows.map((x) => `<div class="st"><div class="row2"><b>${esc(stay(x))}</b><small class="muted">${x.from === f.today ? 'now' : fshort(x.from)} → ${x.to ? fshort(x.to) : 'open'}</small></div>
      <small class="muted">${x.perDay != null ? mc(x.perDay) + ' a day' : ''}${x.left != null ? ' · ends with ' + mc(x.left) : ''}${x.runsOut ? ' · <b class="wup">money runs out on ' + fshort(x.runsOut, true) + '</b>' : ''}${x.notReached ? ' · <b class="wup">money runs out before this</b>' : ''}</small></div>`).join('')}</div>` : '<p class="muted"><small>Add your next stays under "Add a stay" to see where the money runs out.</small></p>';
    const cmpRows = cmp.filter((c) => c.days != null).map((c) => `<tr><td>${esc(c.country)}</td><td>${mc(c.perDay)} a day</td><td>${f.unlimitedNormal ? '' : Math.floor(c.days) + ' days'}</td><td class="${c.delta == null ? '' : c.delta >= 0 ? 'wdown' : 'wup'}">${c.delta == null ? '' : (c.delta >= 0 ? '+' : '−') + Math.round(Math.abs(c.delta))}</td></tr>`).join('');
    return `<section class="folds">${fold('route', 'Route and runway', rows.length ? plural(rows.length, 'stay', 'stays') : '', `${tl}
      <h3 style="margin:14px 0 6px">If you spent like in...</h3><div class="table-wrap"><table class="grid"><tr><th>Country</th><th>A day</th><th>You could travel</th><th>Change</th></tr>${cmpRows}</table></div>
      <p class="muted" style="margin-top:6px"><small>Uses your own average once you have logged days in that country, and the destination prices before that. Change is against your days left now.</small></p>`)}</section>`;
  }
  function viewDest(f) {
    const tr = f.trip;
    const stays = tr ? S.stays.filter((s) => s.tripId === tr.id).sort((a, b) => (a.start < b.start ? -1 : 1)) : [];
    const byCountry = [];
    stays.forEach((s) => { let g = byCountry.find((x) => x.country === s.country); if (!g) byCountry.push((g = { country: s.country, stays: [] })); g.stays.push(s); });
    const last = stays[stays.length - 1];
    const st = E.stats(S, today(), UI.statsBy);
    const countries = Object.keys(S.settings.destPrices).sort();
    const te = UI.editTrip ? tr : null;
    const counts = tr ? { e: S.expenses.filter((x) => x.tripId === tr.id).length, b: S.bookings.filter((x) => x.tripId === tr.id).length } : null;
    return `<section><div class="head"><h2>Trips</h2><span class="links">${tr ? `<button class="link" data-act="edit-trip">${te ? 'Cancel' : 'Edit'}</button> <button class="link danger" data-act="del-trip">Delete</button> ` : ''}<button class="link" data-act="new-trip">${UI.showTrip ? 'Cancel' : 'New trip'}</button></span></div>
      ${S.trips.length ? `<label>Active trip<select data-change="set-trip">${S.trips.map((t) => `<option value="${t.id}" ${tr && t.id === tr.id ? 'selected' : ''}>${esc(t.name)}</option>`).join('')}</select></label>` : '<p class="muted">No trips yet.</p>'}
      ${UI.showTrip || te || !S.trips.length ? `<form class="form" data-form="trip" style="margin-top:12px">
        <div class="row"><label>Trip name<input name="name" required placeholder="Summer 2027" autocomplete="off" value="${te ? esc(te.name) : ''}"></label>
        <label>Start date<input type="date" name="start" required value="${te ? te.start : today()}"></label>
        <label>End date (optional)<input type="date" name="end" value="${te && te.end ? te.end : ''}"></label>
        <label>Travel style<select name="style">${[['shoestring', 'Shoestring (-20% on estimates)'], ['balanced', 'Balanced'], ['comfortable', 'Comfortable (+40%)']].map(([k, l]) => `<option value="${k}" ${(te ? te.style : 'balanced') === k ? 'selected' : ''}>${l}</option>`).join('')}</select></label></div>
        <div class="actions"><button class="btn" type="submit">${te ? 'Save trip' : 'Create trip'}</button></div></form>` : ''}
    </section>
    ${tr && f.dailyTotal ? routeHtml(f) : ''}
    ${tr ? `<section><div class="head"><h2>${esc(tr.name)}: where you stay</h2></div>
      ${byCountry.length ? `<ul class="tree">${byCountry.map((g) => `<li><b>${esc(g.country || 'Somewhere')}</b><ul>${g.stays.map((s) => `<li><span>${esc(s.city || 'Anywhere')} <small>${fdate(s.start)}${s.end ? ' to ' + fdate(s.end) : ' onwards'}</small></span><button class="link danger" data-act="del-stay" data-id="${s.id}">Remove</button></li>`).join('')}</ul></li>`).join('')}</ul>` : '<p class="muted">Add your first stay below. Each country gets its own cost estimates, and your budget stays one pot.</p>'}
      ${fold('addstay', 'Add a stay', '+', `<form class="form" data-form="stay">
        <div class="row"><label>Country<input name="country" list="countries" required placeholder="Thailand" autocomplete="off"></label>
        <label>City<input name="city" placeholder="Bangkok" autocomplete="off"></label>
        <label>Arrive<input type="date" name="start" required value="${last && last.end ? last.end : last ? addDaysISO(last.start, 7) : tr.start}"></label>
        <label>Leave (optional)<input type="date" name="end"></label></div>
        <datalist id="countries">${countries.map((c) => `<option>${esc(c)}</option>`).join('')}</datalist>
        <div class="actions"><button class="btn" type="submit">Add stay</button></div></form>`)}</section>` : ''}
    <section><div class="head"><h2>What you actually spent</h2>
      <div class="seg" role="group" aria-label="Group by">${[['country', 'Country'], ['city', 'City'], ['trip', 'Trip']].map(([k, l]) => `<button data-act="stats-by" data-by="${k}" aria-pressed="${UI.statsBy === k}">${l}</button>`).join('')}</div></div>
      ${st.length && st.some((g) => g.total > 0 || g.loggedDays || g.nights) ? st.map(statCard).join('') : '<div class="empty"><b>No spending yet</b><span class="muted">Averages by country, city and trip appear here as you log expenses.</span></div>'}
    </section>`;
  }
  function addDaysISO(d, k) { return E.addDays(d, k); }
  function statCard(g) {
    const tot = Object.values(g.totals).reduce((s, v) => s + v, 0) || 1;
    const per = (label, v) => `<div><span>${label}</span><b>${v > 0 ? mc(v) : 'n/a'}</b></div>`;
    const day = g.perDay.food + g.perDay.local + g.perDay.activities + g.perDay.other;
    return `<details class="stat"><summary><span class="t"><b>${esc(g.key)}</b><b>${mc(g.total)}</b></span>
      <small class="muted">${g.nights ? mc(g.perNight) + ' a night · ' : ''}${g.loggedDays ? mc(day) + ' a day excluding bed · ' : ''}${plural(g.days, 'day', 'days')}</small></summary>
      <div class="kv">${per('Food / day', g.perDay.food)}${per('Local transport / day', g.perDay.local)}${per('Activities / day', g.perDay.activities)}${per('Other / day', g.perDay.other)}${per('Accommodation / night', g.perNight)}</div>
      <div class="share" aria-hidden="true">${E.ALL_CATS.filter((c) => g.totals[c]).map((c) => `<i ${catColor(c)} style="width:${(g.totals[c] / tot) * 100}%" title="${E.CAT_LABEL[c]}: ${mc(g.totals[c])}"></i>`).join('')}</div>
      <div class="chips" style="margin-top:8px">${E.ALL_CATS.filter((c) => g.totals[c]).map((c) => `<small><span class="dot" ${catColor(c)}></span> ${E.CAT_LABEL[c]} ${mc(g.totals[c])}</small>`).join('')}</div>
      ${g.loggedDays >= 3 && UI.statsBy === 'country' ? '<small class="muted">Used as the starting estimate on your next visit.</small>' : ''}</details>`;
  }

  // ---------- Accounts ----------
  function accHistory(a) {
    const items = [], cn = (c) => (E.CAT_LABEL[c] || c).split(' (')[0];
    S.expenses.filter((e) => e.accountId === a.id && !e.noBalance).forEach((e) => items.push({ d: e.date, t: cn(e.category) + (e.note ? ' · ' + e.note : ''), v: -e.amount }));
    (S.settings.incomes || []).filter((i) => i.accountId === a.id && i.date <= today()).forEach((i) => items.push({ d: i.date, t: 'Income · ' + i.source, v: i.amount }));
    S.transfers.forEach((x) => { if (x.toId === a.id) items.push({ d: x.date, t: 'From ' + accName(x.fromId), v: x.amountIn }); if (x.fromId === a.id) items.push({ d: x.date, t: 'To ' + accName(x.toId), v: -x.amountOut }); });
    S.adjustments.filter((j) => j.accountId === a.id).forEach((j) => items.push({ d: j.date, t: 'Correction', v: j.amount }));
    items.sort((x, y) => (x.d < y.d ? 1 : x.d > y.d ? -1 : 0));
    let bal = E.accountBalance(S, a.id);
    return items.slice(0, 15).map((i) => { const row = `<li><span>${esc(i.t)}<br><small class="muted">${fdateY(i.d)}</small></span><span class="r">${i.v > 0 ? '+' : ''}${money(i.v, a.currency)}<br><small class="muted">${money(bal, a.currency)}</small></span></li>`; bal -= i.v; return row; }).join('') || '<li><small class="muted">Nothing yet.</small></li>';
  }
  function accPanel(a) {
    return `<div class="acp"><div class="actions"><button class="btn sm" data-act="top-up" data-id="${a.id}" type="button">Top up</button><button class="link danger" data-act="del-account" data-id="${a.id}" type="button">Remove</button></div>
      <form class="form" data-form="floor" style="margin:8px 0"><input type="hidden" name="id" value="${a.id}"><label>Minimum balance <small>(warns you to top up)</small><input name="floor" inputmode="decimal" value="${a.floor || ''}" placeholder="none"></label><div class="actions"><button class="btn alt sm" type="submit">Save minimum</button></div></form>
      <small class="muted">Last movements, newest first. The grey line is the balance after each one.</small><ul class="list hist">${accHistory(a)}</ul></div>`;
  }
  function viewAcc(f) {
    const t = today(), main = S.settings.mainCurrency, mt = S.accounts.length > 1;
    const rows = S.accounts.map((a) => {
      const b = E.accountBalance(S, a.id), r = checkRef(a), n = r ? E.dn(t) - E.dn(r) : 0;
      const cls = a.lastReconciled ? (n <= 2 ? 'ok' : n <= 6 ? 'amb' : 'bad') : 'amb';
      const low = a.floor > 0 && b < a.floor;
      return `<li class="acr"><button class="acm" data-act="acc-open" data-id="${a.id}" type="button"><div><b>${esc(a.name)}</b><small class="stale ${cls}"><span class="dot2"></span>${a.lastReconciled ? (a.lastReconciled === t ? 'checked today' : 'checked ' + fdate(a.lastReconciled)) : 'not checked'}</small>${low ? `<small class="stale bad">below ${money(a.floor, a.currency)}</small>` : ''}</div>
        <div class="av">${money(b, a.currency)}${a.currency !== main ? `<small>${mc(E.toMain(S, b, a.currency))}</small>` : ''}</div></button>${UI.accOpen === a.id ? accPanel(a) : ''}</li>`;
    }).join('');
    const checkBody = `<small class="muted">Each account has its own Save. Change the number only if your bank shows something different.</small>` + S.accounts.map((a) => {
      const exp = E.accountBalance(S, a.id);
      return `<div class="chk"><label>${esc(a.name)} <small>app says ${money(exp, a.currency)}</small></label><div class="row"><input name="r_${a.id}" inputmode="decimal" value="${exp.toFixed(2)}"><button class="btn sm" data-act="check-one" data-id="${a.id}" type="button">Save</button></div><small data-diff="${a.id}"></small></div>`;
    }).join('');
    const moveSel = UI.moveTo && S.accounts.some((a) => a.id === UI.moveTo) ? UI.moveTo : (S.accounts[1] || {}).id, fromSel = (S.accounts.find((a) => a.id !== moveSel) || {}).id;
    const moveBody = `<form class="form" data-form="transfer"><div class="row">
        <label>From<select name="from">${accOpts(fromSel)}</select></label>
        <label>To<select name="to">${accOpts(moveSel)}</select></label></div><div class="row">
        <label>Amount leaving<input name="out" inputmode="decimal" required></label>
        <label>Amount arriving <small>(edit if fees apply)</small><input name="in" inputmode="decimal"></label></div><div class="row">
        <label>Fee charged <small>(ATM, exchange; optional)</small><input name="fee" inputmode="decimal" placeholder="0"></label>
        <label>Date<input type="date" name="date" value="${t}"></label></div>
        <small class="muted">Cash withdrawal: From your bank, To your cash account. A transfer is not an expense. A fee counts as spending.</small>
        <div class="actions"><button class="btn" type="submit">Move money</button></div></form>`;
    const addBody = `<form class="form" data-form="account"><div class="row">
        <label>Name<input name="name" required placeholder="Chilean bank" autocomplete="off"></label>
        <label>Currency<select name="cur">${curOpts(main)}</select></label>
        <label>Balance now<input name="bal" inputmode="decimal" required placeholder="0"></label></div>
        <div class="actions"><button class="btn" type="submit">Add account</button></div></form>`;
    return `<section><div class="head"><h2>Accounts</h2></div>${checkDueHtml()}
      ${S.accounts.length ? `<div class="goal"><small class="muted">All accounts</small><div class="gbig">${mcode(f.total)}</div></div>
      <ul class="acl">${rows}</ul>` : '<p class="muted">No accounts yet.</p>'}
      ${reconHtml()}
      <div class="folds">
      ${S.accounts.length ? fold('acc-check', 'Balance check', S.settings.lastFullReconcile ? fdateY(S.settings.lastFullReconcile) : 'never', checkBody) : ''}
      ${mt ? fold('acc-move', 'Move money between accounts', '', moveBody) : ''}
      ${fold('acc-add', 'Add account', '', addBody)}
      ${fold('acc-corr', 'Corrections and transfers', '', recentMoves() || '<small class="muted">Nothing yet.</small>')}</div></section>`;
  }
  function reconHtml() {
    const rc = UI.recon; if (!rc) return '';
    const lines = rc.gaps.map((g) => { const a = S.accounts.find((x) => x.id === g.accId); const n = reconDays(g); return `<div class="row2" style="padding:6px 0"><span>${esc(a.name)}</span><span><b>${money(g.miss, a.currency)}</b> <small class="muted">missing${g.since ? ' since ' + fshort(g.since) : ''} · ${money(g.miss / n, a.currency)} a day</small></span></div>`; }).join('');
    return `<div class="goal" style="margin-top:10px"><b>Money is missing</b>${lines}
      <small class="muted">You have less than the app expected. Count it as small spending you forgot to log, or only fix the balance.</small>
      <div class="actions" style="margin-top:10px"><button class="btn sm" data-act="recon-spend">Count as spending</button><button class="btn alt sm" data-act="recon-fix">Only fix balance</button><button class="link" data-act="recon-cancel">Cancel</button></div>
      <small class="muted" style="display:block;margin-top:6px">Counting it spreads the amount over those days, split like your usual days, and it counts in your normal day.</small></div>`;
  }
  const reconDays = (g) => Math.min(7, Math.max(1, E.dn(today()) - E.dn(g.since || E.addDays(today(), -1))));
  // The usual split of an everyday day (without the bed), from the forecast.
  function usualMix() {
    const d = E.forecast(S, today()).daily, parts = { food: d.food, local: d.local, activities: d.activities, other: d.other }, sum = Object.values(parts).reduce((t, v) => t + v, 0);
    if (!(sum > 0)) return { food: 0.55, local: 0.15, activities: 0.1, other: 0.2 };
    Object.keys(parts).forEach((k) => (parts[k] /= sum)); return parts;
  }
  // Writes `total` (account currency) as small expenses over the given dates, split like a usual day.
  async function spreadSpending(accountId, total, dates, note) {
    const mix = usualMix(), cats = Object.keys(mix), n = dates.length; let left = Math.round(total * 100) / 100;
    for (let i = 0; i < n; i++) for (let j = 0; j < cats.length; j++) {
      const last = i === n - 1 && j === cats.length - 1;
      const amt = last ? left : Math.round((total / n) * mix[cats[j]] * 100) / 100; left = Math.round((left - amt) * 100) / 100;
      if (amt > 0) await addExpenseRecord({ date: dates[i], category: cats[j], amount: amt, accountId, note, unlogged: true, fromEstimate: note === 'Day total' || undefined });
    }
  }
  async function markFull() { if (S.accounts.length && S.accounts.every((a) => a.lastReconciled === today())) { S.settings.lastFullReconcile = today(); await saveSettings(); } }
  async function reconFinish() {
    const rc = UI.recon; if (!rc) return;
    for (const g of rc.gaps) { const a = S.accounts.find((x) => x.id === g.accId); if (a) await save('accounts', Object.assign({}, a, { lastReconciled: today() })); }
    await markFull();
    UI.recon = null; render();
  }
  function recentMoves() {
    const items = [].concat(
      S.transfers.map((t) => ({ d: t.date, html: `Moved ${money(t.amountOut, accCur(t.fromId))} from ${esc(accName(t.fromId))} to ${esc(accName(t.toId))} (${money(t.amountIn, accCur(t.toId))})`, id: t.id, st: 'transfers' })),
      S.adjustments.map((j) => ({ d: j.date, html: `Balance correction on ${esc(accName(j.accountId))}: ${j.amount > 0 ? '+' : ''}${money(j.amount, accCur(j.accountId))}`, id: j.id, st: 'adjustments' }))
    ).sort((a, b) => (a.d < b.d ? 1 : -1)).slice(0, 8);
    if (!items.length) return '';
    return `<ul class="list">${items.map((i) => `<li><span>${i.html}<br><small class="muted">${fdateY(i.d)}</small></span><button class="link danger" data-act="del-move" data-store="${i.st}" data-id="${i.id}">Undo</button></li>`).join('')}</ul>`;
  }
  const accName = (id) => (S.accounts.find((a) => a.id === id) || {}).name || 'deleted account';
  const accCur = (id) => (S.accounts.find((a) => a.id === id) || {}).currency || S.settings.mainCurrency;

  // ---------- Expenses ----------
  const EXP_ICON = {
    food: '<path d="M7 3v7M4.5 3v4.5a2.5 2.5 0 0 0 5 0V3M7 10v11M17 3c-2.2 1.8-3 4-3 6.5 0 2 1 3 3 3V21"/>',
    accommodation: '<path d="M3 19V7M3 15h18v4M21 15v-3a3 3 0 0 0-3-3h-7v6M7 12.5h.01"/>',
    local: '<rect x="4" y="4" width="16" height="13" rx="2.5"/><path d="M4 11h16M8 21v-4M16 21v-4M8 14h.01M16 14h.01"/>',
    activities: '<path d="M12 3l2.6 5.6 6 .7-4.4 4.2 1.2 6L12 16.5 6.6 19.5l1.2-6L3.4 9.3l6-.7z"/>',
    intl: '<path d="M21 3L3 10.5l7 2.5 2.5 7z"/>',
    occasional: '<path d="M5 8h14l-1 12H6zM9 8a3 3 0 0 1 6 0"/>',
    other: '<circle cx="6" cy="12" r="1.3"/><circle cx="12" cy="12" r="1.3"/><circle cx="18" cy="12" r="1.3"/>'
  };
  const eicon = (c) => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${EXP_ICON[c]}</svg>`;
  function viewExp(f) {
    if (!S.accounts.length) return '<section><div class="empty"><b>Add an account first</b><span class="muted">Each expense is paid from an account.</span><div><button class="btn" data-act="tab" data-tab="acc">Add account</button></div></div></section>';
    const tr = f.trip;
    const list = S.expenses.filter((e) => !tr || e.tripId === tr.id).sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0));
    const total = list.reduce((s, e) => s + E.mainOf(S, e), 0);
    const days = tr && today() > tr.start ? E.nightsOf(tr.start, today()) + 1 : 1;
    const todayTotal = list.filter((e) => e.date === today()).reduce((s, e) => s + E.mainOf(S, e), 0);
    const groups = []; list.slice(0, 200).forEach((e) => { let g = groups[groups.length - 1]; if (!g || g.d !== e.date) groups.push((g = { d: e.date, items: [], sum: 0 })); g.items.push(e); g.sum += E.mainOf(S, e); });
    const row = (e) => {
      const own = e.paidCur && !e.split, cur = own ? e.paidCur : e.currency, amt = own ? e.paidAmount : e.amount;   // a shared room shows your share
      const nights = e.category === 'accommodation' ? E.nightsOf(e.from || e.date, e.to || E.addDays(e.from || e.date, 1)) : 0;
      const bits = [e.note ? E.CAT_LABEL[e.category].split(' (')[0] : '', accName(e.accountId), nights > 1 ? plural(nights, 'night', 'nights') : '', e.split ? 'your share of ' + e.split : '', e.lasts > 1 ? 'lasts ' + e.lasts + ' days · ' + lfmt(E.mainOf(S, e) / e.lasts) + ' a day' : '', e.fromEstimate ? 'estimate' : '', e.essential ? 'essential' : '', e.oneOff ? 'one-off' : '', e.useDate && e.useDate > e.date ? 'for ' + fshort(e.useDate) : ''].filter(Boolean);
      return `<li class="erow" data-act="open-exp" data-id="${e.id}" tabindex="0"><span class="eic" ${catColor(e.category)}>${eicon(e.category)}</span>
        <div class="et"><b>${esc(e.note || E.CAT_LABEL[e.category].split(' (')[0])}</b><small class="muted">${esc(bits.join(' · '))}</small></div>
        <div class="ea"><b>${money(amt, cur)}</b>${cur !== S.settings.mainCurrency ? `<small class="muted">≈ ${mc(E.mainOf(S, e))}</small>` : ''}</div></li>`;
    };
    return `<section class="exp-head"><p class="k">Spent${tr ? ' on ' + esc(tr.name) : ''}</p><div class="big">${mcode(total)}</div>
      <p class="s">${list.length ? mc(total / days) + ' a day' : 'Nothing logged yet'}${todayTotal ? ' · today ' + mc(todayTotal) : ''}</p></section>
    <p class="linkrow"><button class="btn alt sm" data-act="tab" data-tab="plan">Income, subscriptions and bookings</button></p>
    ${reviewHtml(f)}
    <section>${groups.length ? groups.map((g) => `<div class="day-h"><span>${fdateY(g.d)}</span><b>${mc(g.sum)}</b></div><ul class="elist">${g.items.map(row).join('')}</ul>`).join('') : '<div class="empty"><b>No expenses yet</b><span class="muted">Tap "Add expense", type the amount and pick what it was.</span></div>'}</section>
    <button class="fab" data-act="add-exp" type="button"><svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"><path d="M12 5v14M5 12h14"/></svg> Add</button>`;
  }
  // ---------- Subscriptions ----------
  const PERIOD = { month: 'monthly', year: 'yearly', '2weeks': 'every 2 weeks' };
  const subNext = (x) => E.subDates(x, S.expenses.some((e) => e.subId === x.id && e.date === today()) ? E.addDays(today(), 1) : today(), E.addDays(today(), 400))[0] || null;
  function subCancelBox(x, f) {
    const f1 = E.forecast(S, today(), { cancelSubs: [x.id] }), pd = E.subPerDay(S, x);
    const dd = f.unlimitedNormal ? null : f1.unlimitedNormal ? Infinity : f1.daysNormal - f.daysNormal;
    const days = dd == null ? 'already no run-out date' : dd === Infinity ? 'no run-out date any more' : dd >= 1 ? '+' + plural(Math.round(dd), 'day', 'days') : 'less than 1 day';
    const tgt = f.target && f1.target ? `<div class="row2"><span class="muted">Travel until, a day</span><b>+${mc(f1.target.afford - f.target.afford)}</b></div>` : '';
    return `<div class="goal" style="margin:8px 0"><b>If you cancel ${esc(x.name)}</b>
      <div class="row2"><span class="muted">Costs you</span><b>${mc(pd)} a day</b></div><div class="row2"><span class="muted">Days left</span><b>${days}</b></div>${tgt}
      <div class="actions" style="margin-top:8px"><button class="btn alt sm" data-act="sub-check" data-id="${x.id}" type="button">Keep it</button><button class="btn sm" data-act="sub-del" data-id="${x.id}" type="button">Cancel it</button></div></div>`;
  }
  function subsHtml(f) {
    const subs = S.settings.subs || [], main = S.settings.mainCurrency, ac = S.accounts.find((a) => a.id === defAcc()) || S.accounts[0];
    const act = subs.filter((x) => !x.paused);
    const sum = f.subsMonthly || 0;
    const rows = subs.map((x) => {
      const nx = subNext(x), a = S.accounts.find((q) => q.id === x.accountId);
      return `<li class="sub-r"><div class="sb"><b>${esc(x.name)}</b><small class="muted">${PERIOD[x.period]}${nx ? ' · next ' + fshort(nx) : ''} · ${esc(a ? a.name : 'no account')}${x.paused ? ' · paused' : ''}</small></div>
        <div class="sm"><b>${money(x.amount, x.currency)}</b>${x.currency !== main ? `<small class="muted">${mc(E.toMain(S, x.amount, x.currency))}</small>` : ''}</div></li>
        <li class="sub-a"><button class="link" data-act="sub-check" data-id="${x.id}" type="button">If I cancel</button><button class="link" data-act="sub-pause" data-id="${x.id}" type="button">${x.paused ? 'Resume' : 'Pause'}</button><button class="link danger" data-act="sub-del" data-id="${x.id}" type="button">Remove</button></li>
        ${UI.subSel === x.id ? `<li>${subCancelBox(x, f)}</li>` : ''}`;
    }).join('');
    const form = `<form class="form" data-form="sub" style="margin-top:10px"><div class="row">
      <label>Name<input name="name" required placeholder="Spotify" autocomplete="off"></label>
      <label>Amount<input name="amount" inputmode="decimal" required></label>
      <label>Currency<select name="cur">${curOpts(defCur(ac.id))}</select></label></div><div class="row">
      <label>Every<select name="period"><option value="month">Month</option><option value="year">Year</option><option value="2weeks">2 weeks</option></select></label>
      <label>Next charge<input type="date" name="start" value="${today()}"></label>
      <label>Paid from<select name="acc">${accOpts(ac.id)}</select></label></div>
      <small class="muted">The charge leaves the account on its date and shows in Expenses. It is a fixed cost: it lowers your days left, not your daily average.</small>
      <div class="actions"><button class="btn" type="submit">Add subscription</button></div></form>`;
    return fold('subs', 'Subscriptions', act.length ? mc(sum) + ' a month' : '', `${act.length ? `<small class="muted">${mc(sum / (365.25 / 12))} a day for all of them.</small>` : ''}<ul class="list sublist">${rows}</ul>${form}`);
  }
  async function materializeSubs() {
    const t = today(); let changed = false;
    for (const x of S.settings.subs || []) {
      if (x.paused) continue; const acc = S.accounts.find((a) => a.id === x.accountId); if (!acc) continue;
      for (const d of E.subDates(x, E.addDays(x.last || E.addDays(t, -1), 1), t)) {
        const diff = x.currency !== acc.currency, amt = diff ? E.fromMain(S, E.toMain(S, x.amount, x.currency), acc.currency) : x.amount;
        await addExpenseRecord(Object.assign({ date: d, category: 'other', amount: amt, accountId: acc.id, note: 'Subscription: ' + x.name, oneOff: true, subId: x.id }, diff ? { paidAmount: x.amount, paidCur: x.currency } : {}));
        changed = true;
      }
      if (x.last !== t) { x.last = t; changed = true; }
    }
    if (changed) await saveSettings();
  }
  function incomeListHtml() {
    const all = S.settings.incomes || []; if (!all.length) return '';
    const t = today(), groups = {};
    all.forEach((i) => { const g = (groups[i.seriesId] = groups[i.seriesId] || { src: i.source, amount: i.amount, cur: i.currency, repeat: i.repeat, rec: [], items: [] }); g.items.push(i); });
    const gs = Object.values(groups).sort((a, b) => (a.items[0].date < b.items[0].date ? 1 : -1));
    const ahead = all.filter((i) => i.date > t).reduce((s, i) => s + E.toMain(S, i.amount, i.currency), 0);
    const every = { week: 'every week', fortnight: 'every 2 weeks', month: 'every month', none: 'once' };
    return `<section class="folds">${fold('income', 'Income', ahead ? mc(ahead) + ' to arrive' : 'received', `<ul class="list">${gs.map((g) => {
      const dates = g.items.map((i) => i.date).sort(), got = dates.filter((d) => d <= t).length, fut = dates.length - got;
      return `<li><div><b>${esc(g.src)}</b></div><div class="amt">${money(g.amount, g.cur)}</div><div class="sub"><small class="muted">${every[g.repeat] || 'once'} · ${got} of ${dates.length} received${dates.length > 1 ? ' · until ' + fdate(dates[dates.length - 1]) : ' · ' + fdate(dates[0])}</small>
        <span>${fut && got ? `<button class="link" data-act="stop-income" data-id="${g.items[0].seriesId}">Stop future</button> ` : ''}<button class="link danger" data-act="del-income" data-id="${g.items[0].seriesId}">Delete</button></span></div></li>`;
    }).join('')}</ul>`)}</section>`;
  }
  // Bookings that are not fully paid yet: money you will owe, counted once on the due date.
  function upcomingHtml() {
    const list = S.bookings.filter((b) => b.status !== 'paid').sort((a, b) => ((a.date || a.checkIn || '') < (b.date || b.checkIn || '') ? -1 : 1));
    if (!list.length) return '';
    return `<section class="folds">${fold('upcoming', 'Upcoming', mc(list.reduce((s, b) => s + E.toMain(S, b.total, b.currency), 0)) + ' to pay', `<ul class="list">${list.map((b) => bookingRow(b)).join('')}</ul>`)}</section>`;
  }
  // The add / edit sheet. It lives outside #main so re-drawing the page never wipes what you are typing.
  function sheetHtml() {
    const ed = UI.editing ? S.expenses.find((e) => e.id === UI.editing) : null;
    if (ed) UI.expCat = ed.category;
    const accSel = ed ? ed.accountId : defAcc();
    const nights = ed && ed.category === 'accommodation' ? E.nightsOf(ed.from || ed.date, ed.to || E.addDays(ed.from || ed.date, 1)) : 1;
    const later = !ed && UI.mode === 'later', inc = !ed && UI.mode === 'income', dayM = !ed && UI.mode === 'day';
    const seg = ed ? '' : `<div class="seg" role="group" aria-label="Paid, pay later or income"><button type="button" data-act="sheet-mode" data-mode="paid" aria-pressed="${!later && !inc && !dayM}">Paid</button><button type="button" data-act="sheet-mode" data-mode="day" aria-pressed="${dayM}">Day</button><button type="button" data-act="sheet-mode" data-mode="later" aria-pressed="${later}">Pay later</button><button type="button" data-act="sheet-mode" data-mode="income" aria-pressed="${inc}">Income</button></div>`;
    const title = ed ? 'Edit expense' : later ? 'New booking' : inc ? 'Add income' : dayM ? 'Add a day' : 'Add expense';
    if (dayM) return `<div class="sheet" role="dialog" aria-modal="true" aria-label="${title}"><i class="grab" data-swipe></i>
      <div class="sheet-h" data-swipe><button type="button" class="link" data-act="close-sheet">Close</button><b>${title}</b><span></span></div>
      <div class="sheet-f"><div class="sheet-body">${seg}${dayBody()}</div>
        <div class="sheet-foot"><button class="btn alt" type="button" data-act="close-sheet">Close</button><button class="btn" type="button" data-act="day-save">Save day</button></div></div></div>`;
    if (inc) return `<div class="sheet" role="dialog" aria-modal="true" aria-label="${title}"><i class="grab" data-swipe></i>
      <div class="sheet-h" data-swipe><button type="button" class="link" data-act="close-sheet">Close</button><b>${title}</b><span></span></div>
      <form data-form="income" id="incForm" class="sheet-f"><div class="sheet-body">${seg}${incomeFormBody(accSel)}</div>
        <div class="sheet-foot"><button class="btn alt" type="button" data-act="close-sheet">Close</button><button class="btn" type="submit">Add income</button></div></form></div>`;
    if (later) return `<div class="sheet" role="dialog" aria-modal="true" aria-label="${title}"><i class="grab" data-swipe></i>
      <div class="sheet-h" data-swipe><button type="button" class="link" data-act="close-sheet">Close</button><b>${title}</b><span></span></div>
      <form data-form="booking" id="bookForm" class="sheet-f"><div class="sheet-body">${seg}${bookFormBody(UI.f)}</div>
        <div class="sheet-foot"><button class="btn alt" type="button" data-act="close-sheet">Close</button><button class="btn" type="submit">Add booking</button></div></form></div>`;
    return `<div class="sheet" role="dialog" aria-modal="true" aria-label="${title}"><i class="grab" data-swipe></i>
      <div class="sheet-h" data-swipe><button type="button" class="link" data-act="close-sheet">Close</button><b>${title}</b><span></span></div>
      <form data-form="expense" id="expForm" class="sheet-f">
        <div class="sheet-body">${seg}
          <div class="amt-row"><select name="cur" aria-label="Currency">${curOpts(ed ? ed.paidCur || ed.currency : defCur(accSel))}</select>
            <input name="amount" class="bigin" inputmode="decimal" required placeholder="0" autocomplete="off" aria-label="Amount" value="${ed ? (ed.paidAmount != null ? ed.paidAmount : ed.amount) : ''}"></div>
          <button type="button" class="srow" data-act="toggle-cats"><span class="eic" id="itemIc" ${catColor(UI.expCat)}>${eicon(UI.expCat)}</span><span class="lbl"><small>Item</small><b id="itemLabel">${E.CAT_LABEL[UI.expCat]}</b></span><i aria-hidden="true">›</i></button>
          <div class="catlist" id="catList" hidden>${E.ALL_CATS.map((c) => `<button type="button" class="crow" data-act="set-cat" data-cat="${c}"><span class="eic" ${catColor(c)}>${eicon(c)}</span>${E.CAT_LABEL[c]}</button>`).join('')}</div>
          <label class="srow2">Paid with<select name="acc">${accOpts(accSel)}</select></label>
          <label class="srow2" data-xcur hidden>Charged to account <small>(optional)</small><input name="charged" inputmode="decimal" placeholder="app converts" value="${ed && ed.charged ? ed.charged : ''}"></label>
          ${ed ? '' : '<label class="srow2"><span>Fee charged <small>(ATM, exchange)</small></span><input name="fee" inputmode="decimal" placeholder="optional"></label>'}
          <label class="srow2" data-cats="accommodation" hidden>Check in<input type="date" name="in" value="${ed ? ed.from || ed.date : UI.expDate || today()}"></label>
          <label class="srow2" data-cats="accommodation" hidden>Check out<input type="date" name="out" value="${ed ? ed.to || E.addDays(ed.from || ed.date, nights) : E.addDays(UI.expDate || today(), 1)}"></label>
          <div class="srow2 stayinfo" data-cats="accommodation" hidden><small class="muted" id="stayInfo"></small></div>
          <label class="srow2 check" data-cats="accommodation" hidden><span>Shared room: count only my share</span><input type="checkbox" name="split" ${ed && ed.split ? 'checked' : ''}></label>
          <label class="srow2" data-cats="accommodation" data-people hidden>People sharing<input name="people" inputmode="numeric" value="${ed && ed.split ? ed.split : 2}"></label>
          <label class="srow2" data-cats="occasional" hidden>Type<select name="kind"><option value="discretionary" ${ed && !ed.essential ? 'selected' : ''}>Nice to have</option><option value="essential" ${ed && ed.essential ? 'selected' : ''}>Essential</option></select></label>
          <label class="srow2 check" data-cats="other" hidden><span>One-off (SIM, insurance): keep out of my daily average</span><input type="checkbox" name="oneOff" ${ed && ed.oneOff ? 'checked' : ''}></label>
          <label class="srow2"><span id="dateLbl">Date</span><input type="date" name="date" value="${ed ? ed.date : UI.expDate || today()}"></label>
          <label class="srow2" data-cats="food" hidden>Groceries for how many days?<select name="lasts"><option value="">Not groceries</option>${[1, 2, 3, 4, 5, 6, 7, 10, 14].map((n) => `<option value="${n}" ${ed && ed.lasts === n ? 'selected' : ''}>${n} ${n === 1 ? 'day' : 'days'}</option>`).join('')}</select></label>
          <small class="muted" id="lastsInfo" data-cats="food" hidden></small>
          <label class="srow2" data-cats="food,local,activities,other,occasional" hidden>Used on a later day <small class="muted">(optional)</small><input type="date" name="useDate" min="${E.addDays(today(), 1)}" value="${ed && ed.useDate ? ed.useDate : ''}"></label>
          <label class="srow2">Note<input name="note" autocomplete="off" placeholder="Optional" value="${esc(ed ? ed.note : '')}"></label>
        </div>
        <div class="sheet-foot">${ed ? `<button type="button" class="btn warn" data-act="del-exp" data-id="${ed.id}">Delete</button>` : ''}<button class="btn alt" type="button" data-act="close-sheet">Close</button><button class="btn" type="submit">${ed ? 'Save' : 'Add expense'}</button></div>
      </form></div>`;
  }
  function safeTop() { let p = $('#safeProbe'); if (!p) { p = document.createElement('div'); p.id = 'safeProbe'; p.style.cssText = 'position:fixed;top:0;left:0;width:0;height:env(safe-area-inset-top,0px);visibility:hidden'; document.body.appendChild(p); } return p.offsetHeight || 0; }
  function fitSheet() {
    const sh = $('#sheetWrap .sheet'), vv = window.visualViewport; if (!sh || !vv) return;
    const gap = Math.max(56, safeTop() + 40);   // keeps a tappable strip below the clock and notch
    sh.style.top = vv.offsetTop + gap + 'px'; sh.style.height = Math.max(300, vv.height - gap) + 'px';   // stays above the keyboard
  }
  function renderSheet() {
    const w = $('#sheetWrap'); if (!w) return;
    w.hidden = !UI.sheet; document.body.classList.toggle('sheet-open', !!UI.sheet);
    if (!UI.sheet) { w.innerHTML = ''; UI.mode = 'paid'; return; }
    w.innerHTML = sheetHtml(); syncForms(); fitSheet();
    const di = $('#dayin'); if (di) { dayPreview(); if (UI.dayFocus) { di.focus(); UI.dayFocus = false; } return; }
    const inp = $('#expForm [name=amount]') || $('#bookForm [name=price]'); if (inp) inp.focus();
  }
  if (window.visualViewport) { visualViewport.addEventListener('resize', fitSheet); visualViewport.addEventListener('scroll', fitSheet); }
  function reviewHtml(f) {
    const tr = f.trip; if (!tr) return '';
    const rows = E.buildDays(S, today()).filter((r) => r.tripId === tr.id && r.prov).slice(-21).reverse();
    if (!rows.length) return '';
    return `<section class="folds">${fold('review', 'Days to review', plural(rows.length, 'day', 'days'), `
      <p class="muted" style="margin-bottom:6px"><small>You recorded nothing on these days. The forecast counts an estimate, but your account balances are untouched until you accept it. Amounts are in ${S.settings.mainCurrency}.</small></p>
      ${rows.map((r) => `<div class="review" data-date="${r.date}"><div class="head" style="margin:0"><b>${fdate(r.date)}</b><small class="muted">${r.country ? esc(r.country) : ''}</small></div>
        <div class="row">${E.PROV_CATS.map((c) => `<label>${E.CAT_LABEL[c].split(' (')[0]}<input name="${c}" inputmode="decimal" value="${r.prov[c].toFixed(2)}"></label>`).join('')}
          <label>Paid with<select name="acc">${accOpts(defAcc())}</select></label></div>
        <div class="actions"><button class="btn sm" data-act="accept-day" data-date="${r.date}">Accept</button><button class="btn alt sm" data-act="zero-day" data-date="${r.date}">I spent nothing</button><button class="link" data-act="add-for-day" data-date="${r.date}">Enter real expenses</button></div></div>`).join('')}`)}
    </section>`;
  }

  // ---------- Bookings (shown under Expenses as "Upcoming") ----------
  const BTYPES = [['accommodation', 'Accommodation'], ['intl', 'International transport'], ['local', 'Local transport'], ['activities', 'Activity or tour'], ['other', 'Other']];
  const STATUS = { planned: 'Planned', booked: 'Booked, pay on arrival', paid: 'Paid' };
  // Income form (inside the add sheet)
  function incomeFormBody(accSel) {
    const a0 = S.accounts.find((a) => a.id === accSel) || S.accounts[0];
    return `<div class="amt-row"><select name="cur" aria-label="Currency">${curOpts(defCur(a0.id))}</select><input name="amount" class="bigin" inputmode="decimal" required placeholder="0" autocomplete="off" aria-label="Amount"></div>
      <label class="srow2">Source<input name="source" placeholder="Hostel work" autocomplete="off"></label>
      <label class="srow2">Deposit to<select name="acc">${accOpts(accSel)}</select></label>
      <label class="srow2">Date<input type="date" name="date" value="${today()}"></label>
      <label class="srow2">Repeats<select name="repeat"><option value="none">Once</option><option value="week">Every week</option><option value="fortnight">Every 2 weeks</option><option value="month">Every month</option></select></label>
      <label class="srow2" data-until hidden>Until<input type="date" name="until" value="${(trip() && trip().end) || E.addDays(today(), 84)}"></label>
      <div class="incprev" id="incPrev" hidden></div>
      <p class="muted" style="margin-top:10px"><small>Payments dated after today are counted in the days left on the day they arrive. Past and today's payments go straight into the account.</small></p>`;
  }
  function incOccurrences(f) {
    const amt = num(f.amount.value); if (!(amt > 0)) return null;
    const acc = S.accounts.find((a) => a.id === f.acc.value) || S.accounts[0], cur = f.cur.value;
    const accAmt = cur === acc.currency ? amt : E.fromMain(S, E.toMain(S, amt, cur), acc.currency);
    const date = f.date.value || today(), rep = f.repeat.value, until = rep === 'none' ? null : f.until.value || E.addDays(date, 84);
    if (until && until < date) return null;
    return E.incomeDates(date, rep, until).map((d) => ({ id: 'p', seriesId: 'p', source: '', amount: accAmt, currency: acc.currency, accountId: acc.id, date: d }));
  }
  function incPreview(f) {
    const box = $('#incPrev', f); if (!box) return;
    const occ = incOccurrences(f); if (!occ) { box.hidden = true; return; }
    const S2 = Object.assign({}, S, { settings: Object.assign({}, S.settings, { incomes: (S.settings.incomes || []).concat(occ) }) });
    const a = E.forecast(S, today()), b = E.forecast(S2, today());
    const fmt = (x) => (x.unlimitedNormal ? '2+' : String(Math.floor(x.daysNormal)));
    const diff = b.unlimitedNormal || a.unlimitedNormal ? null : Math.floor(b.daysNormal) - Math.floor(a.daysNormal);
    box.hidden = false;
    box.innerHTML = `<small class="muted">${plural(occ.length, 'payment', 'payments')}, ${mc(occ.reduce((t, i) => t + E.toMain(S, i.amount, i.currency), 0))} in total</small><div class="row2"><span><b>${fmt(a)}</b> days now</span><span>→</span><span class="g"><b>${fmt(b)} days</b>${diff ? ' (' + (diff > 0 ? '+' : '') + diff + ')' : ''}</span></div>`;
  }

  // Quick add: one line like "45 cny metro", plus repeat chips for things you buy often.
  // "45 cny metro bank" -> the account named "Bank" is used and its name is not kept in the note.
  function quickParse(text) {
    let txt = String(text || ''), acc = null;
    const esc2 = (x) => x.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    for (const a of S.accounts.slice().sort((x, y) => y.name.length - x.name.length)) {
      if (!a.name.trim()) continue;
      const re = new RegExp('(^|\\s)(?:(?:with|on|from|using)\\s+)?' + esc2(a.name.trim()) + '(?=\\s|$)', 'i');
      if (re.test(txt)) { acc = a; txt = txt.replace(re, ' '); break; }
    }
    const q = E.parseQuick(txt, currencies(), today());
    return q ? Object.assign(q, { acc }) : null;
  }
  const dayAcc = () => UI.day.acc || defAcc();
  const dayHas = (d) => { const tr = trip(); return S.expenses.some((e) => e.date === d && !e.fromEstimate && (!tr || e.tripId === tr.id) && E.DAY_CATS.concat('occasional').includes(e.category)); };
  function dayBody() {
    const D = UI.day || (UI.day = { date: today(), items: [], acc: null, text: '' }), tr = trip(), t = today();
    const strip = Array.from({ length: 7 }, (_, i) => E.addDays(t, i - 6)).map((d) => {
      const miss = tr && d >= tr.start && !dayHas(d), wd = new Date(d + 'T00:00:00').toLocaleDateString('en-AU', { weekday: 'short' });
      return `<button type="button" class="dd ${D.date === d ? 'on' : ''} ${miss ? 'miss' : ''}" data-act="day-pick" data-date="${d}"><span>${wd}</span><b>${+d.slice(8)}</b><small>${miss ? 'none' : ''}</small></button>`;
    }).join('');
    const mainTot = D.items.reduce((s2, i) => s2 + E.toMain(S, i.amount, i.cur), 0);
    const list = D.items.map((i, k) => `<li class="di"><span class="eic" ${catColor(i.cat)}>${eicon(i.cat)}</span><span class="dl">${i.day ? 'Whole day' : esc(i.note || E.CAT_LABEL[i.cat].split(' (')[0])}<small class="muted">${i.day ? 'split like a usual day' : E.CAT_LABEL[i.cat].split(' (')[0]}</small></span><span class="dm">${money(i.amount, i.cur)}<small class="muted">${mc(E.toMain(S, i.amount, i.cur))}</small></span><button type="button" class="link" data-act="day-del" data-i="${k}" aria-label="Remove">✕</button></li>`).join('');
    return `<div class="dstrip" role="group" aria-label="Pick the day">${strip}</div>
      <label class="srow2">Other day<input type="date" name="dayDate" value="${D.date}" max="${t}"></label>
      <div class="k" style="margin:8px 0 4px"><b>${fdate(D.date, true)}</b></div>
      <ul class="dlist">${list || '<li class="muted"><small>Nothing yet. Type an amount and what it was, then press +.</small></li>'}</ul>
      <div class="dadd"><input id="dayin" value="${esc(D.text || '')}" placeholder="30 cny food" autocomplete="off" autocapitalize="off" enterkeyhint="done"><button type="button" class="btn" data-act="day-add" aria-label="Add entry">+</button></div>
      <div class="qprev" id="dayPrev"></div>
      <label class="srow2">Paid with<select name="dayacc">${accOpts(dayAcc())}</select></label>
      <div class="row2" style="margin-top:8px"><small class="muted">${plural(D.items.length, 'entry', 'entries')}</small><b>${mc(mainTot)}</b></div>
      <small class="muted">Type it like a message: amount, currency, item, an account name. <b>day 180</b> adds a whole-day total. Saves everything at once.</small>`;
  }
  function dayPreview() {
    const box = $('#dayPrev'), inp = $('#dayin'); if (!box || !inp) return; if (UI.day) UI.day.text = inp.value;
    if (!inp.value.trim()) { box.textContent = ''; return; }
    const q = quickParse(inp.value);
    if (!q) { box.innerHTML = '<small class="muted">Start with the amount, for example 30 cny food.</small>'; return; }
    const acc = q.acc || S.accounts.find((a) => a.id === dayAcc()) || S.accounts[0];
    box.innerHTML = [q.day ? 'Whole day' : '', money(q.amount, q.cur || defCur(acc.id)), q.day ? 'Split like a usual day' : q.cat ? E.CAT_LABEL[q.cat].split(' (')[0] : 'Other', acc.name, q.note].filter(Boolean).map((x) => `<span>${esc(x)}</span>`).join('');
  }

  // The "Pay later" form inside the add sheet (a booking: reserved now, paid later or partly paid).
  function bookFormBody(f) {
    const def0 = (f.rates && f.rates.country && E.COUNTRY_CUR[f.rates.country]) || S.settings.mainCurrency;
    const def = currencies().includes(def0) ? def0 : S.settings.mainCurrency;
    const tr = f.trip, seen = {}; UI.cityList = [];
    (tr ? S.stays.filter((x) => x.tripId === tr.id).sort((a, b) => (a.start < b.start ? -1 : 1)) : []).forEach((x) => { const k = (x.city || '') + '|' + x.country; if (!seen[k]) { seen[k] = 1; UI.cityList.push({ city: x.city || '', country: x.country }); } });
    const here = tr ? E.stayFor(S, today(), tr.id) : null, hereIdx = here ? UI.cityList.findIndex((c) => c.city === (here.city || '') && c.country === here.country) : -1;
    const countries = Object.keys(S.settings.destPrices).sort();
    return `<div class="amt-row"><select name="cur" aria-label="Currency">${curOpts(def)}</select><input name="price" class="bigin" inputmode="decimal" required placeholder="0" autocomplete="off" aria-label="Price"></div>
      <label class="srow2">Type<select name="cat">${BTYPES.map(([k, l]) => `<option value="${k}">${l}</option>`).join('')}</select></label>
      <label class="srow2">Name<input name="name" required placeholder="Chiang Mai hostel" autocomplete="off"></label>
      <label class="srow2" data-acc>City<select name="citySel">${UI.cityList.map((c, i) => `<option value="${i}" ${i === hereIdx ? 'selected' : ''}>${esc(c.city || 'Anywhere')}, ${esc(c.country)}</option>`).join('')}<option value="new" ${UI.cityList.length ? '' : 'selected'}>Another city…</option></select></label>
      <label class="srow2" data-newcity hidden>City name<input name="city" placeholder="Beijing" autocomplete="off"></label>
      <label class="srow2" data-newcity hidden>Country<input name="country" list="bookCountries" placeholder="China" autocomplete="off"></label>
      <datalist id="bookCountries">${countries.map((c) => `<option>${esc(c)}</option>`).join('')}</datalist>
      <label class="srow2" data-nonacc>Due date<input type="date" name="date" value="${today()}"></label>
      <label class="srow2" data-acc>Check-in<input type="date" name="in" value="${today()}"></label>
      <label class="srow2" data-acc>Check-out<input type="date" name="out" value="${E.addDays(today(), 1)}"></label>
      <label class="srow2" data-acc>Price is<select name="mode"><option value="total">Total for the stay</option><option value="night">Per night</option></select></label>
      <label class="srow2 check" data-acc><span>Shared room: count only my share</span><input type="checkbox" name="split"></label>
      <label class="srow2" data-acc data-people hidden>People sharing<input name="people" inputmode="numeric" value="2"></label>
      <label class="srow2">Status<select name="status">${['planned', 'booked'].map((k) => `<option value="${k}" ${k === 'booked' ? 'selected' : ''}>${STATUS[k]}</option>`).join('')}</select></label>
      <label class="srow2">Paid already (deposit)<input name="deposit" inputmode="decimal" placeholder="0"></label>
      <label class="srow2" data-depacc hidden>Deposit paid from<select name="dacc">${accOpts(defAcc())}</select></label>
      <label class="srow2" data-depacc hidden>Deposit paid on<input type="date" name="dpaid" value="${today()}"></label>`;
  }
  function bookingRow(b) {
    const nights = b.category === 'accommodation' && b.checkIn && b.checkOut ? E.nightsOf(b.checkIn, b.checkOut) : 0;
    const full = b.fullPrice || b.total;
    const per = nights ? ` · ${mc(E.toMain(S, full, b.currency) / nights)} a night` : '';
    const when = nights ? `${b.city ? esc(b.city) + ' · ' : ''}${fdate(b.checkIn)} to ${fdate(b.checkOut)} · ${plural(nights, 'night', 'nights')}${per}${b.split ? ` · your share of ${b.split}` : ''}` : fdate(b.date);
    return `<li><div><b>${esc(b.name)}</b> <span class="badge ${b.status}">${STATUS[b.status]}</span></div><div class="amt">${money(b.deposit && b.status === 'paid' ? b.fullPrice : b.total, b.currency)}</div>
      <div class="sub"><small class="muted">${b.deposit && b.status !== 'paid' ? `Deposit ${money(b.deposit, b.currency)} paid of ${money(b.fullPrice, b.currency)}, rest still due · ` : ''}${when}${b.currency !== S.settings.mainCurrency ? ' · ≈ ' + mc(E.toMain(S, b.total, b.currency)) : ''}</small>
      <span>${b.status !== 'paid' ? `<button class="link" data-act="pay-booking" data-id="${b.id}">Mark paid</button> ` : ''}<button class="link danger" data-act="del-booking" data-id="${b.id}">Delete</button></span></div>
      ${UI.paying === b.id ? `<form class="form" data-form="pay" data-id="${b.id}" style="grid-column:1/-1;margin-top:8px"><div class="row"><label>Paid from<select name="acc">${accOpts(UI.expAcc)}</select></label>
        <label>Amount taken from account<input name="charged" inputmode="decimal" placeholder="${b.total}"></label><label>Paid on<input type="date" name="paidOn" value="${today()}"></label></div>
        <div class="actions"><button class="btn sm" type="submit">Save payment</button><button type="button" class="link" data-act="pay-booking" data-id="${b.id}">Cancel</button></div></form>` : ''}</li>`;
  }

  // ---------- Simulator ----------
  function simBase(f) {
    const r = f.rates.rates;
    return { food: r.food, local: r.local, activities: r.activities, other: r.other, accommodation: r.accommodation, disc: f.disc, oneOff: 0, planned: S.settings.includePlanned !== false };
  }
  // Levers: realistic choices instead of free sliders. w = how much comfort it costs (1 small, 5 big).
  const LEVERS = [
    { k: 'cook', t: 'Cook 3 days a week', w: 1, apply: (x) => { x.food *= 1 - (3 / 7) * 0.5; }, hint: (s, b) => `food −${mc(s.food - s.food * (1 - (3 / 7) * 0.5))} a day` },
    { k: 'slow', t: 'Stay 7 days longer in each city', w: 2, apply: (x) => { x.local *= 0.75; }, hint: (s) => `local transport −${mc(s.local * 0.25)} a day` },
    { k: 'skip', t: 'Skip paid attractions 1 day in 3', w: 2, apply: (x) => { x.activities *= 0.65; }, hint: (s) => `activities −${mc(s.activities * 0.35)} a day` },
    { k: 'dorm', t: 'Dorm instead of private room', w: 3, apply: (x) => { x.accommodation *= 0.6; }, hint: (s) => `bed −${mc(s.accommodation * 0.4)} a night` },
    { k: 'vol', t: 'Volunteering or hosted days (10)', w: 5, apply: (x, s) => { x.saving += 10 * (s.food + s.accommodation); }, hint: (s) => `free bed and food, saves ${mc(10 * (s.food + s.accommodation))}` }
  ];
  const FLOORS = [['food', 0.6, 'Food'], ['local', 0.5, 'Local transport'], ['accommodation', 0.4, 'Accommodation']];
  function simOv(s, b, lev) {
    const x = Object.assign({}, s, { saving: 0 });
    LEVERS.forEach((L) => { if (lev[L.k]) L.apply(x, s); });
    if (!lev.vol) FLOORS.forEach(([k, fr]) => { x[k] = Math.max(x[k], b[k] * fr); });
    const ov = {};
    ['food', 'local', 'activities', 'other', 'accommodation'].forEach((k) => { if (Math.abs(x[k] - b[k]) > 0.004) ov[k] = x[k]; });
    if (Math.abs(x.disc - b.disc) > 0.004) ov.discretionaryWeekly = x.disc;
    const one = (x.oneOff || 0) - x.saving; if (Math.abs(one) > 0.004) ov.oneOffEssential = one;
    if (x.planned !== b.planned) ov.includePlanned = x.planned;
    return ov;
  }
  function simResult(f) {
    const b = UI.simBase, s = UI.sim, lev = UI.lev || (UI.lev = {});
    const warn = lev.vol ? [] : FLOORS.filter(([k, fr]) => s[k] < b[k] * fr - 0.004).map(([k, fr, l]) => `${l} can't go below ${Math.round(fr * 100)}% of your usual (${mc(b[k] * fr)}). Turn on volunteering to go lower.`);
    const sc = E.forecast(S, today(), simOv(s, b, lev)), dd = sc.daysNormal - f.daysNormal;
    const date = (x) => (x.unlimitedNormal ? '2+ years' : x.runOut ? fshort(x.runOut, true) : '-');
    const rows = LEVERS.map((L) => { const one = E.forecast(S, today(), simOv(s, b, { [L.k]: true })); return { L, g: one.unlimitedNormal && f.unlimitedNormal ? 0 : one.daysNormal - f.daysNormal }; });
    const best = rows.filter((r) => !lev[r.L.k] && r.g >= 1).sort((x, y) => y.g / y.L.w - x.g / x.L.w)[0];
    const comfy = E.forecast(S, today(), { food: b.food * 1.2, activities: b.activities * 1.3, accommodation: b.accommodation * 1.3 });
    const none = Object.keys(lev).every((k) => !lev[k]) && Math.abs(dd) < 0.5;
    return `<div class="goal"><div class="row2"><div><div class="gbig">${none ? '0' : (dd >= 0 ? '+' : '−') + Math.round(Math.abs(dd))} <small>days</small></div><small class="muted">compared with now</small></div>
        <div style="text-align:right"><b>${date(sc)}</b><div class="muted"><small>money runs out</small></div></div></div></div>
      <ul class="lev">${rows.map(({ L, g }) => `<li><button type="button" class="lv" data-act="lever" data-k="${L.k}" aria-pressed="${!!lev[L.k]}"><span class="lt">${L.t}<small class="muted">${L.hint(s, b)}</small></span><b class="${g > 0 ? 'pos' : ''}">${g >= 0.5 ? '+' + Math.round(g) + ' d' : '0'}</b><i class="sw"></i></button></li>`).join('')}</ul>
      ${warn.length ? `<div class="warnbox">${warn.map(esc).join('<br>')}</div>` : ''}
      ${best ? `<div class="goal" style="margin-top:10px"><b>Easiest win first</b><div class="row2"><span class="muted">${best.L.t}</span><span>+${Math.round(best.g)} days</span></div></div>` : ''}
      <div class="cmp3"><div><small>Now</small><b>${date(f)}</b></div><div class="on"><small>Your plan</small><b>${date(sc)}</b></div><div><small>Comfortable</small><b>${date(comfy)}</b></div></div>
      <small class="muted" style="display:block;margin-top:6px">Levers are estimates from typical savings, not promises. Comfortable means food +20%, activities +30%, beds +30%.</small>`;
  }
  function viewSim(f) {
    if (!S.accounts.length) return '<section><div class="empty"><b>Add an account first</b><span class="muted">The simulator needs your real balances to work from.</span></div></section>';
    UI.simBase = simBase(f);
    if (!UI.sim) UI.sim = Object.assign({}, UI.simBase);
    const s = UI.sim, inp = (k, label, hint) => `<label>${label}<input data-sim="${k}" inputmode="decimal" value="${(+s[k]).toFixed(2)}"><small>${hint}</small></label>`;
    const b = UI.simBase;
    return `<section><div class="head"><h2>What if I spend differently?</h2><button class="link" data-act="sim-reset">Reset</button></div>
      <p class="muted"><small>Nothing here changes your real expenses or balances. Amounts are in ${S.settings.mainCurrency}.</small></p></section>
    <section id="simOut">${simResult(f)}</section>
    <section class="folds">${fold('sim-fine', 'Fine-tune the numbers', '', `<div class="actions" style="margin-bottom:10px"><button class="btn alt sm" data-act="sim-preset" data-p="food">Food 25% cheaper</button><button class="btn alt sm" data-act="sim-preset" data-p="beds">Beds 20% cheaper</button></div>
      <div class="form"><div class="row">
      ${inp('food', 'Food per day', 'now ' + mc(b.food))}${inp('local', 'Local transport per day', 'now ' + mc(b.local))}${inp('activities', 'Activities per day', 'now ' + mc(b.activities))}${inp('other', 'Other per day', 'now ' + mc(b.other))}
      ${inp('accommodation', 'Accommodation per night', 'now ' + mc(b.accommodation) + ', only for nights without a booking')}${inp('disc', 'Souvenirs and clothes per week', 'now ' + mc(b.disc))}</div>
      <label>One-off essential purchase now, such as replacement shoes<input data-sim="oneOff" inputmode="decimal" value="${s.oneOff || ''}" placeholder="0"><small>Takes money once. Never becomes a weekly habit.</small></label>
      <label class="check"><input type="checkbox" data-sim-check="planned" ${s.planned ? 'checked' : ''}> Count "Planned" bookings as money I owe</label></div>`)}</section>`;
  }

  // ---------- Settings ----------
  const PRICE_KEYS = ['food', 'accommodation', 'local', 'activities', 'other'];
  // Destination prices are shown and edited in the main currency (each country remembers the currency it was saved in).
  const priceShown = (c, k) => { const p = S.settings.destPrices[c]; return String(+E.toMain(S, p[k] || 0, p.cur || 'USD').toFixed(1)); };
  function feesHtml() {
    const tr = trip(), list = S.expenses.filter((e) => e.fee && (!tr || !e.tripId || e.tripId === tr.id));
    const total = list.reduce((t, e) => t + E.mainOf(S, e), 0), by = {};
    list.forEach((e) => (by[e.accountId] = (by[e.accountId] || 0) + E.mainOf(S, e)));
    return fold('set-fees', 'Fees' + (tr ? ' on ' + esc(tr.name) : ''), mc(total), `<p class="muted" style="margin-bottom:8px"><small>ATM and exchange fees you add with "Fee charged" when logging an expense. They count as normal spending.</small></p>
      ${list.length ? `<table class="ledger">${Object.keys(by).map((id) => `<tr><td>${esc(accName(id))}</td><td>${mc(by[id])}</td></tr>`).join('')}<tr class="sum"><td>${plural(list.length, 'fee', 'fees')}</td><td>${mc(total)}</td></tr></table>` : '<p class="muted"><small>No fees logged yet.</small></p>'}`);
  }
  function viewSettings() {
    const st = S.settings;
    const prices = Object.keys(st.destPrices).sort();
    return `<section class="folds"><div class="head"><h2>Settings</h2></div>
      ${fold('set-general', 'General', st.mainCurrency + (st.defaultAccountId ? ' · ' + esc(accName(st.defaultAccountId)) : ''), `<form class="form" data-form="general">
        <div class="row"><label>Main currency<select name="main">${curOpts(st.mainCurrency)}</select></label>
          </div>
        <div class="row"><label>Default account<select name="defacc"><option value="">The last one I used</option>${S.accounts.map((a) => `<option value="${a.id}" ${a.id === st.defaultAccountId ? 'selected' : ''}>${esc(a.name)} (${a.currency})</option>`).join('')}</select></label></div>
        <div class="row"><label>Average spending over<select name="window">${[7, 14, 30].map((n) => `<option value="${n}" ${st.window === n ? 'selected' : ''}>last ${n} days</option>`).join('')}</select></label>
          <label>Switch to my own data after<select name="trust">${[3, 4, 5, 6, 7].map((n) => `<option value="${n}" ${st.trustDays === n ? 'selected' : ''}>${n} logged days</option>`).join('')}</select></label>
          <label>Souvenirs and clothes per week<input name="disc" inputmode="decimal" value="${st.discretionaryWeekly == null ? '' : st.discretionaryWeekly}" placeholder="Automatic from last 30 days"></label></div>
        <label class="check"><input type="checkbox" name="planned" ${st.includePlanned !== false ? 'checked' : ''}> Count "Planned" bookings as money I owe</label>
        <div class="actions"><button class="btn" type="submit">Save settings</button></div></form>`)}
      ${fold('set-reserve', 'Protected money', mc(st.reserve || 0), `<p class="muted" style="margin-bottom:8px"><small>Money you will not spend, for things like the flight home or a visa. It is taken off before the days are counted. Amounts are in ${st.mainCurrency}.</small></p>
        <form class="form" data-form="reserves">${(st.reserves || []).map((r, i) => `<div class="row"><label>Name<input name="rn_${i}" value="${esc(r.name)}" autocomplete="off"></label><label>Amount<input name="ra_${i}" inputmode="decimal" value="${r.amount}"></label></div>`).join('')}
        <div class="row"><label>Add a reserve<input name="rn_new" placeholder="Flight home" autocomplete="off"></label><label>Amount<input name="ra_new" inputmode="decimal" placeholder="0"></label></div>
        <p class="muted"><small>Empty the name or set the amount to 0 to remove one.</small></p>
        <div class="actions"><button class="btn" type="submit">Save</button></div></form>`)}
      ${feesHtml()}
      ${fold('set-rates', 'Exchange rates', st.ratesConfirmed ? 'confirmed' : 'check them', `<p class="muted" style="margin-bottom:8px"><small>Value in ${st.mainCurrency}. ${st.ratesConfirmed ? 'You have confirmed these rates.' : 'These are starter values, not live rates. Check them against your bank or Alipay, then save.'} Past expenses keep the rate they were saved at.</small></p>
      <form data-form="rates"><div class="rate-grid">${currencies().filter((c) => c !== st.mainCurrency).map((c) => `<label>1 ${c} = <small>${st.mainCurrency}</small><input name="rate_${c}" inputmode="decimal" value="${fmtRate(c)}"></label>`).join('')}</div>
        <div class="actions" style="margin-top:12px"><button class="btn" type="submit">Save rates</button><button class="btn alt" type="button" data-act="fetch-rates">Update rates online</button></div>${st.ratesUpdated ? `<p class="muted" style="margin-top:8px"><small>Last updated online on ${fdateY(st.ratesUpdated)}.</small></p>` : ''}</form>
      <form class="form" data-form="addrate" style="margin-top:12px"><div class="row"><label>Add a currency (3-letter code)<input name="code" maxlength="3" placeholder="THB" autocapitalize="characters" required></label><label>1 unit = how many ${st.mainCurrency}<input name="rate" inputmode="decimal" placeholder="0.045" required></label></div><div class="actions"><button class="btn alt" type="submit">Add currency</button></div></form>`)}
      ${fold('set-prices', 'Destination prices', plural(prices.length, 'country', 'countries'), `<p class="muted" style="margin:0 0 8px"><small>Per day in ${st.mainCurrency} (bed is per night), used until you have your own data. Starter numbers from public traveller averages (Budget Your Trip, Trip.com and similar); bed and activities are partly my estimates. Edit them, or add a country.</small></p>
      <form data-form="prices"><div class="table-wrap"><table class="grid"><tr><th>Country</th><th>Food</th><th>Bed</th><th>Local</th><th>Activities</th><th>Other</th></tr>
        ${prices.map((c, i) => `<tr><td>${esc(c)}</td>${PRICE_KEYS.map((k) => `<td><input style="width:70px;min-height:36px;padding:6px" name="p_${i}_${k}" inputmode="decimal" value="${priceShown(c, k)}"></td>`).join('')}</tr>`).join('')}</table></div>
        <div class="actions" style="margin-top:12px"><button class="btn" type="submit">Save prices</button></div></form>
      <form class="form" data-form="addprice" style="margin-top:12px"><div class="row"><label>New country<input name="country" required></label><label>Food<input name="food" inputmode="decimal" required></label><label>Bed<input name="acc" inputmode="decimal" required></label><label>Local<input name="local" inputmode="decimal" required></label><label>Activities<input name="act" inputmode="decimal" required></label><label>Other<input name="other" inputmode="decimal" required></label></div><div class="actions"><button class="btn alt" type="submit">Add country</button></div></form>`)}
      ${fold('set-data', 'Your data', 'backup', `<p class="muted"><small>Everything is stored on this device only${DB.volatile ? '. <b>Storage is unavailable in this browser, so data will be lost when you close it.</b>' : '.'} Safari can clear website data after weeks of non-use. Export a backup now and then.</small></p>
      <div class="actions" style="margin-top:10px"><button class="btn" data-act="export">Export backup</button><button class="btn alt" data-act="export-csv">Export expenses (CSV)</button><label class="btn alt" style="display:inline-block;cursor:pointer">Import backup<input type="file" accept="application/json,.json" data-change="import" hidden></label><button class="btn alt" data-act="persist">Ask browser to keep my data</button><button class="btn warn" data-act="reset">Erase everything</button></div>`)}
    </section>`;
  }

  // ---------- render ----------
  function render() {
    const f = E.forecast(S, today());
    UI.f = f;
    $('#tabs').innerHTML = TABS.map(([k, l]) => `<button data-act="tab" data-tab="${k}" ${UI.tab === k ? 'aria-current="page"' : ''}><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${ICON[k]}</svg><span>${l}</span></button>`).join('');
    const tr = f.trip; $('#tripPill').textContent = tr ? tr.name : 'No trip yet';
    const views = { dash: viewDash, dest: viewDest, acc: viewAcc, exp: viewExp, sim: viewSim, settings: viewSettings, plan: viewPlan };
    $('#main').innerHTML = views[UI.tab](f);
    syncForms(); setHdr(); renderTripMenu();
  }
  function renderTripMenu() {
    const m = $('#tripMenu'); if (!m) return;
    m.hidden = !UI.tripMenu;
    const cur = trip();
    m.innerHTML = S.trips.map((t) => `<button data-act="pick-trip" data-id="${t.id}" ${cur && cur.id === t.id ? 'aria-current="true"' : ''}>${esc(t.name)}</button>`).join('') + '<button data-act="tab" data-tab="dest" class="manage">Manage trips</button>';
  }
  window.addEventListener('resize', setHdr); window.addEventListener('orientationchange', setHdr);
  function syncForms() {
    const ef = $('#expForm');
    if (ef) {
      $$('[data-cats]', ef).forEach((el) => (el.hidden = !el.dataset.cats.split(',').includes(UI.expCat)));
      const pe = $('[data-people]', ef); if (pe) pe.hidden = UI.expCat !== 'accommodation' || !ef.split.checked;
      const li = $('#lastsInfo'), ln = Number(ef.lasts && ef.lasts.value);
      if (li) { const am = num(ef.amount.value); li.textContent = ln > 1 && am > 0 ? 'Leaves your account today. Counted as ' + (am / ln).toFixed(am / ln < 10 ? 2 : 0) + ' ' + (ef.cur.value || '') + ' a day for ' + ln + ' days (' + fshort(ef.date.value || today()) + ' to ' + fshort(E.addDays(ef.date.value || today(), ln - 1)) + ').' : ln === 1 ? 'Counted as one day of food.' : 'Snacks, fruit, hike food, supplies: spread the cost over the days you eat it.'; }
      $('[data-xcur]', ef).hidden = ef.cur.value === accCur(ef.acc.value);
      const stay = UI.expCat === 'accommodation'; $('#dateLbl').textContent = stay ? 'Paid on' : 'Date';
      if (stay && ef.in && ef.out) {
        if (ef.in.value && (!ef.out.value || ef.out.value <= ef.in.value)) ef.out.value = E.addDays(ef.in.value, 1);
        const n = ef.in.value && ef.out.value ? E.nightsOf(ef.in.value, ef.out.value) : 1, amt = num(ef.amount.value), ppl = ef.split.checked ? Math.max(2, parseInt(ef.people.value, 10) || 2) : 1;
        const acc = S.accounts.find((a) => a.id === ef.acc.value), cur = ef.cur.value;
        let inAcc = amt / ppl; if (acc && cur !== acc.currency) inAcc = E.fromMain(S, E.toMain(S, amt, cur), acc.currency) / ppl;
        $('#stayInfo').innerHTML = amt > 0 && acc ? `${plural(n, 'night', 'nights')} · <b>${money(amt / ppl / n, cur)} a night</b> (${mc(E.toMain(S, amt / ppl / n, cur))})<br>Money leaves ${esc(acc.name)} on ${fdate(ef.date.value || today())}. It then has ${money(E.accountBalance(S, acc.id) - inAcc, acc.currency)}.<br>The average per night uses the stay dates, not the payment date.` : `${plural(n, 'night', 'nights')}. Enter the total price to see the cost per night.`;
      }
    }
    const inf = $('#incForm');
    if (inf) { $('[data-until]', inf).hidden = inf.repeat.value === 'none'; incPreview(inf); }
    const bf = $('#bookForm');
    if (bf) {
      const acc = bf.cat.value === 'accommodation';
      $$('[data-acc]', bf).forEach((el) => (el.hidden = !acc)); $$('[data-nonacc]', bf).forEach((el) => (el.hidden = acc));
      $$('[data-depacc]', bf).forEach((el) => (el.hidden = !(num(bf.deposit.value) > 0)));
      $$('[data-newcity]', bf).forEach((el) => (el.hidden = !acc || bf.citySel.value !== 'new'));
      $('[data-people]', bf).hidden = !acc || !bf.split.checked;
    }
  }
  function go(tab) { UI.tab = tab; UI.editing = null; UI.sheet = false; render(); renderSheet(); window.scrollTo(0, 0); }

  // ---------- actions ----------
  async function addExpenseRecord(o) {
    const acc = S.accounts.find((a) => a.id === o.accountId);
    const e = Object.assign({ id: uid(), currency: acc.currency, main: E.toMain(S, o.amount, acc.currency), tripId: (trip() || {}).id }, o);
    await save('expenses', e); return e;
  }
  async function dropEstimates(date, cat, exceptId) {
    const gone = S.expenses.filter((e) => e.fromEstimate && e.date === date && e.category === cat && e.id !== exceptId);
    for (const e of gone) await remove('expenses', e.id);
    return gone.length;
  }

  const handlers = {
    async setup(fd) {
      const main = fd.get('main'); const reserve = num(fd.get('reserve')) || 0;
      S.settings.mainCurrency = main; S.settings.reserve = reserve; S.settings.reserves = reserve > 0 ? [{ id: E.newId('r'), name: 'Reserve', amount: reserve }] : [];
      const t = { id: uid(), name: fd.get('trip').trim(), start: fd.get('start'), style: 'balanced' };
      await save('trips', t); S.settings.activeTripId = t.id;
      const country = (fd.get('country') || '').trim();
      if (country) await save('stays', { id: uid(), tripId: t.id, country, city: (fd.get('city') || '').trim(), start: t.start });
      const bal = num(fd.get('accBal'));
      if (fd.get('accName').trim() || !isNaN(bal)) await save('accounts', { id: uid(), name: fd.get('accName').trim() || 'Main account', currency: fd.get('accCur'), opening: isNaN(bal) ? 0 : bal });
      await saveSettings();
      if (!S.accounts.length) toast('Trip created. Add an account to start.');
      render();
    },
    async trip(fd) {
      if (UI.editTrip && trip()) {
        const t = Object.assign({}, trip(), { name: fd.get('name').trim(), start: fd.get('start'), end: fd.get('end') || undefined, style: fd.get('style') });
        await save('trips', t); UI.editTrip = false; toast('Trip saved.'); return render();
      }
      const t = { id: uid(), name: fd.get('name').trim(), start: fd.get('start'), end: fd.get('end') || undefined, style: fd.get('style') };
      await save('trips', t); S.settings.activeTripId = t.id; UI.showTrip = false; await saveSettings(); toast('Trip created.'); render();
    },
    async stay(fd) {
      const tr = trip(); if (!tr) return;
      const start = fd.get('start'), country = fd.get('country').trim();
      for (const s of S.stays.filter((x) => x.tripId === tr.id && !x.end && x.start < start)) await save('stays', Object.assign({}, s, { end: start }));
      await save('stays', { id: uid(), tripId: tr.id, country, city: fd.get('city').trim(), start, end: fd.get('end') || undefined });
      toast(S.settings.destPrices[country] ? 'Stay added. Estimates now follow this country.' : `Stay added. There are no price estimates for ${country} yet: add them in Settings, or log a few days.`);
      render();
    },
    async account(fd) {
      await save('accounts', { id: uid(), name: fd.get('name').trim(), currency: fd.get('cur'), opening: num(fd.get('bal')) || 0 });
      if (!(S.settings.rates[fd.get('cur')] > 0)) toast('Add an exchange rate for that currency in Settings.'); else toast('Account added.');
      render();
    },
    async transfer(fd) {
      const from = fd.get('from'), to = fd.get('to'); if (from === to) return toast('Choose two different accounts.');
      const out = num(fd.get('out')); if (!(out > 0)) return toast('Enter the amount leaving.');
      let inn = num(fd.get('in')); if (!(inn > 0)) inn = E.fromMain(S, E.toMain(S, out, accCur(from)), accCur(to));
      await save('transfers', { id: uid(), date: fd.get('date') || today(), fromId: from, toId: to, amountOut: out, amountIn: inn });
      const fee = num(fd.get('fee')), dt = fd.get('date') || today();
      if (fee > 0) await addExpenseRecord({ date: dt, category: 'other', amount: fee, accountId: from, note: 'Fee: moving money', fee: true });
      UI.moveTo = null; toast(fee > 0 ? 'Moved. The fee counts as spending.' : 'Moved. Neither balance counts it as spending.'); render();
    },
    async sub(fd) {
      const amount = num(fd.get('amount')); if (!(amount > 0)) return toast('Enter the amount.');
      S.settings.subs = (S.settings.subs || []).concat([{ id: uid(), name: fd.get('name').trim(), amount, currency: fd.get('cur'), accountId: fd.get('acc'), period: fd.get('period'), start: fd.get('start') || today(), last: E.addDays(today(), -1) }]);
      await saveSettings(); await materializeSubs(); UI.fold.subs = true; toast('Subscription added.'); render();
    },
    async floor(fd) {
      const a = S.accounts.find((x) => x.id === fd.get('id')); if (!a) return;
      const v = num(fd.get('floor')); await save('accounts', Object.assign({}, a, { floor: v > 0 ? v : 0 })); toast(v > 0 ? 'Minimum saved.' : 'Minimum removed.'); render();
    },
    async expense(fd) {
      const cat = UI.expCat, amount = num(fd.get('amount')); if (!(amount > 0)) return toast('Enter an amount above zero.');
      const accountId = fd.get('acc'), date = fd.get('date') || today(); UI.expAcc = accountId; UI.expDate = undefined;
      const acc = S.accounts.find((a) => a.id === accountId);
      const pcur = fd.get('cur') || acc.currency, charged = num(fd.get('charged'));
      const n = cat === 'accommodation' && fd.get('split') === 'on' ? Math.max(2, parseInt(fd.get('people'), 10) || 2) : 1;
      let accAmt = pcur === acc.currency ? amount : charged > 0 ? charged : E.fromMain(S, E.toMain(S, amount, pcur), acc.currency);
      accAmt = accAmt / n;
      const e = { id: UI.editing || uid(), date, category: cat, amount: accAmt, currency: acc.currency, accountId, main: E.toMain(S, accAmt, acc.currency), tripId: (trip() || {}).id, note: fd.get('note').trim() };
      if (pcur !== acc.currency || n > 1) { e.paidAmount = amount; e.paidCur = pcur; }
      if (pcur !== acc.currency && charged > 0) e.charged = charged;
      if (n > 1) e.split = n;
      const ud = fd.get('useDate'); if (ud && ud > date && cat !== 'accommodation') e.useDate = ud;
      const ls = Number(fd.get('lasts')); if (cat === 'food' && ls > 1) { e.lasts = ls; delete e.useDate; if (!e.note) e.note = 'Groceries'; }
      if (UI.editing) { const o = S.expenses.find((x) => x.id === UI.editing); Object.assign(e, { bookingId: o.bookingId, fromEstimate: undefined, noBalance: o.noBalance }); }
      if (cat === 'accommodation') {
        const ci = fd.get('in') || date, co = fd.get('out') || E.addDays(ci, 1); if (co <= ci) return toast('Check-out must be after check-in.');
        e.from = ci; e.to = co; if (!fd.get('in')) e.date = date;
      }
      if (cat === 'occasional') e.essential = fd.get('kind') === 'essential';
      if (cat === 'other') e.oneOff = fd.get('oneOff') === 'on';
      await save('expenses', e);
      const dropped = E.DAY_CATS.includes(cat) ? await dropEstimates(date, cat, e.id) : 0;
      const wasEdit = !!UI.editing; UI.editing = null; UI.sheet = false; renderSheet();
      const fee = wasEdit ? 0 : num(fd.get('fee'));
      if (fee > 0) await addExpenseRecord({ date, category: 'other', amount: fee, accountId, note: 'Fee: ' + (e.note || E.CAT_LABEL[cat].split(' (')[0]), fee: true });
      toast(wasEdit ? 'Saved.' : dropped ? 'Added. It replaced the estimate for that day.' : 'Added.'); render();
    },
    async booking(fd) {
      const cat = fd.get('cat'), status = fd.get('status'); let newStay = null; let price = num(fd.get('price')); if (!(price > 0)) return toast('Enter a price.');
      const b = { id: uid(), name: fd.get('name').trim(), category: cat, currency: fd.get('cur'), status };
      if (cat === 'accommodation') {
        b.checkIn = fd.get('in'); b.checkOut = fd.get('out'); if (!(b.checkIn && b.checkOut && b.checkOut > b.checkIn)) return toast('Check-out must be after check-in.');
        b.date = b.checkIn; const n = E.nightsOf(b.checkIn, b.checkOut); if (fd.get('mode') === 'night') price *= n;
        let city, country; const sel = fd.get('citySel');
        if (sel === 'new' || !UI.cityList.length) { city = (fd.get('city') || '').trim(); country = (fd.get('country') || '').trim(); if (!city || !country) return toast('Type the city and its country.'); }
        else { const c = UI.cityList[+sel]; city = c.city; country = c.country; }
        b.city = city; b.country = country; b.tripId = (trip() || {}).id;
        const people = fd.get('split') === 'on' ? Math.max(2, parseInt(fd.get('people'), 10) || 2) : 1;
        if (people > 1) { b.fullTotal = price; b.split = people; price = price / people; }
        newStay = await ensureStay(trip(), city, country, b.checkIn, b.checkOut);
      } else b.date = fd.get('date');
      b.total = price;
      const dep = status === 'paid' ? 0 : (num(fd.get('deposit')) || 0);
      if (dep > 0) {
        if (!(dep < price)) return toast('The deposit must be less than the price. Use "Paid" if it is all paid.');
        if (!S.accounts.length) return toast('Add an account to pay the deposit from.');
        b.fullPrice = price; b.deposit = dep; b.total = price - dep;
      }
      await save('bookings', b);
      if (dep > 0) await payDeposit(b, fd.get('dacc'), dep, fd.get('dpaid'));
      if (status === 'paid') { if (!S.accounts.length) return toast('Add an account to pay from.'); await payBooking(b, fd.get('acc'), num(fd.get('charged')), fd.get('paidOn')); }
      UI.fold.upcoming = true; UI.sheet = false; renderSheet(); toast(newStay ? `Booking added. I also added a ${newStay.city || newStay.country} stay for those dates.` : 'Booking added.'); render();
    },
    async pay(fd, form) {
      const b = S.bookings.find((x) => x.id === form.dataset.id); UI.paying = null;
      await payBooking(b, fd.get('acc'), num(fd.get('charged')), fd.get('paidOn')); toast('Marked paid. The money left your account once.'); render();
    },
    async general(fd) {
      const st = S.settings, main = fd.get('main');
      let factor = 1; // amounts typed in this form are in the OLD main currency until we convert
      if (main !== st.mainCurrency) {
        if (!(st.rates[main] > 0) || !(st.rates[st.mainCurrency] > 0)) return toast('Add exchange rates for both currencies first.');
        if (!await ask(`Switch main currency to ${main}? Past expenses are converted at today's rates.`)) return;
        factor = st.rates[main] / st.rates[st.mainCurrency];
        for (const e of S.expenses) { e.main = E.mainOf(S, e) * factor; await DB.put('expenses', e); }
        st.mainCurrency = main;
      }
      (st.reserves || []).forEach((r) => (r.amount *= factor)); st.reserve = E.reserveTotal(st); st.defaultAccountId = fd.get('defacc') || ''; st.window = +fd.get('window'); st.trustDays = +fd.get('trust');
      const dv = num(fd.get('disc')); st.discretionaryWeekly = isNaN(dv) ? null : dv * factor; st.includePlanned = fd.get('planned') === 'on';
      await saveSettings(); UI.sim = null; toast('Saved.'); render();
    },
    async reserves(fd) {
      const out = [], old = S.settings.reserves || [];
      old.forEach((r, i) => { const n = String(fd.get('rn_' + i) || '').trim(), a = num(fd.get('ra_' + i)); if (n && a > 0) out.push({ id: r.id, name: n, amount: a }); });
      const nn = String(fd.get('rn_new') || '').trim(), na = num(fd.get('ra_new')); if (nn && na > 0) out.push({ id: E.newId('r'), name: nn, amount: na });
      S.settings.reserves = out; S.settings.reserve = E.reserveTotal(S.settings); await saveSettings(); toast('Saved.'); render();
    },
    async target(fd) {
      const tr = trip(), d = fd.get('target'); if (!tr) return;
      if (!d || d <= today()) return toast('Pick a date after today.');
      await save('trips', Object.assign({}, tr, { target: d })); UI.editTarget = false; toast('Saved.'); render();
    },
    async income(fd) {
      const amt = num(fd.get('amount')); if (!(amt > 0)) return toast('Enter an amount above zero.');
      const acc = S.accounts.find((a) => a.id === fd.get('acc')) || S.accounts[0], cur = fd.get('cur') || acc.currency;
      const accAmt = cur === acc.currency ? amt : E.fromMain(S, E.toMain(S, amt, cur), acc.currency);
      const date = fd.get('date') || today(), repeat = fd.get('repeat') || 'none', until = repeat === 'none' ? null : fd.get('until') || E.addDays(date, 84);
      if (until && until < date) return toast('"Until" must be after the first date.');
      const sid = E.newId('s'), src = (fd.get('source') || '').trim() || 'Income';
      const recs = E.incomeDates(date, repeat, until).map((d) => ({ id: E.newId('i'), seriesId: sid, source: src, amount: accAmt, currency: acc.currency, accountId: acc.id, date: d, repeat }));
      S.settings.incomes = (S.settings.incomes || []).concat(recs); UI.expAcc = acc.id; await saveSettings();
      UI.fold.income = true; UI.sheet = false; renderSheet(); toast(recs.length > 1 ? `Added ${recs.length} payments.` : 'Income added.'); render();
    },
    async rates(fd) {
      const m = S.settings.mainCurrency, rm = S.settings.rates[m];
      currencies().forEach((c) => { if (c === m) return; const raw = String(fd.get('rate_' + c) || '').trim(), v = num(raw); if (raw !== fmtRate(c) && v > 0) S.settings.rates[c] = rm / v; });
      S.settings.ratesConfirmed = true; await saveSettings(); toast('Rates saved.'); render();
    },
    async addrate(fd) { const c = fd.get('code').trim().toUpperCase(), v = num(fd.get('rate')); if (c.length !== 3 || !(v > 0)) return toast('Enter a 3-letter code and a rate.'); S.settings.rates[c] = S.settings.rates[S.settings.mainCurrency] / v; await saveSettings(); toast(c + ' added.'); render(); },
    async prices(fd) {
      const m = S.settings.mainCurrency;
      Object.keys(S.settings.destPrices).sort().forEach((c, i) => {
        const typed = PRICE_KEYS.map((k) => String(fd.get(`p_${i}_${k}`) || '').trim());
        if (typed.every((t, j) => t === priceShown(c, PRICE_KEYS[j]))) return;   // untouched row keeps its exact numbers
        const p = { cur: m }; PRICE_KEYS.forEach((k, j) => { const v = num(typed[j]); p[k] = v >= 0 ? v : num(priceShown(c, k)); });
        S.settings.destPrices[c] = p;
      });
      await saveSettings(); toast('Prices saved.'); render();
    },
    async addprice(fd) { const c = fd.get('country').trim(), m = S.settings.mainCurrency; S.settings.destPrices[c] = { cur: m, food: num(fd.get('food')), accommodation: num(fd.get('acc')), local: num(fd.get('local')), activities: num(fd.get('act')), other: num(fd.get('other')) }; await saveSettings(); toast(c + ' added (' + m + ' per day).'); render(); }
  };

  // A booking in a city with no stay on those dates gets a stay, so the city and country follow the nights.
  async function ensureStay(tr, city, country, from, to) {
    if (!tr || !country) return null;
    const low = (x) => String(x || '').toLowerCase();
    if (S.stays.some((s) => s.tripId === tr.id && low(s.city) === low(city) && low(s.country) === low(country) && s.start <= to && (!s.end || s.end >= from))) return null;
    const st = { id: uid(), tripId: tr.id, country, city, start: from, end: to };
    await save('stays', st); return st;
  }
  async function payDeposit(b, accountId, dep, paidOn) {
    const acc = S.accounts.find((a) => a.id === accountId) || S.accounts[0];
    const o = { date: paidOn || today(), category: b.category, amount: E.fromMain(S, E.toMain(S, dep, b.currency), acc.currency), accountId: acc.id, note: b.name + ' (deposit)', bookingId: b.id, deposit: true };
    if (b.category === 'accommodation') { o.from = b.checkIn; o.to = b.checkOut; }
    const e = await addExpenseRecord(o);
    UI.expAcc = acc.id; await save('bookings', Object.assign(b, { depositExpenseId: e.id }));
  }
  async function payBooking(b, accountId, charged, paidOn) {
    const acc = S.accounts.find((a) => a.id === accountId) || S.accounts[0];
    const amount = charged > 0 ? charged / (b.split || 1) : E.fromMain(S, E.toMain(S, b.total, b.currency), acc.currency);
    const o = { date: paidOn || today(), category: b.category, amount, accountId: acc.id, note: b.name, bookingId: b.id };
    const useOn = b.checkIn || b.date; if (b.category !== 'accommodation' && useOn && useOn > o.date) o.useDate = useOn;
    if (b.category === 'accommodation') { o.from = b.checkIn; o.to = b.checkOut; }
    const e = await addExpenseRecord(o);
    UI.expAcc = acc.id; await save('bookings', Object.assign(b, { status: 'paid', expenseId: e.id }));
  }

  async function reviewDay(date, accept) {
    const box = $(`.review[data-date="${date}"]`); const tr = trip(); if (!box || !tr) return;
    const accId = $('[name=acc]', box).value; UI.expAcc = accId;
    const acc = S.accounts.find((a) => a.id === accId);
    if (accept) {
      const absorbed = acc && acc.lastReconciled && date <= acc.lastReconciled;
      for (const c of E.PROV_CATS) {
        const v = num($(`[name=${c}]`, box).value);
        if (v > 0) await save('expenses', { id: uid(), date, category: c, amount: E.fromMain(S, v, acc.currency), currency: acc.currency, accountId: accId, main: v, tripId: tr.id, fromEstimate: true, noBalance: !!absorbed, note: 'Estimate' });
      }
    }
    await save('reviews', { id: tr.id + '|' + date, tripId: tr.id, date });
    toast(accept ? 'Estimate accepted. Edit or replace it any time by entering real expenses.' : 'Marked as zero spending.'); render();
  }

  // ---------- backup ----------
  function download(name, text, type) { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([text], { type })); a.download = name; document.body.appendChild(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 500); }

  // ---------- events ----------
  let swipeY = null;
  document.addEventListener('touchstart', (ev) => { swipeY = ev.target.closest && ev.target.closest('[data-swipe]') ? ev.touches[0].clientY : null; }, { passive: true });
  document.addEventListener('touchend', (ev) => { if (swipeY != null && ev.changedTouches[0].clientY - swipeY > 70 && UI.sheet) { UI.sheet = false; UI.editing = null; UI.expDate = undefined; renderSheet(); } swipeY = null; }, { passive: true });
  document.addEventListener('click', async (ev) => {
    if (ev.target.id === 'sheetWrap') { UI.sheet = false; UI.editing = null; UI.expDate = undefined; return renderSheet(); }
    if (UI.tripMenu && !ev.target.closest('#tripMenu, #tripPill')) { UI.tripMenu = false; renderTripMenu(); }
    const el = ev.target.closest('[data-act]'); if (!el) return;
    const a = el.dataset.act, id = el.dataset.id;
    if (a === 'trip-menu') { UI.tripMenu = !UI.tripMenu; return renderTripMenu(); }
    if (a === 'pick-trip') { UI.tripMenu = false; S.settings.activeTripId = id; await saveSettings(); UI.sim = null; return render(); }
    if (a === 'sum-view') { UI.sumView = el.dataset.v; return render(); }
    if (a === 'sum-pick') { UI.sumPick = UI.sumPick === el.dataset.k ? null : el.dataset.k; return render(); }
    if (a === 'tab') { UI.tripMenu = false; return go(el.dataset.tab); }
    if (a === 'edit-trip') { UI.editTrip = !UI.editTrip; UI.showTrip = false; return render(); }
    if (a === 'del-trip') {
      const t = trip(); if (!t) return;
      const ex = S.expenses.filter((x) => x.tripId === t.id), bk = S.bookings.filter((x) => x.tripId === t.id), sy = S.stays.filter((x) => x.tripId === t.id);
      if (!await ask(`Delete "${t.name}" with ${plural(ex.length, 'expense', 'expenses')}, ${plural(bk.length, 'booking', 'bookings')} and ${plural(sy.length, 'stay', 'stays')}? The money from those expenses goes back to your accounts. Export a backup first if unsure.`)) return;
      const gone = new Set(ex.map((x) => x.id)); bk.forEach((b) => b.expenseId && gone.add(b.expenseId));
      for (const x of S.expenses.filter((x) => gone.has(x.id))) await remove('expenses', x.id);
      for (const b of bk) await remove('bookings', b.id);
      for (const x of sy) await remove('stays', x.id);
      await remove('trips', t.id);
      S.settings.activeTripId = S.trips.length ? S.trips[S.trips.length - 1].id : null; await saveSettings(); UI.sim = null; UI.editTrip = false;
      toast('Trip deleted.'); return render();
    }
    if (a === 'sub-check') { UI.subSel = UI.subSel === id ? null : id; return render(); }
    if (a === 'sub-pause') { const x = (S.settings.subs || []).find((q) => q.id === id); if (x) { x.paused = !x.paused; if (!x.paused) x.last = E.addDays(today(), -1); await saveSettings(); if (!x.paused) await materializeSubs(); } return render(); }
    if (a === 'sub-del') { const x = (S.settings.subs || []).find((q) => q.id === id); if (!x || !await ask(`Remove ${x.name}? Charges already made stay in Expenses.`)) return; S.settings.subs = S.settings.subs.filter((q) => q.id !== id); UI.subSel = null; await saveSettings(); return render(); }
    if (a === 'no-bed') { S.settings.noBed = S.settings.noBed === today() ? '' : today(); await saveSettings(); return render(); }
    if (a === 'dismiss-check') { S.settings.checkSnooze = today(); await saveSettings(); return render(); }
    if (a === 'check-now') { UI.fold['acc-check'] = true; return go('acc'); }
    if (a === 'acc-open') { UI.accOpen = UI.accOpen === id ? null : id; return render(); }
    if (a === 'top-up') { UI.moveTo = id; UI.fold['acc-move'] = true; UI.accOpen = null; return render(); }
    if (a === 'check-one') {
      const acc = S.accounts.find((x) => x.id === id), inp = acc && $(`[name=r_${id}]`), v = inp ? num(inp.value) : NaN; if (isNaN(v)) return toast('Type the real balance.');
      const diff = v - E.accountBalance(S, id);
      if (diff <= -1) { UI.recon = { gaps: [{ accId: id, miss: -diff, since: acc.lastReconciled || S.settings.lastFullReconcile || (trip() || {}).start || null, adj: diff }] }; return render(); }
      if (Math.abs(diff) >= 0.005) await save('adjustments', { id: uid(), date: today(), accountId: id, amount: diff });
      await save('accounts', Object.assign({}, acc, { lastReconciled: today() })); await markFull();
      toast(Math.abs(diff) >= 0.005 ? 'Saved. Correction recorded.' : 'Saved. It matched.'); return render();
    }
    if (a === 'recon-cancel') { UI.recon = null; return render(); }
    if (a === 'recon-fix') { for (const g of UI.recon.gaps) await save('adjustments', { id: uid(), date: today(), accountId: g.accId, amount: g.adj }); toast('Balance fixed.'); return reconFinish(); }
    if (a === 'recon-spend') {
      for (const g of UI.recon.gaps) { const n = reconDays(g), dates = Array.from({ length: n }, (_, i) => E.addDays(today(), -(n - 1 - i))); await spreadSpending(g.accId, g.miss, dates, 'Not logged'); }
      toast('Counted as small spending over those days.'); return reconFinish();
    }
    if (a === 'accept-yday') {
      const tr = trip(), y = E.addDays(today(), -1), r = tr && E.buildDays(S, today()).find((x) => x.date === y && x.tripId === tr.id && x.prov); if (!r) return;
      const acc = S.accounts.find((x) => x.id === defAcc()), absorbed = acc.lastReconciled && y <= acc.lastReconciled;
      for (const c of E.PROV_CATS) { const v = r.prov[c]; if (v > 0) await save('expenses', { id: uid(), date: y, category: c, amount: E.fromMain(S, v, acc.currency), currency: acc.currency, accountId: acc.id, main: v, tripId: tr.id, fromEstimate: true, noBalance: !!absorbed, note: 'Estimate' }); }
      await save('reviews', { id: tr.id + '|' + y, tripId: tr.id, date: y }); toast('Yesterday accepted. Replace it any time with real expenses.'); return render();
    }
    if (a === 'day-total') { UI.editing = null; UI.mode = 'day'; UI.day = { date: E.addDays(today(), -1), items: [], acc: null, text: 'day ' }; UI.dayFocus = true; UI.sheet = true; return renderSheet(); }
    if (a === 'edit-target') { UI.editTarget = !UI.editTarget; return render(); }
    if (a === 'clear-target') { const tr = trip(); if (tr) { const t = Object.assign({}, tr); delete t.target; await save('trips', t); } UI.editTarget = false; return render(); }
    if (a === 'day-pick') { UI.day.date = el.dataset.date; UI.dayFocus = true; return renderSheet(); }
    if (a === 'day-del') { UI.day.items.splice(+el.dataset.i, 1); UI.dayFocus = true; return renderSheet(); }
    if (a === 'day-add') {
      const inp = $('#dayin'), q = quickParse(inp && inp.value); if (!q) return toast('Start with the amount, for example 30 cny food.');
      const acc = q.acc || S.accounts.find((x) => x.id === dayAcc()) || S.accounts[0];
      UI.day.items.push({ amount: q.amount, cur: q.cur || defCur(acc.id), cat: q.day ? 'other' : q.cat || 'other', note: q.note, day: !!q.day, accId: q.acc ? q.acc.id : null });
      UI.day.text = ''; UI.dayFocus = true; return renderSheet();
    }
    if (a === 'day-save') {
      const D = UI.day, inp = $('#dayin'); if (inp && inp.value.trim()) { const q = quickParse(inp.value); if (q) { const ac = q.acc || S.accounts.find((x) => x.id === dayAcc()) || S.accounts[0]; D.items.push({ amount: q.amount, cur: q.cur || defCur(ac.id), cat: q.day ? 'other' : q.cat || 'other', note: q.note, day: !!q.day, accId: q.acc ? q.acc.id : null }); } }
      if (!D || !D.items.length) return toast('Add at least one entry.');
      const base = S.accounts.find((x) => x.id === dayAcc()) || S.accounts[0], n = D.items.length, date = D.date;
      for (const it of D.items) {
        const ac = it.accId ? S.accounts.find((x) => x.id === it.accId) : base;
        if (it.day) { await spreadSpending(ac.id, it.cur === ac.currency ? it.amount : E.fromMain(S, E.toMain(S, it.amount, it.cur), ac.currency), [date], 'Day total'); continue; }
        UI.expCat = it.cat; UI.editing = null;
        const vals = { amount: String(it.amount), cur: it.cur, acc: ac.id, date, note: it.note || '', nights: '1' };
        await handlers.expense({ get: (k) => (k in vals ? vals[k] : null) });
      }
      const t = today(), tr = trip(), nxt = tr ? Array.from({ length: 7 }, (_, i) => E.addDays(t, i - 6)).find((d) => d >= tr.start && d !== date && !dayHas(d)) : null;
      toast(`Saved ${plural(n, 'entry', 'entries')} for ${fshort(date)}.`);
      if (nxt) { UI.day = { date: nxt, items: [], acc: D.acc, text: '' }; UI.mode = 'day'; UI.sheet = true; UI.dayFocus = true; renderSheet(); } else { UI.day = null; UI.sheet = false; renderSheet(); }
      return render();
    }
    if (a === 'stop-income') { S.settings.incomes = S.settings.incomes.filter((i) => !(i.seriesId === id && i.date > today())); await saveSettings(); toast('Future payments removed.'); return render(); }
    if (a === 'del-income') {
      if (!await ask('Delete this income? Payments already received are taken out of the account too.')) return;
      S.settings.incomes = S.settings.incomes.filter((i) => i.seriesId !== id); await saveSettings(); return render();
    }
    if (a === 'export-csv') {
      const q = (v) => '"' + String(v == null ? '' : v).replace(/"/g, '""') + '"';
      const head = ['date', 'item', 'note', 'amount', 'currency', 'in ' + S.settings.mainCurrency, 'account', 'trip', 'paid amount', 'paid currency'];
      const rows = S.expenses.slice().sort((x, y) => (x.date < y.date ? -1 : 1)).map((e) => [e.date, E.CAT_LABEL[e.category] || e.category, e.note, e.amount.toFixed(2), e.currency, E.mainOf(S, e).toFixed(2), accName(e.accountId), (S.trips.find((t) => t.id === e.tripId) || {}).name, e.paidAmount != null ? e.paidAmount : '', e.paidCur || ''].map(q).join(','));
      return download(`travel-runway-expenses-${today()}.csv`, '\ufeff' + [head.map(q).join(',')].concat(rows).join('\n'), 'text/csv');
    }
    if (a === 'sheet-mode') { UI.mode = el.dataset.mode; return renderSheet(); }
    if (a === 'add-exp') { UI.editing = null; UI.sheet = true; return renderSheet(); }
    if (a === 'open-exp') { UI.editing = id; UI.sheet = true; return renderSheet(); }
    if (a === 'close-sheet') { UI.sheet = false; UI.editing = null; UI.expDate = undefined; return renderSheet(); }
    if (a === 'toggle-cats') { const l = $('#catList'); l.hidden = !l.hidden; return; }
    if (a === 'set-cat') {
      UI.expCat = el.dataset.cat; const ic = $('#itemIc'); ic.innerHTML = eicon(UI.expCat); ic.style.setProperty('--c', `var(--c-${UI.expCat})`);
      $('#itemLabel').textContent = E.CAT_LABEL[UI.expCat]; $('#catList').hidden = true; return syncForms();
    }
    if (a === 'new-trip') { UI.showTrip = !UI.showTrip; UI.editTrip = false; return render(); }
    if (a === 'stats-by') { UI.statsBy = el.dataset.by; return render(); }
    if (a === 'del-stay') { if (await ask('Remove this stay? Expenses are kept.')) { await remove('stays', id); render(); } return; }
    if (a === 'del-account') { if (S.expenses.some((e) => e.accountId === id) || S.transfers.some((t) => t.fromId === id || t.toId === id)) return toast('This account has transactions, so it cannot be removed.'); if (await ask('Remove this account?')) { await remove('accounts', id); render(); } return; }
    if (a === 'del-move') { await remove(el.dataset.store, id); return render(); }
    if (a === 'del-exp') {
      const e = S.expenses.find((x) => x.id === id); if (!await ask('Delete this expense? The money goes back to the account.')) return;
      if (e && e.deposit) { const b = S.bookings.find((x) => x.id === e.bookingId); if (b) { b.total = b.fullPrice || b.total; delete b.deposit; delete b.fullPrice; delete b.depositExpenseId; await save('bookings', b); } }
      else if (e && e.bookingId) { const b = S.bookings.find((x) => x.id === e.bookingId); if (b) { b.status = 'booked'; delete b.expenseId; await save('bookings', b); } }
      await remove('expenses', id); UI.sheet = false; UI.editing = null; renderSheet(); return render();
    }
    if (a === 'accept-day') return reviewDay(el.dataset.date, true);
    if (a === 'zero-day') return reviewDay(el.dataset.date, false);
    if (a === 'add-for-day') { UI.expDate = el.dataset.date; UI.editing = null; UI.sheet = true; return renderSheet(); }
    if (a === 'pay-booking') { UI.paying = UI.paying === id ? null : id; return render(); }
    if (a === 'del-booking') {
      const b = S.bookings.find((x) => x.id === id); if (!await ask('Delete this booking?' + (b && (b.expenseId || b.depositExpenseId) ? ' Its payments are deleted too and the money returns to the account.' : ''))) return;
      if (b && b.expenseId) await remove('expenses', b.expenseId);
      if (b && b.depositExpenseId) await remove('expenses', b.depositExpenseId); await remove('bookings', id); return render();
    }
    if (a === 'sim-reset') { UI.sim = null; UI.lev = {}; return render(); }
    if (a === 'lever') { UI.lev = UI.lev || {}; UI.lev[el.dataset.k] = !UI.lev[el.dataset.k]; return render(); }
    if (a === 'sim-preset') {
      const p = el.dataset.p, s = UI.sim, b = UI.simBase;
      if (p === 'food') s.food = b.food * 0.75; if (p === 'beds') s.accommodation = b.accommodation * 0.8; if (p === 'nodisc') s.disc = 0; if (p === 'doubledisc') s.disc = Math.max(b.disc * 2, 50);
      return render();
    }
    if (a === 'export') return download(`travel-runway-backup-${today()}.json`, JSON.stringify({ app: 'travel-runway', v: 1, exported: new Date().toISOString(), state: S }), 'application/json');
    if (a === 'fetch-rates') {
      el.disabled = true; const label = el.textContent; el.textContent = 'Updating…';
      const get = async (url, ms) => { const c = new AbortController(), t = setTimeout(() => c.abort(), ms); try { const r = await fetch(url, { signal: c.signal, cache: 'no-store' }); if (!r.ok) throw 0; return await r.json(); } finally { clearTimeout(t); } };
      let rates = null;
      try { const j = await get('https://cdn.jsdelivr.net/npm/@fawazahmed0/currency-api@latest/v1/currencies/usd.json', 9000); if (j && j.usd) { rates = {}; Object.keys(j.usd).forEach((k) => (rates[k.toUpperCase()] = j.usd[k])); } } catch (x) { rates = null; }
      if (!rates) { try { const j = await get('https://open.er-api.com/v6/latest/USD', 9000); if (j && j.rates) rates = j.rates; } catch (x) { rates = null; } }
      el.disabled = false; el.textContent = label;
      if (!rates) return toast('Could not reach a rate service from here. Your saved rates are unchanged. Try again with a better connection.');
      let n = 0; Object.keys(S.settings.rates).forEach((c) => { if (c !== 'USD' && rates[c] > 0) { S.settings.rates[c] = rates[c]; n++; } });
      S.settings.ratesConfirmed = true; S.settings.ratesUpdated = today(); await saveSettings(); toast(`Updated ${n} rates. Past expenses keep their old rate.`); return render();
    }
    if (a === 'persist') { const ok = navigator.storage && navigator.storage.persist ? await navigator.storage.persist() : false; return toast(ok ? 'Done. The browser will try to keep your data.' : 'Not granted. Install the app to your Home Screen and export backups regularly.'); }
    if (a === 'reset') { if (await ask('Erase all trips, accounts and expenses on this device? Export a backup first if unsure.') && await ask('Really erase everything?')) { S = E.emptyState(); await DB.replaceAll(S); UI.sim = null; render(); toast('Everything erased.'); } }
  });

  document.addEventListener('toggle', (ev) => { const k = ev.target.dataset && ev.target.dataset.fold; if (k) UI.fold[k] = ev.target.open; }, true);

  document.addEventListener('submit', async (ev) => {
    const form = ev.target.closest('form[data-form]'); if (!form) return; ev.preventDefault();
    const h = handlers[form.dataset.form]; if (!h) return;
    try { await h(new FormData(form), form); } catch (e) { console.error(e); toast('Something went wrong: ' + e.message); }
  });

  document.addEventListener('change', async (ev) => {
    const t = ev.target, ch = t.dataset.change;
    if (t.name === 'dayDate' && UI.day && t.value) { UI.day.date = t.value > today() ? today() : t.value; UI.dayFocus = true; return renderSheet(); }
    if (t.name === 'dayacc' && UI.day) { UI.day.acc = t.value; return renderSheet(); }
    if (ch === 'sum-filter') { UI.sumF = t.value; UI.sumPick = null; return render(); }
    if (ch === 'set-trip') { S.settings.activeTripId = t.value; await saveSettings(); UI.sim = null; return render(); }
    if (ch === 'import') {
      const file = t.files[0]; if (!file) return;
      try { const j = JSON.parse(await file.text()); if (j.app !== 'travel-runway' || !j.state) throw new Error('Not a Travel Runway backup.'); if (!await ask('Replace everything on this device with this backup?')) return;
        S = Object.assign(E.emptyState(), j.state); S.settings = Object.assign(E.defaultSettings(), j.state.settings, { dataV: j.state.settings.dataV || 1 }); E.migrate(S); await DB.replaceAll(S); UI.sim = null; render(); toast('Backup restored.'); } catch (e) { toast('Could not import: ' + e.message); }
      return;
    }
    const f = t.form; if (!f) return;
    if (f.id === 'bookForm' && ['cat', 'status', 'citySel', 'split'].includes(t.name)) syncForms();
    if (f.id === 'incForm') syncForms();
    if (f.id === 'expForm') { if (['acc', 'cur', 'split', 'lasts', 'date'].includes(t.name)) syncForms(); }
    if (f.dataset.form === 'transfer' && ['from', 'to'].includes(t.name)) transferHint(f);
    if (t.dataset.simCheck) { UI.sim[t.dataset.simCheck] = t.checked; $('#simOut').innerHTML = simResult(UI.f); }
  });

  function transferHint(f) {
    const out = num(f.out.value), inEl = f.in; if (inEl.dataset.touched || !(out > 0)) return;
    const from = f.from.value, to = f.to.value;
    inEl.value = E.fromMain(S, E.toMain(S, out, accCur(from)), accCur(to)).toFixed(2);
  }
  document.addEventListener('keydown', (ev) => { if (ev.key === 'Enter' && ev.target.id === 'dayin') { ev.preventDefault(); const b = $('[data-act=day-add]'); if (b) b.click(); } });
  document.addEventListener('input', (ev) => {
    const t = ev.target, f = t.form;
    if (t.dataset.sim) { UI.sim[t.dataset.sim] = num(t.value) || 0; $('#simOut').innerHTML = simResult(UI.f); return; }
    if (f && f.id === 'bookForm' && t.name === 'deposit') syncForms();
    if (f && f.id === 'incForm') incPreview(f);
    if (t.id === 'dayin') dayPreview();
    if (f && f.id === 'expForm' && UI.expCat === 'food' && t.name === 'amount') syncForms();
    if (f && f.id === 'expForm' && UI.expCat === 'accommodation' && ['amount', 'in', 'out', 'people'].includes(t.name)) syncForms();
    if (f && f.dataset.form === 'transfer') { if (t.name === 'in') t.dataset.touched = '1'; if (t.name === 'out') transferHint(f); }
    if (t.name && t.name.startsWith('r_') && t.closest('[data-fold="acc-check"]')) {
      const id = t.name.slice(2), v = num(t.value), el = $(`[data-diff="${id}"]`);
      el.textContent = isNaN(v) ? '' : (() => { const d = v - E.accountBalance(S, id); return Math.abs(d) < 0.005 ? 'Matches.' : `Difference ${d > 0 ? '+' : ''}${money(d, accCur(id))} will be recorded.`; })();
    }
  });

  // ---------- start ----------
  const APP_VERSION = 'v0.19';
  async function init() {
    const vEl = document.getElementById('ver'); if (vEl) vEl.textContent = APP_VERSION;
    let warned = 0;
    DB.onError = () => { if (Date.now() - warned > 15000) { warned = Date.now(); toast('Could not save to this device. What you see is not stored yet. Close other tabs, reopen the app, and export a backup.'); } };
    await DB.open();
    S = await DB.loadAll(E.emptyState());
    if (E.migrate(S)) await saveSettings();
    await materializeSubs();
    if (!S.settings.activeTripId && S.trips.length) S.settings.activeTripId = S.trips[S.trips.length - 1].id;
    UI.expAcc = S.accounts[0] && S.accounts[0].id;
    render();
    if ('serviceWorker' in navigator && location.protocol.startsWith('http')) navigator.serviceWorker.register('sw.js').catch(() => {});
    document.addEventListener('visibilitychange', () => { if (!document.hidden && !['exp', 'settings'].includes(UI.tab) && !document.activeElement.closest('form')) render(); });
  }
  window.TR = { get S() { return S; }, render, UI };
  init();
})();
