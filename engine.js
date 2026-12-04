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
  const RATE_SEEDS = { USD: 1, AUD: 1.5, EUR: 0.92, GBP: 0.79, CLP: 950, CNY: 7.2, JPY: 150, THB: 35, VND: 25000,
    IDR: 16000, MYR: 4.5, SGD: 1.35, KRW: 1350, TWD: 32, INR: 84, PHP: 57, NZD: 1.65, TRY: 35, MAD: 10, EGP: 50,
    MXN: 18, PEN: 3.75, ARS: 1000, COP: 4100, BOB: 6.9, BRL: 5.5, CAD: 1.37, CHF: 0.88, HKD: 7.8 };
  const P = (food, accommodation, local, activities, other) => ({ cur: 'USD', food, accommodation, local, activities, other });
  // USD per day (accommodation per night), rough budget-to-mid backpacker level
  const DEST_SEEDS = {
    Thailand: P(12, 14, 4, 7, 3), Vietnam: P(10, 12, 3, 6, 3), Cambodia: P(10, 11, 4, 8, 3), Laos: P(10, 12, 4, 6, 3),
    Indonesia: P(11, 15, 4, 8, 3), Malaysia: P(11, 15, 4, 6, 3), Philippines: P(12, 14, 4, 8, 3), Singapore: P(25, 35, 6, 12, 5),
    Japan: P(28, 35, 10, 10, 4), 'South Korea': P(22, 30, 7, 9, 4), China: P(14, 22, 5, 8, 3), Taiwan: P(15, 22, 5, 7, 3),
    India: P(8, 10, 3, 6, 3), Nepal: P(8, 8, 3, 6, 3), 'Sri Lanka': P(9, 12, 4, 7, 3),
    Australia: P(38, 45, 10, 15, 6), 'New Zealand': P(35, 45, 12, 18, 6),
    Germany: P(28, 38, 8, 10, 4), France: P(30, 40, 8, 10, 4), Spain: P(25, 32, 6, 9, 4), Italy: P(28, 38, 7, 10, 4),
    Portugal: P(22, 28, 5, 8, 4), 'United Kingdom': P(33, 45, 12, 12, 5), Netherlands: P(30, 42, 9, 10, 4),
    Greece: P(25, 32, 6, 9, 4), Croatia: P(25, 32, 6, 9, 4), Turkey: P(15, 20, 4, 8, 3), Morocco: P(12, 15, 4, 7, 3),
    Egypt: P(10, 14, 4, 8, 3), 'United States': P(40, 55, 12, 15, 6), Mexico: P(17, 20, 5, 9, 3), Peru: P(14, 15, 5, 12, 3),
    Chile: P(22, 25, 6, 12, 4), Argentina: P(18, 20, 5, 10, 3), Colombia: P(14, 16, 4, 9, 3), Bolivia: P(10, 12, 3, 8, 3),
    Brazil: P(18, 20, 5, 10, 3)
  };
  const COUNTRY_CUR = { Thailand: 'THB', Vietnam: 'VND', Cambodia: 'USD', Indonesia: 'IDR', Malaysia: 'MYR', Philippines: 'PHP',
    Singapore: 'SGD', Japan: 'JPY', 'South Korea': 'KRW', China: 'CNY', Taiwan: 'TWD', India: 'INR', Australia: 'AUD',
    'New Zealand': 'NZD', Germany: 'EUR', France: 'EUR', Spain: 'EUR', Italy: 'EUR', Portugal: 'EUR', 'United Kingdom': 'GBP',
    Netherlands: 'EUR', Greece: 'EUR', Croatia: 'EUR', Turkey: 'TRY', Morocco: 'MAD', Egypt: 'EGP', 'United States': 'USD',
    Mexico: 'MXN', Peru: 'PEN', Chile: 'CLP', Argentina: 'ARS', Colombia: 'COP', Bolivia: 'BOB', Brazil: 'BRL' };
  const STYLE_FACTOR = { shoestring: 0.8, balanced: 1, comfortable: 1.4 };

  function defaultSettings() {
    return {
      mainCurrency: 'AUD', rates: Object.assign({}, RATE_SEEDS), ratesConfirmed: false,
      reserve: 0, window: 14, trustDays: 5, includePlanned: true, discretionaryWeekly: null,
      lastFullReconcile: null, activeTripId: null, destPrices: JSON.parse(JSON.stringify(DEST_SEEDS)), onboarded: false
    };
  }
  function emptyState() {
    return { settings: defaultSettings(), trips: [], stays: [], accounts: [], expenses: [], transfers: [], adjustments: [], bookings: [], reviews: [] };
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
  function accountBalance(S, id) {
    const a = S.accounts.find((x) => x.id === id);
    if (!a) return 0;
    let b = a.opening || 0;
    for (const j of S.adjustments) if (j.accountId === id) b += j.amount;
    for (const t of S.transfers) { if (t.toId === id) b += t.amountIn; if (t.fromId === id) b -= t.amountOut; }
    for (const e of S.expenses) if (e.accountId === id && !e.noBalance) b -= e.amount;
    return b;
  }
  function accountsTotal(S) {
    return S.accounts.filter((a) => !a.excluded).reduce((s, a) => s + toMain(S, accountBalance(S, a.id), a.currency), 0);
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
        for (const c of DAY_CATS) cats[c] = ex.filter((e) => e.category === c && !e.oneOff).reduce((s, e) => s + mainOf(S, e), 0);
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
  function forecast(S, today, ov) {
    ov = ov || {};
    const st = S.settings, trip = activeTrip(S, today);
    const rows = buildDays(S, today);
    const total = accountsTotal(S);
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
    const todayAct = {}; DAY_CATS.forEach((c) => (todayAct[c] = S.expenses.filter((e) => e.date === today && e.category === c && !e.oneOff && (!trip || !e.tripId || e.tripId === trip.id)).reduce((s, e) => s + mainOf(S, e), 0)));

    const disc = ov.discretionaryWeekly != null ? ov.discretionaryWeekly : st.discretionaryWeekly != null ? st.discretionaryWeekly : autoDiscretionary(S, today, trip);
    const dayParts = (d, k) => {
      const r = ratesAt(d).rates, p = {};
      DAY_CATS.forEach((c) => { p[c] = ov[c] != null ? ov[c] : r[c]; if (k === 0) p[c] = Math.max(0, p[c] - todayAct[c]); });
      p.accommodation = covered.has(d) ? 0 : ov.accommodation != null ? ov.accommodation : r.accommodation;
      p.discretionary = disc / 7;
      p.total = DAY_CATS.reduce((s, c) => s + p[c], 0) + p.accommodation + p.discretionary;
      return p;
    };
    const lumpOn = (d, k) => unpaid.filter((c) => (k === 0 ? c.due <= today : c.due === d)).reduce((s, c) => s + c.amount, 0);

    function run(money0) {
      let money = money0 - (ov.oneOffEssential || 0), days = HORIZON, runOut = null, unlimited = true;
      const curve = [];
      for (let k = 0; k <= HORIZON; k++) {
        const d = addDays(today, k);
        const need = dayParts(d, k).total + lumpOn(d, k);
        if (need > money + 1e-9) {
          days = k === 0 ? 0 : k - 1 + (need > 0 ? Math.max(0, money) / need : 0);
          runOut = d; unlimited = false; break;
        }
        money -= need;
        if (k % 3 === 0 || k < 3) curve.push({ d, money });
      }
      return { days, runOut, unlimited, curve };
    }

    const spendable = effective - (st.reserve || 0) - commitments;
    const normal = run(effective - (st.reserve || 0));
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

    return {
      today, trip, total, provisional, effective, reserve: st.reserve || 0, commitments, spendable,
      daily: todayParts, dailyTotal: todayParts.total, rates: cur, disc,
      daysNormal: normal.days, runOut: normal.runOut, unlimitedNormal: normal.unlimited,
      daysReserve: withReserve.days, runOutReserve: withReserve.runOut, unlimitedReserve: withReserve.unlimited,
      curve: normal.curve, unpaid, warnings, unrecordedDays: provRows.map((r) => r.date)
    };
  }

  // ---- Statistics (by country, city or trip) ----
  function stats(S, today, groupBy) {
    const rows = buildDays(S, today);
    const keyOfRow = (r) => (groupBy === 'trip' ? (S.trips.find((t) => t.id === r.tripId) || {}).name : groupBy === 'city' ? (r.city ? r.city + (r.country ? ', ' + r.country : '') : null) : r.country) || 'Unassigned';
    const groups = {};
    const g = (k) => (groups[k] = groups[k] || { key: k, days: 0, loggedDays: 0, accNights: 0, total: 0, totals: {}, _sum: {}, _acc: 0 });
    for (const r of rows) {
      const o = g(keyOfRow(r)); o.days++;
      if (r.logged) { o.loggedDays++; DAY_CATS.forEach((c) => (o._sum[c] = (o._sum[c] || 0) + r.cats[c])); }
      if (r.cats.accommodation > 0) { o.accNights++; o._acc += r.cats.accommodation; }
    }
    for (const e of S.expenses) {
      const trip = S.trips.find((t) => t.id === e.tripId);
      const sy = stayFor(S, e.date, e.tripId);
      const k = groupBy === 'trip' ? (trip ? trip.name : 'Unassigned') : groupBy === 'city' ? (sy && sy.city ? sy.city + (sy.country ? ', ' + sy.country : '') : 'Unassigned') : sy && sy.country ? sy.country : 'Unassigned';
      const o = g(k), m = mainOf(S, e);
      o.totals[e.category] = (o.totals[e.category] || 0) + m; o.total += m;
    }
    return Object.values(groups).map((o) => {
      o.perDay = {}; DAY_CATS.forEach((c) => (o.perDay[c] = o.loggedDays ? (o._sum[c] || 0) / o.loggedDays : 0));
      o.perNight = o.accNights ? o._acc / o.accNights : 0;
      delete o._sum; delete o._acc; return o;
    }).sort((a, b) => b.total - a.total);
  }

  return {
    DAY_CATS, PROV_CATS, ALL_CATS, CAT_LABEL, DEST_SEEDS, RATE_SEEDS, COUNTRY_CUR, STYLE_FACTOR, HORIZON,
    dn, ds, addDays, nightsOf, defaultSettings, emptyState, toMain, fromMain, missingRates, accountBalance, accountsTotal, mainOf,
    activeTrip, stayFor, buildDays, computeRates, autoDiscretionary, forecast, stats
  };
});
