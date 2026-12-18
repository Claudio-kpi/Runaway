// Run: node tests/engine.test.js
const assert = require('assert');
const E = require('../engine.js');

let n = 0, id = 0;
const t = (name, fn) => { fn(); n++; console.log('ok  ' + name); };
const near = (a, b, tol, msg) => assert.ok(Math.abs(a - b) <= tol, (msg || '') + ` expected ~${b}, got ${a}`);
const uid = () => 'i' + ++id;

function base() {
  const S = E.emptyState();
  S.settings.mainCurrency = 'USD';
  S.trips.push({ id: 'T', name: 'Summer 2027', start: '2027-06-01' });
  S.settings.activeTripId = 'T';
  S.settings.destPrices.Thailand = { cur: 'USD', food: 12, accommodation: 14, local: 4, activities: 7, other: 3 };
  S.stays.push({ id: 'S1', tripId: 'T', country: 'Thailand', city: 'Bangkok', start: '2027-06-01' });
  S.accounts.push({ id: 'A', name: 'Cash USD', currency: 'USD', opening: 2000 });
  return S;
}
function spend(S, date, cat, amt, extra) {
  S.expenses.push(Object.assign({ id: uid(), date, category: cat, amount: amt, currency: 'USD', accountId: 'A', main: amt, tripId: 'T' }, extra || {}));
}
// log the same daily pattern on a range of days
function logDays(S, from, count, food, local) {
  for (let i = 0; i < count; i++) { const d = E.addDays(from, i); spend(S, d, 'food', food); spend(S, d, 'local', local); }
}

t('transfer moves money between accounts without being an expense', () => {
  const S = base();
  S.settings.mainCurrency = 'AUD'; S.settings.rates = { USD: 1, AUD: 1.5, CNY: 7.5, CLP: 900 };
  S.accounts = [{ id: 'B', name: 'Bank', currency: 'CLP', opening: 900000 }, { id: 'Z', name: 'Alipay', currency: 'CNY', opening: 0 }];
  const before = E.accountsTotal(S);
  S.transfers.push({ id: 't1', date: '2027-06-02', fromId: 'B', toId: 'Z', amountOut: 90000, amountIn: 750 }); // 100 USD each side
  near(E.accountBalance(S, 'B'), 810000, 0.01); near(E.accountBalance(S, 'Z'), 750, 0.01);
  near(E.accountsTotal(S), before, 0.01, 'total unchanged');
  assert.strictEqual(S.expenses.length, 0);
});

t('reconciliation records the difference and keeps transactions', () => {
  const S = base(); spend(S, '2027-06-02', 'food', 30);
  const app = E.accountBalance(S, 'A'); assert.strictEqual(app, 1970);
  S.adjustments.push({ id: 'j', accountId: 'A', date: '2027-06-08', amount: 1950 - app });
  assert.strictEqual(E.accountBalance(S, 'A'), 1950);
  assert.strictEqual(S.expenses.length, 1);
});

t('reserve example: $2000 with $300 reserve runs on the remaining $1700', () => {
  const S = base(); S.settings.reserve = 300; S.settings.discretionaryWeekly = 0;
  S.settings.destPrices = { Thailand: { cur: 'USD', food: 30, accommodation: 10, local: 5, activities: 5, other: 0 } }; // 50/day
  const f = E.forecast(S, '2027-06-01');
  near(f.spendable, 1700, 0.01); near(f.dailyTotal, 50, 0.01);
  near(f.daysNormal, 33, 1.01, 'normal days'); // today's day counts separately from the 34 full days
  assert.ok(f.daysReserve > f.daysNormal + 5, 'reserve adds days');
});

t('occasional purchase lowers money but not the daily average', () => {
  const S = base(); S.settings.discretionaryWeekly = 0;
  logDays(S, '2027-06-01', 6, 15, 5);
  const a = E.forecast(S, '2027-06-07');
  spend(S, '2027-06-06', 'occasional', 100, { essential: true });
  const b = E.forecast(S, '2027-06-07');
  near(b.dailyTotal, a.dailyTotal, 0.001, 'run-rate unchanged');
  near(b.total, a.total - 100, 0.001, 'balance reduced');
  assert.ok(b.daysNormal < a.daysNormal, 'fewer days because money is gone');
});

