/* Travel Runway - forecast engine (pure functions, no DOM, no storage).
   Works in the browser (window.Engine) and in Node (require) so it can be tested.

   Conventions
   - Dates are ISO strings 'YYYY-MM-DD'. "today" is always passed in.
   - Every expense stores `main` = its value in the main currency at entry time
     (history stays stable when exchange rates change later).
   - Rates: settings.rates[CUR] = units of CUR per 1 USD. Edit them in Settings.
*/
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.Engine = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const MS = 86400000;
  const dn = (s) => Math.floor(Date.parse(s + 'T00:00:00Z') / MS);
  const ds = (n) => new Date(n * MS).toISOString().slice(0, 10);
  const addDays = (s, k) => ds(dn(s) + k);

  // Categories
  // Paid now for a later day (a tour next week) or a one-off: not part of the daily run-rate and not today's spending.
  const isLump = (e) => !!(e.oneOff || (e.useDate && e.useDate > e.date));
  const DAY_CATS = ['food', 'local', 'activities', 'other']; // feed the daily run-rate
  const PROV_CATS = ['food', 'local', 'other'];              // estimated for unrecorded days
  const DAILY_TYPES = new Set(['food', 'local', 'activities', 'other', 'occasional']); // entering one of these = "I logged this day"
  const ALL_CATS = ['food', 'accommodation', 'local', 'activities', 'intl', 'occasional', 'other'];
  const CAT_LABEL = {
    food: 'Food', accommodation: 'Accommodation', local: 'Local transport', activities: 'Activities and tours',
    intl: 'International transport', occasional: 'Occasional purchases', other: 'Other (SIM, insurance...)'
  };
  const HORIZON = 730;

  // ---- Starter data (editable in Settings; NOT live prices) ----
  // Rates are stored as units of that currency per 1 USD (the screens show them as "1 CNY = x AUD").
  // Values below come from 1 AUD = 0.662 USD, 4.41 CNY, 690 CLP, 106.5 JPY, 880 KRW. Check them against your bank or Alipay.
  const RATE_SEEDS = { USD: 1, AUD: 1.511, CNY: 6.662, CLP: 1042.3, JPY: 160.88, KRW: 1329.3 };
  const KEEP_CUR = ['AUD', 'USD', 'CNY', 'CLP', 'JPY', 'KRW'];
  const P = (food, accommodation, local, activities, other) => ({ cur: 'USD', food, accommodation, local, activities, other });
  // USD per day (accommodation per night). Starter estimates from public traveller averages, not live prices.
  const DEST_SEEDS = {
    Japan: P(25, 32, 10, 8, 4), 'South Korea': P(24, 30, 12, 8, 4), China: P(18, 15, 15, 8, 3),
    Australia: P(30, 28, 8, 18, 6), Chile: P(16, 20, 12, 10, 4)
  };
  // Starter prices of the first version, used only to recognise untouched values when migrating.
  const OLD_PRICES = { Japan: [28, 35, 10, 10, 4], 'South Korea': [22, 30, 7, 9, 4], China: [14, 22, 5, 8, 3], Australia: [38, 45, 10, 15, 6], Chile: [22, 25, 6, 12, 4] };
  const OLD_COUNTRIES = 'Thailand,Vietnam,Cambodia,Laos,Indonesia,Malaysia,Philippines,Singapore,Taiwan,India,Nepal,Sri Lanka,New Zealand,Germany,France,Spain,Italy,Portugal,United Kingdom,Netherlands,Greece,Croatia,Turkey,Morocco,Egypt,United States,Mexico,Peru,Argentina,Colombia,Bolivia,Brazil'.split(',');
  const COUNTRY_CUR = { Thailand: 'THB', Vietnam: 'VND', Cambodia: 'USD', Indonesia: 'IDR', Malaysia: 'MYR', Philippines: 'PHP',
    Singapore: 'SGD', Japan: 'JPY', 'South Korea': 'KRW', China: 'CNY', Taiwan: 'TWD', India: 'INR', Australia: 'AUD',
    'New Zealand': 'NZD', Germany: 'EUR', France: 'EUR', Spain: 'EUR', Italy: 'EUR', Portugal: 'EUR', 'United Kingdom': 'GBP',
    Netherlands: 'EUR', Greece: 'EUR', Croatia: 'EUR', Turkey: 'TRY', Morocco: 'MAD', Egypt: 'EGP', 'United States': 'USD',
    Mexico: 'MXN', Peru: 'PEN', Chile: 'CLP', Argentina: 'ARS', Colombia: 'COP', Bolivia: 'BOB', Brazil: 'BRL' };
  const STYLE_FACTOR = { shoestring: 0.8, balanced: 1, comfortable: 1.4 };

  function defaultSettings() {
    return {
      mainCurrency: 'AUD', rates: Object.assign({}, RATE_SEEDS), ratesConfirmed: false,
      reserve: 0, defaultAccountId: '', reserves: [], incomes: [], subs: [], window: 14, trustDays: 5, includePlanned: true, discretionaryWeekly: null,
      lastFullReconcile: null, activeTripId: null, destPrices: JSON.parse(JSON.stringify(DEST_SEEDS)), onboarded: false, dataV: 3
    };
  }
  function emptyState() {
    return { settings: defaultSettings(), trips: [], stays: [], accounts: [], expenses: [], transfers: [], adjustments: [], bookings: [], reviews: [] };
  }

  // Upgrade settings saved by an older version. Returns true when something changed (then save the settings).
  function migrate(S) {
    const st = S.settings; let changed = false;
    if ((st.dataV || 1) < 2) { migrateV2(S); changed = true; }
    if ((st.dataV || 1) < 3) {
      if (!(st.reserves && st.reserves.length)) st.reserves = st.reserve > 0 ? [{ id: newId('r'), name: 'Reserve', amount: st.reserve }] : [];
      if (!Array.isArray(st.incomes)) st.incomes = [];
      st.dataV = 3; changed = true;
    }
    return changed;
  }
  const newId = (p) => p + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
  const reserveTotal = (st) => (st.reserves || []).reduce((t, r) => t + (r.amount > 0 ? r.amount : 0), 0);
  function migrateV2(S) {
    const st = S.settings;
    const keep = new Set(KEEP_CUR); keep.add(st.mainCurrency);
    S.accounts.forEach((a) => keep.add(a.currency)); S.bookings.forEach((b) => keep.add(b.currency)); S.expenses.forEach((e) => keep.add(e.currency));
    Object.keys(st.rates).forEach((c) => { if (!keep.has(c)) delete st.rates[c]; });
    if (!st.ratesConfirmed) KEEP_CUR.forEach((c) => (st.rates[c] = RATE_SEEDS[c]));
    const used = new Set(S.stays.map((x) => x.country));
    OLD_COUNTRIES.forEach((c) => { if (!used.has(c)) delete st.destPrices[c]; });
    Object.keys(OLD_PRICES).forEach((c) => {
      const p = st.destPrices[c], o = OLD_PRICES[c];
      if (p && [p.food, p.accommodation, p.local, p.activities, p.other].every((v, i) => v === o[i])) st.destPrices[c] = Object.assign({}, DEST_SEEDS[c]);
    });
    st.dataV = 2;
  }

  // ---- Money ----
  function toMain(S, amt, cur) {
    const m = S.settings.mainCurrency;
    if (!cur || cur === m) return amt;
    const a = S.settings.rates[cur], b = S.settings.rates[m];
    if (!(a > 0) || !(b > 0)) return amt; // unknown rate: 1:1, flagged by missingRates()
    return (amt / a) * b;
  }
  // Inverse of toMain: main-currency amount -> amount in another currency.
  function fromMain(S, amt, cur) {
    const m = S.settings.mainCurrency;
    if (!cur || cur === m) return amt;
    const a = S.settings.rates[cur], b = S.settings.rates[m];
    if (!(a > 0) || !(b > 0)) return amt;
    return (amt / b) * a;
  }
  function missingRates(S) {
    const need = new Set([S.settings.mainCurrency]);
    S.accounts.forEach((a) => need.add(a.currency));
    S.bookings.forEach((b) => need.add(b.currency));
    return [...need].filter((c) => c && !(S.settings.rates[c] > 0));
  }
  const realToday = () => ds(Math.floor(Date.now() / MS));
  function accountBalance(S, id, asOf) {
    const a = S.accounts.find((x) => x.id === id);
    if (!a) return 0;
    const upTo = asOf || realToday();
    let b = a.opening || 0;
    for (const i of S.settings.incomes || []) if (i.accountId === id && i.date <= upTo) b += i.amount;
    for (const j of S.adjustments) if (j.accountId === id) b += j.amount;
    for (const t of S.transfers) { if (t.toId === id) b += t.amountIn; if (t.fromId === id) b -= t.amountOut; }
    for (const e of S.expenses) if (e.accountId === id && !e.noBalance) b -= e.amount;
    return b;
  }
  function accountsTotal(S, asOf) {
    return S.accounts.filter((a) => !a.excluded).reduce((s, a) => s + toMain(S, accountBalance(S, a.id, asOf), a.currency), 0);
  }
  const mainOf = (S, e) => (e.main != null ? e.main : toMain(S, e.amount, e.currency));

  // ---- Trips and stays ----
  function activeTrip(S, today) {
    let t = S.trips.find((x) => x.id === S.settings.activeTripId);
    if (!t) t = S.trips.find((x) => x.start <= today && (!x.end || today <= x.end)) || S.trips[S.trips.length - 1] || null;
    return t || null;
  }
  // The stay that contains a date; else the latest stay that started before it; else the first stay.
  function stayFor(S, date, tripId) {
    const list = S.stays.filter((s) => !tripId || s.tripId === tripId).sort((a, b) => (a.start < b.start ? -1 : 1));
    let inside = null, before = null;
    for (const s of list) {
      if (s.start <= date && (!s.end || date <= s.end)) inside = s;
      if (s.start <= date) before = s;
    }
    return inside || before || list[0] || null;
  }

  // ---- Day table ----
  function nightsOf(from, to) { return Math.max(1, dn(to) - dn(from)); }

  function accommodationNights(S, includePlanned) {
    const night = {};
    const add = (from, to, main) => {
      const n = nightsOf(from, to);
      for (let i = 0; i < n; i++) { const d = addDays(from, i); night[d] = (night[d] || 0) + main / n; }
    };
    for (const e of S.expenses) if (e.category === 'accommodation') {
      const from = e.from || e.date;
      add(from, e.to || addDays(from, 1), mainOf(S, e));
    }
    // Unpaid bookings are known costs for those nights; paid ones already exist as expenses (no double count).
    for (const b of S.bookings) {
      if (b.category !== 'accommodation' || b.status === 'paid' || !b.checkIn || !b.checkOut) continue;
      if (b.status === 'planned' && !includePlanned) continue;
      add(b.checkIn, b.checkOut, toMain(S, b.total, b.currency));
    }
    return night;
  }

  // Every accommodation cost, one record per stay: paid bookings use what was really paid, pay-later bookings their price,
  // loose accommodation expenses count too. A paid booking and its expense are never counted twice.
  function accommodationRecords(S, includePlanned) {
    const out = [];
    const place = (from, tripId, city, country) => {
      let c = city, k = country;
      if (!c && !k) { const sy = stayFor(S, from, tripId); if (sy) { c = sy.city; k = sy.country; } }
      return { city: c || null, country: k || null };
    };
    const tripOf = (from, id) => id || (activeTrip(S, from) || {}).id || null;
    const byExp = {}; S.expenses.forEach((e) => (byExp[e.id] = e));
    for (const b of S.bookings) {
      if (b.category !== 'accommodation' || !b.checkIn || !b.checkOut) continue;
      if (b.status === 'planned' && !includePlanned) continue;
      const e = b.status === 'paid' && b.expenseId ? byExp[b.expenseId] : null;
      const tripId = tripOf(b.checkIn, b.tripId);
      out.push(Object.assign({ id: b.id, name: b.name, from: b.checkIn, to: b.checkOut, nights: nightsOf(b.checkIn, b.checkOut), main: (e ? mainOf(S, e) : toMain(S, b.total, b.currency)) + (b.depositExpenseId && byExp[b.depositExpenseId] ? mainOf(S, byExp[b.depositExpenseId]) : 0), status: b.status, tripId }, place(b.checkIn, tripId, b.city, b.country)));
    }
    for (const e of S.expenses) {
      if (e.category !== 'accommodation' || e.bookingId) continue;
      const from = e.from || e.date, to = e.to || addDays(from, 1), tripId = tripOf(from, e.tripId);
      out.push(Object.assign({ id: e.id, name: e.note || 'Accommodation', from, to, nights: nightsOf(from, to), main: mainOf(S, e), status: 'paid', tripId }, place(from, tripId)));
    }
    return out;
  }
  function accommodationAverage(S, includePlanned) {
    const r = accommodationRecords(S, includePlanned);
    const nights = r.reduce((s, x) => s + x.nights, 0), total = r.reduce((s, x) => s + x.main, 0);
    return { nights, total, perNight: nights ? total / nights : 0, count: r.length };
  }

  function buildDays(S, today) {
    const inc = S.settings.includePlanned !== false;
    const night = accommodationNights(S, inc);
    const reviewed = new Set(S.reviews.map((r) => r.tripId + '|' + r.date));
    const byDate = {};
    for (const e of S.expenses) (byDate[e.date] = byDate[e.date] || []).push(e);
    const rows = [];
    const trips = S.trips.slice().sort((a, b) => (a.start < b.start ? -1 : 1));
    const yesterday = addDays(today, -1);
    for (const trip of trips) {
      const last = trip.end && trip.end < yesterday ? trip.end : yesterday;
      for (let d = trip.start; d <= last; d = addDays(d, 1)) {
        const st = stayFor(S, d, trip.id);
        const ex = (byDate[d] || []).filter((e) => !e.tripId || e.tripId === trip.id);
        const logged = ex.some((e) => DAILY_TYPES.has(e.category)) || reviewed.has(trip.id + '|' + d);
        const cats = { accommodation: night[d] || 0 };
        for (const c of DAY_CATS) cats[c] = ex.filter((e) => e.category === c && !isLump(e)).reduce((s, e) => s + mainOf(S, e), 0);
        const row = { date: d, tripId: trip.id, country: st ? st.country : null, city: st ? st.city : null, stayId: st ? st.id : null, logged, cats, prov: null };
        if (!logged) {
          const r = computeRates(S, rows, row.country, d, row.stayId, trip);
          row.prov = {}; PROV_CATS.forEach((c) => (row.prov[c] = r.rates[c])); row.provSrc = r.src;
        }
        rows.push(row);
      }
    }
    return rows;
  }

  // ---- Rates: blend destination baseline with the user's own recent data ----
  function avgRows(rows) {
    const out = { accommodation: 0 }; DAY_CATS.forEach((c) => (out[c] = 0));
    if (!rows.length) return out;
    DAY_CATS.forEach((c) => (out[c] = rows.reduce((s, r) => s + r.cats[c], 0) / rows.length));
    const acc = rows.filter((r) => r.cats.accommodation > 0);
    out.accommodation = acc.length ? acc.reduce((s, r) => s + r.cats.accommodation, 0) / acc.length : 0;
    return out;
  }
  function baseline(S, rows, country, stayId, trip) {
    if (country != null) {
      const hist = rows.filter((r) => r.logged && r.country === country && r.stayId !== stayId);
      if (hist.length >= 3) {
        const r = avgRows(hist);
        const seed = S.settings.destPrices && S.settings.destPrices[country];
        if (!r.accommodation && seed) r.accommodation = toMain(S, seed.accommodation, seed.cur || 'USD');
        return { rates: r, src: 'history', n: hist.length };
      }
      const seed = S.settings.destPrices && S.settings.destPrices[country];
      if (seed) {
        const f = (trip && STYLE_FACTOR[trip.style]) || 1;
        const r = {};
        DAY_CATS.concat('accommodation').forEach((c) => (r[c] = toMain(S, seed[c] || 0, seed.cur || 'USD') * f));
        return { rates: r, src: 'seed', n: 0 };
      }
    }
    const all = rows.filter((r) => r.logged);
    if (all.length >= 3) return { rates: avgRows(all), src: 'overall', n: all.length };
    const z = { accommodation: 0 }; DAY_CATS.forEach((c) => (z[c] = 0));
    return { rates: z, src: 'none', n: 0 };
  }
  function computeRates(S, rows, country, asOf, stayId, trip) {
    const N = S.settings.window || 14, trust = S.settings.trustDays || 5, a = dn(asOf);
    const inWin = (r) => r.country === country && dn(r.date) >= a - N && dn(r.date) < a;
    const win = rows.filter((r) => r.logged && inWin(r));
    const accRows = rows.filter((r) => inWin(r) && r.cats.accommodation > 0);
    const act = avgRows(win);
    const accAct = accRows.length ? accRows.reduce((s, r) => s + r.cats.accommodation, 0) / accRows.length : 0;
    const base = baseline(S, rows, country, stayId, trip);
    const n = win.length, w = Math.min(1, n / trust), wa = Math.min(1, accRows.length / trust);
    const rates = {};
    DAY_CATS.forEach((c) => (rates[c] = w * act[c] + (1 - w) * base.rates[c]));
    rates.accommodation = wa * accAct + (1 - wa) * base.rates.accommodation;
    return { rates, n, w, accN: accRows.length, base, src: n >= trust ? 'actual' : n > 0 ? 'blend' : base.src, country };
  }

  function autoDiscretionary(S, today, trip) {
    const from = addDays(today, -29);
    const start = trip && trip.start > from ? trip.start : from;
    const span = Math.max(7, dn(today) - dn(start) + 1);
    const sum = S.expenses.filter((e) => e.category === 'occasional' && !e.essential && e.date >= from && e.date <= today && (!trip || !e.tripId || e.tripId === trip.id))
      .reduce((s, e) => s + mainOf(S, e), 0);
    return (sum / span) * 7;
  }

  // ---- Forecast ----
  // ov (overrides, used by the simulator): food/local/activities/other (per day), accommodation (per night),
  // discretionaryWeekly, oneOffEssential (money spent once, now), includePlanned.
  // Groceries "for N days": the money leaves the account once (real expense), but spending is counted as N equal daily pieces.
  function withPieces(S) {
    if (!S.expenses.some((e) => e.lasts > 1)) return S;
    const ex = [];
    for (const e of S.expenses) {
      if (!(e.lasts > 1)) { ex.push(e); continue; }
      const n = e.lasts;
      for (let i = 0; i < n; i++) ex.push(Object.assign({}, e, { id: e.id + '#' + i, piece: true, date: addDays(e.date, i), amount: e.amount / n, main: e.main != null ? e.main / n : undefined, paidAmount: e.paidAmount != null ? e.paidAmount / n : undefined, noBalance: true, lasts: 0 }));
    }
    return Object.assign({}, S, { expenses: ex });
  }
  function forecast(S, today, ov) {
    ov = ov || {};
    const S0 = S; S = withPieces(S0);
    const st = S.settings, trip = activeTrip(S, today);
    const rows = buildDays(S, today);
    const total = accountsTotal(S0, today);
    const pantryOn = {}; S.expenses.forEach((e) => { if (e.piece && e.date > today && (!trip || !e.tripId || e.tripId === trip.id)) pantryOn[e.date] = (pantryOn[e.date] || 0) + mainOf(S, e); });
    const pantry = Object.values(pantryOn).reduce((a, b) => a + b, 0), pantryDays = Object.keys(pantryOn).length;
    const provRows = rows.filter((r) => r.prov && (!trip || r.tripId === trip.id) && (!st.lastFullReconcile || r.date > st.lastFullReconcile));
    const provisional = provRows.reduce((s, r) => s + PROV_CATS.reduce((t, c) => t + r.prov[c], 0), 0);
    const effective = total - provisional;
    const includePlanned = ov.includePlanned != null ? ov.includePlanned : st.includePlanned !== false;

    const unpaid = S.bookings.filter((b) => b.status !== 'paid' && (b.status !== 'planned' || includePlanned))
      .map((b) => ({ id: b.id, name: b.name, due: b.date || b.checkIn || today, amount: toMain(S, b.total, b.currency) }))
      .sort((a, b) => (a.due < b.due ? -1 : 1));
    const commitments = unpaid.reduce((s, c) => s + c.amount, 0);

    // Nights already covered by a booking or prepaid expense: no extra accommodation estimate for them.
    const covered = new Set();
    const cover = (from, to) => { const n = nightsOf(from, to); for (let i = 0; i < n; i++) covered.add(addDays(from, i)); };
    S.expenses.forEach((e) => { if (e.category === 'accommodation') { const f = e.from || e.date; cover(f, e.to || addDays(f, 1)); } });
    S.bookings.forEach((b) => { if (b.category === 'accommodation' && b.checkIn && b.checkOut && (b.status !== 'planned' || includePlanned)) cover(b.checkIn, b.checkOut); });

    const cache = {};
    const curStay = trip ? stayFor(S, today, trip.id) : null;
    const ratesAt = (d) => {
      const sy = (trip ? stayFor(S, d, trip.id) : null) || curStay;
      const key = sy ? sy.id : 'none';
      if (!cache[key]) cache[key] = computeRates(S, rows, sy ? sy.country : null, today, sy ? sy.id : null, trip);
      return cache[key];
    };
    const todayAct = {}; DAY_CATS.forEach((c) => (todayAct[c] = S.expenses.filter((e) => e.date === today && e.category === c && !isLump(e) && (!trip || !e.tripId || e.tripId === trip.id)).reduce((s, e) => s + mainOf(S, e), 0)));

    const disc = ov.discretionaryWeekly != null ? ov.discretionaryWeekly : st.discretionaryWeekly != null ? st.discretionaryWeekly : autoDiscretionary(S, today, trip);
    const dayParts = (d, k) => {
      const r = ratesAt(d).rates, p = {};
      DAY_CATS.forEach((c) => { p[c] = ov[c] != null ? ov[c] : r[c]; if (k === 0) p[c] = Math.max(0, p[c] - todayAct[c]); });
      if (k > 0 && pantryOn[d]) p.food = Math.max(0, p.food - pantryOn[d]);
      p.accommodation = covered.has(d) || d === st.noBed ? 0 : ov.accommodation != null ? ov.accommodation : r.accommodation;
      p.discretionary = disc / 7;
      p.total = DAY_CATS.reduce((s, c) => s + p[c], 0) + p.accommodation + p.discretionary;
      return p;
    };
    const lumpOn = (d, k) => unpaid.filter((c) => (k === 0 ? c.due <= today : c.due === d)).reduce((s, c) => s + c.amount, 0);

    // Income that has not arrived yet (dated after today) is added on its day.
    const incFuture = (st.incomes || []).filter((i) => i.date > today).map((i) => ({ date: i.date, main: toMain(S, i.amount, i.currency) }));
    const incByDay = {}; incFuture.forEach((i) => (incByDay[i.date] = (incByDay[i.date] || 0) + i.main));
    const incomeAhead = incFuture.reduce((t, i) => t + i.main, 0);
    // Subscriptions: each future charge is a fixed cost on its day (ov.cancelSubs = what if I cancel these).
    const subByDay = {};
    (st.subs || []).filter((x) => !x.paused && !(ov.cancelSubs || []).includes(x.id)).forEach((x) => subDates(x, addDays(today, 1), addDays(today, HORIZON)).forEach((d) => { subByDay[d] = (subByDay[d] || 0) + toMain(S, x.amount, x.currency); }));
    const subsMonthly = (st.subs || []).filter((x) => !x.paused && !(ov.cancelSubs || []).includes(x.id)).reduce((t, x) => t + subPerDay(S, x) * (365.25 / 12), 0);
    function run(money0, rec) {
      let money = money0 - (ov.oneOffEssential || 0), days = HORIZON, runOut = null, unlimited = true;
      const curve = [], path = {}, cost = {};
      for (let k = 0; k <= HORIZON; k++) {
        const d = addDays(today, k);
        if (k > 0 && incByDay[d]) money += incByDay[d];
        const need = dayParts(d, k).total + lumpOn(d, k) + (subByDay[d] || 0);
        if (rec) cost[d] = need;
        if (need > money + 1e-9) {
          days = k === 0 ? 0 : k - 1 + (need > 0 ? Math.max(0, money) / need : 0);
          runOut = d; unlimited = false; break;
        }
        money -= need;
        if (rec) path[d] = money;
        if (k % 3 === 0 || k < 3) curve.push({ d, money });
      }
      return { days, runOut, unlimited, curve, path, cost };
    }

    const spendable = effective - (st.reserve || 0) - commitments;
    const normal = run(effective - (st.reserve || 0), true);
    const withReserve = run(effective);
    const todayParts = dayParts(addDays(today, 1), 1);
    const cur = ratesAt(today);
    const beyond = unpaid.filter((c) => normal.runOut && c.due >= normal.runOut);
    const warnings = [];
    const unreviewed = provRows.length;
    if (unreviewed) warnings.push({ kind: 'unrecorded', n: unreviewed, amount: provisional });
    if (beyond.length) warnings.push({ kind: 'beyond', items: beyond });
    if (effective - (st.reserve || 0) < 0) warnings.push({ kind: 'reserve-breach' });
    if (cur.src === 'none') warnings.push({ kind: 'no-data' });
    const missing = missingRates(S); if (missing.length) warnings.push({ kind: 'missing-rates', cur: missing });

    const todaySpent = S.expenses.filter((e) => e.date === today && (DAY_CATS.includes(e.category) || e.category === 'occasional') && !isLump(e) && (!trip || !e.tripId || e.tripId === trip.id)).reduce((t, e) => t + mainOf(S, e), 0);
    const todayByCat = { food: 0, local: 0, activities: 0, other: 0 };
    S.expenses.filter((x) => x.date === today && !isLump(x) && (!trip || !x.tripId || x.tripId === trip.id)).forEach((x) => { const k = x.category === 'occasional' ? 'other' : x.category; if (k in todayByCat) todayByCat[k] += mainOf(S, x); });
    let target = null;
    if (trip && trip.target && trip.target > today) {
      const n = dn(trip.target) - dn(today), inc = incFuture.filter((i) => i.date <= trip.target).reduce((t, i) => t + i.main, 0);
      const subsTo = Object.keys(subByDay).filter((d) => d <= trip.target).reduce((t, d) => t + subByDay[d], 0);
      target = { date: trip.target, days: n, income: inc, subs: subsTo, afford: Math.max(0, (spendable + inc - subsTo) / n) };
    }
    return {
      incomeAhead, subsMonthly, pantry, pantryDays, todaySpent, todayByCat, target, path: normal.path, cost: normal.cost,
      today, trip, total, provisional, effective, reserve: st.reserve || 0, commitments, spendable,
      daily: todayParts, dailyTotal: todayParts.total, rates: cur, disc, accAvg: accommodationAverage(S, includePlanned),
      daysNormal: normal.days, runOut: normal.runOut, unlimitedNormal: normal.unlimited,
      daysReserve: withReserve.days, runOutReserve: withReserve.runOut, unlimitedReserve: withReserve.unlimited,
      curve: normal.curve, unpaid, warnings, unrecordedDays: provRows.map((r) => r.date)
    };
  }

  // ---- Spending pace: the last 7 days against your usual week ----
  // Only everyday spending counts (food, transport, activities, other, souvenirs). Returns null when there is too little data.
  function pace(S, today) {
    const trip = activeTrip(S, today);
    const ok = (e) => !e.fromEstimate && !isLump(e) && !e.fee && (DAY_CATS.includes(e.category) || e.category === 'occasional') && (!trip || !e.tripId || e.tripId === trip.id);
    const list = S.expenses.filter(ok);
    const wFrom = addDays(today, -6);
    const week = list.filter((e) => e.date >= wFrom && e.date <= today);
    if (new Set(week.map((e) => e.date)).size < 3) return null;
    let pFrom = addDays(today, -34); if (trip && trip.start > pFrom) pFrom = trip.start;
    const pTo = addDays(today, -7), span = dn(pTo) - dn(pFrom) + 1;
    if (span < 10) return null;
    const prior = list.filter((e) => e.date >= pFrom && e.date <= pTo);
    if (new Set(prior.map((e) => e.date)).size < 4) return null;
    const sum = (a) => a.reduce((t, e) => t + mainOf(S, e), 0);
    const usual = (sum(prior) / span) * 7, thisWeek = sum(week);
    if (!(usual > 0)) return null;
    return { week: thisWeek, usual, pct: (thisWeek / usual - 1) * 100 };
  }

  // ---- Route: money left at the end of each planned stay, from the day-by-day forecast ----
  function route(S, f) {
    const tr = f.trip; if (!tr) return [];
    return S.stays.filter((x) => x.tripId === tr.id && (!x.end || x.end >= f.today)).sort((a, b) => (a.start < b.start ? -1 : 1)).map((x) => {
      const from = x.start > f.today ? x.start : f.today, to = x.end || null;
      const n = to ? Math.max(1, dn(to) - dn(from)) : 0;
      let sum = 0, cnt = 0;
      for (let i = 0; i < (n || 30); i++) { const c = f.cost[addDays(from, i)]; if (c != null) { sum += c; cnt++; } }
      const left = to ? f.path[addDays(to, -1)] : undefined;
      const out = !f.unlimitedNormal && f.runOut && f.runOut >= from && (!to || f.runOut < to);
      const after = !f.unlimitedNormal && f.runOut && f.runOut < from;
      return { id: x.id, country: x.country, city: x.city, from, to, perDay: cnt ? sum / cnt : null, left: left != null ? left : null, runsOut: out ? f.runOut : null, notReached: !!after };
    });
  }
  // Days you could travel if you spent like each country's typical day, from the money you have now.
  function compareCountries(S, today, f) {
    const trip = activeTrip(S, today), rows = buildDays(S, today), money = f.spendable + (f.incomeAhead || 0);
    return Object.keys(S.settings.destPrices).sort().map((country) => {
      const r = computeRates(S, rows, country, today, null, trip).rates;
      const perDay = DAY_CATS.reduce((t, c) => t + r[c], 0) + r.accommodation + f.disc / 7;
      const days = perDay > 0 ? Math.max(0, money) / perDay : null;
      return { country, perDay, days, delta: days != null && !f.unlimitedNormal ? days - f.daysNormal : null };
    });
  }

  // ---- Income: one record per payment date (repeats are expanded when you add them) ----
  // ---- Subscriptions: dates a fixed charge falls on (monthly, yearly or every 2 weeks), inclusive range ----
  function subDates(sub, from, to) {
    const out = []; if (!sub || !sub.start) return out;
    if (sub.period === '2weeks') {
      let d = sub.start; if (d < from) d = addDays(d, 14 * Math.ceil((dn(from) - dn(d)) / 14));
      for (; d <= to && out.length < 400; d = addDays(d, 14)) out.push(d); return out;
    }
    const p = sub.start.split('-').map(Number), step = sub.period === 'year' ? 12 : 1;
    for (let i = 0; i < 400; i++) {
      const mi = p[1] - 1 + i * step, y = p[0] + Math.floor(mi / 12), m = ((mi % 12) + 12) % 12;
      const day = Math.min(p[2], new Date(Date.UTC(y, m + 1, 0)).getUTCDate());
      const d = y + '-' + String(m + 1).padStart(2, '0') + '-' + String(day).padStart(2, '0');
      if (d > to) break; if (d >= from) out.push(d);
    }
    return out;
  }
  const SUB_DAYS = { month: 365.25 / 12, year: 365.25, '2weeks': 14 };
  const subPerDay = (S, sub) => toMain(S, sub.amount, sub.currency) / (SUB_DAYS[sub.period] || SUB_DAYS.month);
  function incomeDates(first, repeat, until) {
    const out = [first]; if (!repeat || repeat === 'none' || !until) return out;
    const step = repeat === 'week' ? 7 : repeat === 'fortnight' ? 14 : 0;
    const base = new Date(first + 'T00:00:00Z');
    for (let i = 1; i <= 80; i++) {
      let d;
      if (step) d = addDays(first, step * i);
      else { const t = new Date(Date.UTC(base.getUTCFullYear(), base.getUTCMonth() + i, 1)); const last = new Date(Date.UTC(t.getUTCFullYear(), t.getUTCMonth() + 1, 0)).getUTCDate(); t.setUTCDate(Math.min(base.getUTCDate(), last)); d = t.toISOString().slice(0, 10); }
      if (d > until) break; out.push(d);
    }
    return out;
  }

  // ---- Quick add: "45 cny metro" -> { amount, cur, cat, note, date } ----
  const QUICK_WORDS = {
    local: ['metro', 'subway', 'bus', 'taxi', 'didi', 'uber', 'grab', 'train', 'tram', 'ferry', 'bike', 'scooter', 'transport', 'ticket'],
    food: ['food', 'lunch', 'dinner', 'breakfast', 'noodles', 'noodle', 'rice', 'coffee', 'cafe', 'tea', 'snack', 'beer', 'drink', 'drinks', 'water', 'restaurant', 'ramen', 'pizza', 'groceries', 'market'],
    accommodation: ['hostel', 'hotel', 'room', 'bed', 'airbnb', 'dorm'],
    activities: ['tour', 'museum', 'entry', 'entrance', 'temple', 'park', 'show', 'concert', 'guide', 'hike', 'activity'],
    intl: ['flight', 'plane', 'airline', 'visa'],
    occasional: ['souvenir', 'gift', 'clothes', 'shirt', 'shoes', 'jacket', 'shopping']
  };
  function parseQuick(text, curs, today) {
    const words = String(text || '').trim().split(/\s+/).filter(Boolean); if (!words.length) return null;
    let amount = null, cur = null, cat = null, date = today; const note = [];
    const day = ['day', 'total'].includes(words[0].toLowerCase()); if (day) words.shift();
    for (const w of words) {
      const lw = w.toLowerCase().replace(/[.,!?]+$/, '');
      const num = lw.match(/^(\d+(?:[.,]\d+)?)([a-z]{3})?$/);
      if (amount == null && num) { amount = parseFloat(num[1].replace(',', '.')); if (num[2] && curs.includes(num[2].toUpperCase())) cur = num[2].toUpperCase(); continue; }
      if (!cur && /^[a-z]{3}$/.test(lw) && curs.includes(lw.toUpperCase())) { cur = lw.toUpperCase(); continue; }
      if (lw === 'yesterday') { date = addDays(today, -1); continue; }
      if (lw === 'today') continue;
      if (!cat) for (const k of Object.keys(QUICK_WORDS)) if (QUICK_WORDS[k].includes(lw)) { cat = k; break; }
      note.push(w);
    }
    if (!(amount > 0)) return null;
    const n = note.join(' '); return { amount, cur, cat, date, note: n ? n[0].toUpperCase() + n.slice(1) : '', day };
  }

  // ---- Statistics (by country, city or trip) ----
  function stats(S, today, groupBy) {
    const rows = buildDays(S, today);
    const inc = S.settings.includePlanned !== false;
    const cityKey = (c, k) => (c ? c + (k ? ', ' + k : '') : null);
    const tripName = (id) => (S.trips.find((t) => t.id === id) || {}).name;
    const keyOfRow = (r) => (groupBy === 'trip' ? tripName(r.tripId) : groupBy === 'city' ? cityKey(r.city, r.country) : r.country) || 'Unassigned';
    const groups = {};
    const g = (k) => (groups[k] = groups[k] || { key: k, days: 0, loggedDays: 0, nights: 0, total: 0, totals: {}, _sum: {}, _acc: 0 });
    for (const r of rows) {
      const o = g(keyOfRow(r)); o.days++;
      if (r.logged) { o.loggedDays++; DAY_CATS.forEach((c) => (o._sum[c] = (o._sum[c] || 0) + r.cats[c])); }
    }
    for (const e of S.expenses) {
      const trip = S.trips.find((t) => t.id === e.tripId);
      const sy = stayFor(S, e.date, e.tripId);
      const k = groupBy === 'trip' ? (trip ? trip.name : 'Unassigned') : groupBy === 'city' ? (sy && sy.city ? cityKey(sy.city, sy.country) : 'Unassigned') : sy && sy.country ? sy.country : 'Unassigned';
      const o = g(k), m = mainOf(S, e);
      o.totals[e.category] = (o.totals[e.category] || 0) + m; o.total += m;
    }
    // Accommodation per night comes straight from the bookings (paid or not), so future nights count too.
    for (const a of accommodationRecords(S, inc)) {
      const k = (groupBy === 'trip' ? tripName(a.tripId) : groupBy === 'city' ? cityKey(a.city, a.country) : a.country) || 'Unassigned';
      const o = g(k); o.nights += a.nights; o._acc += a.main;
    }
    return Object.values(groups).map((o) => {
      o.perDay = {}; DAY_CATS.forEach((c) => (o.perDay[c] = o.loggedDays ? (o._sum[c] || 0) / o.loggedDays : 0));
      o.perNight = o.nights ? o._acc / o.nights : 0;
      delete o._sum; delete o._acc; return o;
    }).sort((a, b) => b.total - a.total || b.nights - a.nights);
  }

  return {
    DAY_CATS, PROV_CATS, ALL_CATS, CAT_LABEL, DEST_SEEDS, RATE_SEEDS, COUNTRY_CUR, STYLE_FACTOR, HORIZON,
    KEEP_CUR, dn, ds, addDays, nightsOf, migrate, accommodationRecords, accommodationAverage, defaultSettings, emptyState, toMain, fromMain, missingRates, accountBalance, accountsTotal, mainOf,
    activeTrip, stayFor, buildDays, computeRates, autoDiscretionary, forecast, stats, pace, route, compareCountries, incomeDates, subDates, subPerDay, parseQuick, reserveTotal, newId
  };
});