t('essential purchases never become a weekly assumption; discretionary ones do (auto)', () => {
  const S = base(); logDays(S, '2027-06-01', 6, 15, 5);
  spend(S, '2027-06-05', 'occasional', 70, { essential: true });
  near(E.forecast(S, '2027-06-07').disc, 0, 0.001);
  spend(S, '2027-06-05', 'occasional', 70, { essential: false });
  assert.ok(E.forecast(S, '2027-06-07').disc > 0);
});

t('international transport does not touch the local transport average', () => {
  const S = base(); logDays(S, '2027-06-01', 6, 15, 5);
  const a = E.forecast(S, '2027-06-07');
  spend(S, '2027-06-03', 'intl', 600);
  const b = E.forecast(S, '2027-06-07');
  near(b.rates.rates.local, a.rates.rates.local, 1e-9);
  near(b.total, a.total - 600, 0.001);
});

t('country change swaps the estimates but keeps one budget', () => {
  const S = base();
  S.settings.destPrices.Germany = { cur: 'USD', food: 28, accommodation: 38, local: 8, activities: 10, other: 4 };
  S.stays.push({ id: 'S0', tripId: 'T', country: 'Germany', city: 'Berlin', start: '2027-05-01', end: '2027-05-31' });
  S.trips[0].start = '2027-05-01';
  const g = E.forecast(S, '2027-05-02'); // in Germany, no data yet
  const th = E.forecast(S, '2027-06-02'); // Thailand
  assert.ok(g.dailyTotal > th.dailyTotal * 1.5, 'Germany costs more than Thailand by seed');
  assert.strictEqual(g.trip.id, th.trip.id);
});

t('blend: 0 days = destination estimate, 5+ days = own data', () => {
  const S = base(); S.settings.discretionaryWeekly = 0;
  const seed = E.forecast(S, '2027-06-01').rates.rates.food; near(seed, 12, 1e-9);
  logDays(S, '2027-06-01', 2, 30, 0);
  const mid = E.forecast(S, '2027-06-03').rates; assert.strictEqual(mid.src, 'blend');
  near(mid.rates.food, 0.4 * 30 + 0.6 * 12, 1e-9);
  logDays(S, '2027-06-03', 4, 30, 0);
  const full = E.forecast(S, '2027-06-07').rates; assert.strictEqual(full.src, 'actual');
  near(full.rates.food, 30, 1e-9);
});

t('unrecorded day: provisional estimate affects forecast, not balances; real entry replaces it', () => {
  const S = base(); S.settings.discretionaryWeekly = 0;
  logDays(S, '2027-06-01', 5, 20, 5);        // days 1-5 logged
  const a = E.forecast(S, '2027-06-07');      // day 6 (06-06) forgotten
  assert.strictEqual(a.unrecordedDays.length, 1); assert.strictEqual(a.unrecordedDays[0], '2027-06-06');
  near(a.provisional, 25, 0.001, 'estimate = recent average');
  near(a.total, 2000 - 125, 0.001, 'balances untouched');
  near(a.effective, a.total - 25, 0.001);
  spend(S, '2027-06-06', 'food', 18); // real entry arrives
  const b = E.forecast(S, '2027-06-07');
  assert.strictEqual(b.unrecordedDays.length, 0); near(b.provisional, 0, 1e-9);
  assert.ok(b.effective > a.effective - 18 + 24, 'estimate dropped, only 18 real spend remains');
});

t('reviewing a day as zero removes its estimate', () => {
  const S = base(); logDays(S, '2027-06-01', 5, 20, 5);
  S.reviews.push({ tripId: 'T', date: '2027-06-06' });
  assert.strictEqual(E.forecast(S, '2027-06-07').unrecordedDays.length, 0);
});

t('estimates are not deducted again after a full reconcile that absorbed them', () => {
  const S = base(); logDays(S, '2027-06-01', 5, 20, 5);
  assert.ok(E.forecast(S, '2027-06-07').provisional > 0);
  S.settings.lastFullReconcile = '2027-06-07';
  near(E.forecast(S, '2027-06-07').provisional, 0, 1e-9);
});

t('unpaid booking reduces days; paying it (expense) does not deduct twice', () => {
  const S = base(); S.settings.discretionaryWeekly = 0; logDays(S, '2027-06-01', 6, 15, 5);
  const f0 = E.forecast(S, '2027-06-07');
  S.bookings.push({ id: 'b1', name: 'Flight', category: 'intl', date: '2027-06-20', total: 400, currency: 'USD', status: 'booked' });
  const f1 = E.forecast(S, '2027-06-07');
  near(f1.commitments, 400, 1e-9); assert.ok(f1.daysNormal < f0.daysNormal);
  // pay it: status paid + linked expense
  S.bookings[0].status = 'paid'; spend(S, '2027-06-07', 'intl', 400, { bookingId: 'b1' });
  const f2 = E.forecast(S, '2027-06-07');
  near(f2.commitments, 0, 1e-9); near(f2.total, f0.total - 400, 1e-9);
  near(f2.daysNormal, f1.daysNormal, 0.2, 'same runway as when it was a commitment');
});

t('accommodation booking: covered nights get no extra estimate; paid hostel is not deducted again', () => {
  const S = base(); S.settings.discretionaryWeekly = 0; logDays(S, '2027-06-01', 6, 15, 5);
  const none = E.forecast(S, '2027-06-07');
  S.bookings.push({ id: 'h', name: 'Hostel', category: 'accommodation', date: '2027-06-10', checkIn: '2027-06-10', checkOut: '2027-06-15', total: 100, currency: 'USD', status: 'booked' });
  const unpaid = E.forecast(S, '2027-06-07');
  near(unpaid.commitments, 100, 1e-9);
  // 5 nights covered: saves 5 * accommodation rate, costs 100
  const accRate = none.daily.accommodation;
  near(none.daysNormal - unpaid.daysNormal, (100 - 5 * accRate) / none.dailyTotal, 0.6);
  S.bookings[0].status = 'paid'; spend(S, '2027-06-07', 'accommodation', 100, { bookingId: 'h', from: '2027-06-10', to: '2027-06-15' });
  const paid = E.forecast(S, '2027-06-07');
  near(paid.commitments, 0, 1e-9); near(paid.total, none.total - 100, 1e-9);
});

t('planned bookings can be excluded from commitments', () => {
  const S = base(); S.bookings.push({ id: 'p', name: 'Tour', category: 'activities', date: '2027-06-12', total: 200, currency: 'USD', status: 'planned' });
  near(E.forecast(S, '2027-06-02').commitments, 200, 1e-9);
  S.settings.includePlanned = false;
  near(E.forecast(S, '2027-06-02').commitments, 0, 1e-9);
});

t('simulator: cheaper food and no discretionary spend adds days', () => {
  const S = base(); logDays(S, '2027-06-01', 7, 20, 5); spend(S, '2027-06-04', 'occasional', 50);
  const f = E.forecast(S, '2027-06-08');
  const s = E.forecast(S, '2027-06-08', { food: 15, discretionaryWeekly: 0 });
  assert.ok(s.daysNormal > f.daysNormal + 2);
  const e = E.forecast(S, '2027-06-08', { oneOffEssential: 100 });
  assert.ok(e.daysNormal < f.daysNormal);
  // simulator never mutates real data
  assert.strictEqual(S.expenses.length, 15);
});

t('window 7 vs 30 days changes the average', () => {
  const S = base(); S.settings.discretionaryWeekly = 0;
  logDays(S, '2027-06-01', 20, 10, 2); logDays(S, '2027-06-21', 7, 30, 2);
  S.settings.window = 7; const w7 = E.forecast(S, '2027-06-28').rates.rates.food;
  S.settings.window = 30; const w30 = E.forecast(S, '2027-06-28').rates.rates.food;
  assert.ok(w7 > w30); near(w7, 30, 1e-9);
});

t('stats compare countries with per-day averages', () => {
  const S = base();
  S.stays[0].end = '2027-06-10';
  S.stays.push({ id: 'S2', tripId: 'T', country: 'Japan', city: 'Tokyo', start: '2027-06-11' });
  logDays(S, '2027-06-01', 10, 12, 4); logDays(S, '2027-06-11', 5, 30, 9);
  const st = E.stats(S, '2027-06-16', 'country');
  const th = st.find((x) => x.key === 'Thailand'), jp = st.find((x) => x.key === 'Japan');
  near(th.perDay.food, 12, 1e-9); near(jp.perDay.food, 30, 1e-9); near(jp.totals.local, 45, 1e-9);
});

t('missing exchange rates are reported', () => {
  const S = base(); S.accounts.push({ id: 'X', name: 'Odd', currency: 'XYZ', opening: 10 });
  assert.deepStrictEqual(E.missingRates(S), ['XYZ']);
});

t('starter data: 6 currencies, 5 countries, AUD main', () => {
  const d = E.defaultSettings();
  assert.deepStrictEqual(Object.keys(d.rates).sort(), ['AUD', 'CLP', 'CNY', 'JPY', 'KRW', 'USD']);
  assert.deepStrictEqual(Object.keys(d.destPrices).sort(), ['Australia', 'Chile', 'China', 'Japan', 'South Korea']);
  near(d.rates.AUD / d.rates.CNY, 0.2268, 0.001); // 1 CNY = 0.227 AUD
});

t('migration: old saved settings shrink to the new lists, edits and used currencies survive', () => {
  const S = E.emptyState();
  const old = { USD: 1, AUD: 1.5, EUR: 0.92, THB: 35, CLP: 950, CNY: 7.2, JPY: 150, KRW: 1350, VND: 25000 };
  S.settings.rates = Object.assign({}, old); S.settings.dataV = undefined;
  S.accounts.push({ id: 'A', name: 'Thai', currency: 'THB', opening: 5 });
  S.settings.destPrices = { Japan: { cur: 'USD', food: 28, accommodation: 35, local: 10, activities: 10, other: 4 },
    China: { cur: 'USD', food: 99, accommodation: 22, local: 5, activities: 8, other: 3 }, Peru: { cur: 'USD', food: 14, accommodation: 15, local: 5, activities: 12, other: 3 },
    Thailand: { cur: 'USD', food: 12, accommodation: 14, local: 4, activities: 7, other: 3 }, Mine: { cur: 'USD', food: 1, accommodation: 1, local: 1, activities: 1, other: 1 } };
  S.stays.push({ id: 's', tripId: 'T', country: 'Thailand', city: 'Bangkok', start: '2027-06-01' });
  assert.strictEqual(E.migrate(S), true);
  assert.deepStrictEqual(Object.keys(S.settings.rates).sort(), ['AUD', 'CLP', 'CNY', 'JPY', 'KRW', 'THB', 'USD']);
  near(S.settings.rates.CLP, E.RATE_SEEDS.CLP, 1e-9); assert.strictEqual(S.settings.rates.THB, 35);
  assert.strictEqual(S.settings.destPrices.Japan.food, 25);   // untouched old value -> new seed
  assert.strictEqual(S.settings.destPrices.China.food, 99);   // user edit kept
  assert.ok(!S.settings.destPrices.Peru && S.settings.destPrices.Thailand && S.settings.destPrices.Mine);
  assert.strictEqual(E.migrate(S), false);
});

t('migration keeps rates the user confirmed', () => {
  const S = E.emptyState(); S.settings.dataV = undefined; S.settings.ratesConfirmed = true; S.settings.rates = { USD: 1, AUD: 1.6, CLP: 900, CNY: 7, EUR: 0.9 };
  E.migrate(S); assert.strictEqual(S.settings.rates.CLP, 900); assert.ok(!S.settings.rates.EUR);
});

function hostelSetup() {
  const S = base(); S.settings.mainCurrency = 'USD';
  S.stays[0] = { id: 'S1', tripId: 'T', country: 'China', city: 'Qingdao', start: '2027-06-01', end: '2027-06-10' };
  S.stays.push({ id: 'S2', tripId: 'T', country: 'China', city: 'Beijing', start: '2027-06-10' });
  // Qingdao: 4 nights for 80 (paid); Beijing: 3 nights for 45 (pay later, future)
  S.bookings.push({ id: 'B1', name: 'Q hostel', category: 'accommodation', currency: 'USD', total: 80, status: 'paid', checkIn: '2027-06-02', checkOut: '2027-06-06', date: '2027-06-02', city: 'Qingdao', country: 'China', expenseId: 'X1' });
  S.expenses.push({ id: 'X1', date: '2027-06-01', category: 'accommodation', amount: 76, currency: 'USD', accountId: 'A', main: 76, tripId: 'T', bookingId: 'B1', from: '2027-06-02', to: '2027-06-06' });
  S.bookings.push({ id: 'B2', name: 'B hostel', category: 'accommodation', currency: 'USD', total: 45, status: 'booked', checkIn: '2027-06-20', checkOut: '2027-06-23', date: '2027-06-20', city: 'Beijing', country: 'China' });
  return S;
}
t('accommodation average counts paid and pay-later bookings, with no double count', () => {
  const S = hostelSetup();
  const a = E.accommodationAverage(S, true);
  assert.strictEqual(a.nights, 7); near(a.total, 76 + 45, 1e-9); near(a.perNight, 121 / 7, 1e-9);
  near(E.forecast(S, '2027-06-05').accAvg.perNight, 121 / 7, 1e-9);
});
t('planned bookings join the average only when the setting is on', () => {
  const S = hostelSetup(); S.bookings[1].status = 'planned';
  assert.strictEqual(E.accommodationAverage(S, true).nights, 7);
  assert.strictEqual(E.accommodationAverage(S, false).nights, 4);
});
t('stats show per-night by city and country from bookings, including future nights', () => {
  const S = hostelSetup();
  const city = E.stats(S, '2027-06-05', 'city'); const q = city.find((x) => x.key === 'Qingdao, China'), b = city.find((x) => x.key === 'Beijing, China');
  near(q.perNight, 19, 1e-9); near(b.perNight, 15, 1e-9);
  const co = E.stats(S, '2027-06-05', 'country').find((x) => x.key === 'China'); near(co.perNight, 121 / 7, 1e-9); assert.strictEqual(co.nights, 7);
});
t('legacy booking without a city falls back to the stay on its check-in date', () => {
  const S = hostelSetup(); delete S.bookings[1].city; delete S.bookings[1].country; S.bookings[1].checkIn = '2027-06-11'; S.bookings[1].checkOut = '2027-06-14';
  assert.ok(E.stats(S, '2027-06-05', 'city').find((x) => x.key === 'Beijing, China'));
});

// ---- v13 ----
t('future income extends the runway and arrives on its day; past income lands in the account', () => {
  const S = base(); logDays(S, '2027-06-01', 5, 12, 4);
  const f0 = E.forecast(S, '2027-06-06');
  S.settings.incomes = [{ id: 'a', seriesId: 's', source: 'Work', amount: 300, currency: 'USD', accountId: 'A', date: '2027-06-20' }];
  const f1 = E.forecast(S, '2027-06-06');
  assert.ok(f1.daysNormal > f0.daysNormal + 5, 'days grew'); near(f1.incomeAhead, 300, 1e-9);
  near(E.accountBalance(S, 'A', '2027-06-19'), E.accountBalance(S, 'A', '2027-06-21') - 300, 1e-9);
  const f2 = E.forecast(S, '2027-06-21'); near(f2.incomeAhead, 0, 1e-9); // arrived: now part of the balance, not counted twice
});
t('income dates expand weekly and monthly (month end clamps)', () => {
  assert.deepStrictEqual(E.incomeDates('2027-06-01', 'week', '2027-06-22'), ['2027-06-01', '2027-06-08', '2027-06-15', '2027-06-22']);
  assert.deepStrictEqual(E.incomeDates('2027-01-31', 'month', '2027-04-30'), ['2027-01-31', '2027-02-28', '2027-03-31', '2027-04-30']);
  assert.deepStrictEqual(E.incomeDates('2027-06-01', 'none', null), ['2027-06-01']);
});
t('travel-until date gives a daily amount that matches the spendable money', () => {
  const S = base(); logDays(S, '2027-06-01', 6, 12, 4); S.trips[0].target = '2027-07-06';
  const f = E.forecast(S, '2027-06-06'); assert.strictEqual(f.target.days, 30); near(f.target.afford, f.spendable / 30, 1e-9);
  assert.strictEqual(E.forecast(S, '2027-07-10').target, null);
});
t('pace compares the last 7 days with your usual week and stays quiet without data', () => {
  const S = base(); logDays(S, '2027-06-01', 25, 10, 5);
  const q = E.pace(S, '2027-06-25'); assert.ok(Math.abs(q.pct) < 1, 'flat spending = no change');
  for (let i = 0; i < 7; i++) spend(S, E.addDays('2027-06-19', i), 'food', 15);
  assert.ok(E.pace(S, '2027-06-25').pct > 50);
  assert.strictEqual(E.pace(base(), '2027-06-25'), null);
});
t('route lists stays with money left at the end of each one', () => {
  const S = base(); logDays(S, '2027-06-01', 5, 12, 4); S.stays[0].end = '2027-06-16';
  S.stays.push({ id: 'S2', tripId: 'T', country: 'Thailand', city: 'Chiang Mai', start: '2027-06-16' });
  const f = E.forecast(S, '2027-06-06'), r = E.route(S, f);
  assert.strictEqual(r.length, 2); assert.ok(r[0].left > 0 && r[0].perDay > 0); assert.strictEqual(r[1].to, null);
});
t('quick add understands amount, currency, item and day', () => {
  const c = ['AUD', 'CNY'];
  assert.deepStrictEqual(E.parseQuick('45 cny metro', c, '2027-06-06'), { amount: 45, cur: 'CNY', cat: 'local', date: '2027-06-06', note: 'Metro', day: false });
  const y = E.parseQuick('12,5 noodles yesterday', c, '2027-06-06'); assert.strictEqual(y.amount, 12.5); assert.strictEqual(y.cat, 'food'); assert.strictEqual(y.date, '2027-06-05');
  assert.strictEqual(E.parseQuick('metro', c, '2027-06-06'), null);
});
t('quick add "day 180" means a whole-day total', () => {
  const q = E.parseQuick('day 180 cny yesterday', ['CNY'], '2027-06-06');
  assert.strictEqual(q.day, true); assert.strictEqual(q.amount, 180); assert.strictEqual(q.cur, 'CNY'); assert.strictEqual(q.date, '2027-06-05');
  assert.strictEqual(E.parseQuick('45 metro', ['CNY'], '2027-06-06').day, false);
});
t('subscriptions: dates for monthly, yearly and every 2 weeks', () => {
  assert.deepStrictEqual(E.subDates({ start: '2027-01-31', period: 'month' }, '2027-01-01', '2027-04-30'), ['2027-01-31', '2027-02-28', '2027-03-31', '2027-04-30']);
  assert.deepStrictEqual(E.subDates({ start: '2026-03-03', period: 'year' }, '2026-12-01', '2028-12-31'), ['2027-03-03', '2028-03-03']);
  assert.deepStrictEqual(E.subDates({ start: '2027-01-06', period: '2weeks' }, '2027-01-10', '2027-02-10'), ['2027-01-20', '2027-02-03']);
});
t('subscriptions lower the days left and cancelling one gives them back', () => {
  const S = E.emptyState(); S.settings.mainCurrency = 'USD'; S.settings.rates = { USD: 1 }; S.accounts.push({ id: 'a', name: 'A', currency: 'USD', opening: 3000 });
  S.trips.push({ id: 't', name: 'T', start: '2027-06-01' }); S.settings.activeTripId = 't';
  ['2027-06-01', '2027-06-02'].forEach((d, i) => S.expenses.push({ id: 'e' + i, date: d, category: 'food', amount: 40, currency: 'USD', accountId: 'a', main: 40, tripId: 't' }));
  S.settings.subs = [{ id: 's1', name: 'Adobe', amount: 30, currency: 'USD', accountId: 'a', period: 'month', start: '2027-06-10' }];
  const f0 = E.forecast(S, '2027-06-02'), f1 = E.forecast(S, '2027-06-02', { cancelSubs: ['s1'] }), f2 = E.forecast(Object.assign(S, { settings: Object.assign(S.settings, { subs: [] }) }), '2027-06-02');
  assert.ok(f0.daysNormal < f1.daysNormal, 'cancel adds days'); assert.ok(Math.abs(f1.daysNormal - f2.daysNormal) < 1e-9);
  assert.ok(Math.abs(E.subPerDay(S, { amount: 30, currency: 'USD', period: 'month' }) - 30 / 30.4375) < 1e-9);
});
t('paid now for a later day does not count today; no bed tonight removes the bed estimate', () => {
  const S = E.emptyState(); S.settings.mainCurrency = 'USD'; S.settings.rates = { USD: 1 }; S.accounts.push({ id: 'a', name: 'A', currency: 'USD', opening: 3000 });
  S.trips.push({ id: 't', name: 'T', start: '2027-06-01' }); S.settings.activeTripId = 't';
  const add = (id, d, c, v, x) => S.expenses.push(Object.assign({ id, date: d, category: c, amount: v, currency: 'USD', accountId: 'a', main: v, tripId: 't' }, x || {}));
  ['2027-06-01', '2027-06-02'].forEach((d, i) => { add('f' + i, d, 'food', 40); add('b' + i, d, 'accommodation', 30, { from: d, to: E.addDays(d, 1) }); });
  add('tour', '2027-06-03', 'activities', 100, { useDate: '2027-06-10' }); add('lunch', '2027-06-03', 'food', 15);
  const f = E.forecast(S, '2027-06-03'); assert.strictEqual(f.todaySpent, 15); assert.strictEqual(f.todayByCat.food, 15); assert.strictEqual(f.todayByCat.activities, 0);
  const a = E.forecast(S, '2027-06-03'); S.settings.noBed = '2027-06-03'; const b = E.forecast(S, '2027-06-03');
  assert.ok(b.daysNormal > a.daysNormal, 'no bed tonight gives days back');
});
t('groceries for N days: money leaves once, spending spreads over N days', () => {
  const S = E.emptyState(); S.settings.mainCurrency = 'USD'; S.settings.rates = { USD: 1 }; S.accounts.push({ id: 'a', name: 'A', currency: 'USD', opening: 3000 });
  S.trips.push({ id: 't', name: 'T', start: '2027-06-01' }); S.settings.activeTripId = 't';
  S.expenses.push({ id: 'g', date: '2027-06-03', category: 'food', amount: 60, currency: 'USD', accountId: 'a', main: 60, tripId: 't', lasts: 6, note: 'Groceries' });
  const f = E.forecast(S, '2027-06-03');
  assert.strictEqual(Math.round(f.todaySpent), 10); assert.strictEqual(Math.round(f.pantry), 50); assert.strictEqual(f.pantryDays, 5);
  assert.strictEqual(E.accountBalance(S, 'a', '2027-06-03'), 2940, 'full amount leaves once');
  assert.strictEqual(Math.round(f.total), 2940);
});
t('old reserve becomes a named reserve when settings are upgraded', () => {
  const S = E.emptyState(); S.settings.dataV = 2; S.settings.reserve = 300; S.settings.reserves = [];
  assert.strictEqual(E.migrate(S), true); assert.strictEqual(S.settings.reserves[0].amount, 300); assert.strictEqual(E.reserveTotal(S.settings), 300); assert.strictEqual(E.migrate(S), false);
});

console.log(`\n${n} tests passed`);
