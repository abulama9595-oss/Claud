// The borrowing-power engine: the collection-day rule, the bank's tests, the offers, the best mix, income growth, the
// timeline, the planner — and agreement with the real-estate tool. Synthetic figures only.
const test = require('node:test'), assert = require('node:assert/strict');
const { loadFin, near, profile } = require('./helpers.js');
const F = loadFin();
const loan = (S, name) => S.loans.find((l) => l.name === name);

test('dates: the collection day of each month, short months included', () => {
  assert.equal(F.finColOf(2027, 2, 31), '2027-02-28'); assert.equal(F.finColOf(2028, 2, 30), '2028-02-29');
  assert.deepEqual([...F.finCols('2026-11-25', '2027-02-25', 25)], ['2026-12-25', '2027-01-25', '2027-02-25']);
  assert.equal(F.finCols('2026-12-25', '2026-12-25', 25).length, 0);
  assert.equal(F.finLastCol('2026-12-16', 25), '2026-11-25'); assert.equal(F.finNextCol('2026-12-16', 25), '2026-12-25');
  assert.equal(F.finLastCol('2026-12-25', 25), '2026-12-25'); assert.equal(F.finNextCol('2026-12-25', 25), '2027-01-25');
  assert.equal(F.finAddMonths('2027-01-31', 1), '2027-02-28');
});

test('the 25th rule: a loan changes on its collection day, not on the 1st', () => {
  const P = F.finMerge(profile()), A = P.loans[0], r = A.rate / 1200;
  const before = F.finLoanAt(A, P, '2026-12-24'), on = F.finLoanAt(A, P, '2026-12-25'), jan1 = F.finLoanAt(A, P, '2027-01-01');
  assert.ok(near(before.bal, 300000)); assert.equal(before.left, 36); assert.equal(before.age, 24);
  assert.ok(near(on.bal, 300000 * (1 + r) - on.inst)); assert.equal(on.left, 35); assert.equal(on.age, 25);
  assert.ok(near(jan1.bal, on.bal)); assert.equal(jan1.left, 35);
  // the settlement cost: balance + the fee (three months' profit) + the profit accrued since the last collection
  const fee = F.reSettleCost(300000, A.rate, before.inst, 36, 3) - 300000;
  assert.ok(near(F.finLoanAt(A, P, '2026-11-25').settleCost, 300000 + fee));
  const mid = F.finLoanAt(A, P, '2026-12-10');
  assert.ok(near(mid.accrued, 300000 * r * 15 / 30)); assert.ok(near(mid.settleCost, 300000 + fee + mid.accrued));
  assert.ok(on.accrued === 0);
  // its last instalment: it runs until that collection and is free the same day
  assert.equal(before.endDate, '2029-11-25');
  assert.ok(F.finLoanAt(A, P, '2029-11-24').running); assert.ok(!F.finLoanAt(A, P, '2029-11-25').running);
  // a date before the figures' date walks back: one collection undone
  const back = F.finLoanAt(A, P, '2026-11-24');
  assert.ok(near((back.bal * (1 + r)) - back.inst, 300000)); assert.equal(back.left, 37);
  // a loan with its own collection day
  const own = F.finLoanAt({ ...A, collectionDay: 1 }, P, '2026-12-01'); assert.equal(own.left, 35);
});

test('income on a date: the selected growth each January, and dated changes', () => {
  const P = profile({ incomeGrowthPct: 5 });
  assert.equal(F.finIncomeAt(P, '2026-12-31'), 40000); assert.ok(near(F.finIncomeAt(P, '2027-01-01'), 42000)); assert.ok(near(F.finIncomeAt(P, '2029-06-01'), 40000 * 1.05 ** 3));
  assert.equal(F.finIncomeAt(profile(), '2031-01-01'), 40000);
  const C = profile({ incomeGrowthPct: 5, incomeChanges: [{ from: '2027-07', income: 50000 }] });
  assert.ok(near(F.finIncomeAt(C, '2027-06-30'), 42000)); assert.equal(F.finIncomeAt(C, '2027-07-01'), 50000); assert.ok(near(F.finIncomeAt(C, '2028-01-01'), 52500));
  assert.ok(near(F.finIncomeAt(profile({ incomeGrowthPct: 4, growthMonth: 4 }), '2027-04-01'), 41600));
  // the limits follow it
  const a = F.finState(profile(), '2028-02-01'), b = F.finState(P, '2028-02-01');
  assert.ok(b.totalRoom > a.totalRoom && b.perLoanInst > a.perLoanInst);
});

test("the bank's tests: SAMA's bands, the per-loan limit and ceiling, the two-loan rule, the mortgage limit, loan-to-value", () => {
  const none = { loans: [] };
  assert.equal(F.finState(profile({ ...none, income: 12000 }), '2026-12-01').capPct, 55);
  assert.equal(F.finState(profile({ ...none, income: 12000, redf: true }), '2026-12-01').capPct, 65);
  assert.equal(F.finState(profile({ ...none, income: 20000, dbrCap: 70 }), '2026-12-01').capPct, 65);
  assert.equal(F.finState(profile({ ...none, income: 40000, dbrCap: 70 }), '2026-12-01').capPct, 70);
  assert.equal(F.finState(profile({ ...none, income: 12000, samaBands: false, dbrCap: 70 }), '2026-12-01').capPct, 70);
  // no loans: two personal loans, the first at 33% of income, the second what is left of the 65%
  const o = F.finOffers(profile(none), '2026-12-01'), S = o.state;
  assert.equal(o.personal.parts.length, 2);
  assert.ok(near(o.personal.parts[0].inst, 40000 * 0.33)); assert.ok(near(o.personal.inst, Math.min(40000 * 0.65, 2 * 40000 * 0.33)));
  assert.ok(near(o.personal.parts[0].amount, F.rePrincipalFor(13200, S.rPl, 60)));
  assert.match(o.personal.limitedBy, /65% limit/);
  // the bank's ceiling per loan
  const hi = F.finOffers(profile({ ...none, income: 300000 }), '2026-12-01');
  assert.ok(near(hi.personal.parts[0].amount, 3000000, 1e-6)); assert.match(hi.personal.limitedBy, /ceiling/);
  // two personal loans running: no new one; one of them ends → one slot
  const two = F.finOffers(profile(), '2026-12-01'); assert.equal(two.personal.amount, 0); assert.match(two.personal.limitedBy, /already running/);
  assert.equal(F.finOffers(profile(), '2029-03-01').personal.parts.length, 1);
  // a mortgage does not take a personal-loan slot, and it counts in the mortgage limit
  const m = profile({ loans: [{ id: 9, name: 'Home', type: 'mortgage', balance: 900000, installment: 8000, monthsLeft: 200, rate: 5, securedOn: 'h' }], properties: [{ id: 'h', name: 'Home', value: 2000000, ltv: 70 }] });
  const sm = F.finState(m, '2026-12-01');
  assert.equal(sm.slots, 2); assert.ok(near(sm.mortRoom, Math.min(sm.totalRoom, 40000 * 0.55 - sm.mortInst)));
  assert.ok(near(sm.props[0].ltvRoom, 2000000 * 0.7 - sm.loans[0].bal));
  const om = F.finOffers(m, '2026-12-01').mortgage;
  assert.ok(near(om.amount, Math.min(om.carry, sm.props[0].ltvRoom))); assert.ok(near(om.carry, F.rePrincipalFor(sm.mortRoom, sm.rM, sm.nM)));
  // a home you would buy
  const buy = F.finOffers(profile({ ...none, purchasePrice: 1000000, purchaseLtv: 90 }), '2026-12-01').mortgage;
  assert.ok(near(buy.amount, 900000)); assert.match(buy.limitedBy, /loan-to-value/);
  assert.match(F.finOffers(profile(none), '2026-12-01').mortgage.limitedBy, /no property/);
});

test('refinancing: only once old enough; cash = the new loan less the settlement cost', () => {
  const o = F.finOffers(profile(), '2026-12-16'), a = o.refis.find((r) => r.name === 'Alpha'), b = o.refis.find((r) => r.name === 'Beta');
  assert.ok(a.ok); assert.ok(near(a.cash, a.amount - a.payoff)); assert.ok(near(a.payoff, loan(o.state, 'Alpha').settleCost));
  assert.ok(near(a.inst, Math.min(o.state.perLoanInst, a.oldInst + o.state.totalRoom)));
  assert.equal(b.ok, false); assert.match(b.why, /12 months/); assert.equal(b.from, '2027-06-25');
  assert.equal(F.finOffers(profile(), '2027-06-24').refis.find((r) => r.name === 'Beta').ok, false);
  assert.equal(F.finOffers(profile(), '2027-06-25').refis.find((r) => r.name === 'Beta').ok, true);
  const no = F.finOffers(profile({ loans: profile().loans.map((l) => ({ ...l, canRefi: false })) }), '2026-12-16');
  assert.ok(no.refis.every((r) => !r.ok && /may not be refinanced/.test(r.why)));
});

test('the best mix: the total is the sum of its parts, and every rule still holds after it is taken', () => {
  const cases = [profile(), profile({ loans: [] }), profile({ incomeGrowthPct: 4 }), profile({ purchasePrice: 1500000 }),
    profile({ properties: [{ id: 'v', name: 'Villa', value: 2500000, ltv: 70 }] }), profile({ income: 18000 }),
    profile({ loans: profile().loans.concat([{ id: 3, name: 'Gamma', type: 'personal', balance: 80000, installment: 3000, monthsLeft: 30, rate: 8, ageMonths: 30 }]) })];
  for (const P of cases) for (const d of ['2026-12-16', '2027-06-25', '2028-01-10', '2029-12-01']) {
    const b = F.finBest(P, d), S = b.state, M = S.P;
    assert.ok(near(b.total, b.personal.amount + b.mortgage.amount));
    assert.ok(near(b.cash + b.toSeller + b.replaces, b.total, 1e-6));
    assert.ok(near(b.debtAfter, S.loans.reduce((a, l) => a + (l.running && !b.personal.refi.includes(l) ? l.bal : 0), 0) + b.total));
    // after it: the limit on all instalments, the per-loan limit, the loan count, the mortgage limit
    assert.ok(b.instAfter <= Math.max(S.inst, S.income * S.capPct / 100) + 1e-6);
    assert.ok(b.personal.parts.every((x) => x.inst <= S.perLoanInst + 1e-6 && x.amount <= M.plCap + 1e-6));
    if (b.personal.amount > 0) assert.ok(S.personalCount - b.personal.refi.length + b.personal.parts.length <= Math.max(M.maxPersonalLoans, S.personalCount));
    assert.ok(S.mortInst + b.mortgage.inst <= Math.max(S.mortInst, S.income * M.mortgageCap / 100) + 1e-6);
    assert.ok(b.personal.amount >= b.personal.payoff - 1e-6);
    assert.ok(b.cashOnly.cash >= F.finOffers(P, d).personal.amount - 1);           // never worse than a plain new loan
  }
  // three personal loans running: nothing new until two are refinanced together
  const three = F.finBest(cases[6], '2026-12-16');
  assert.ok(three.personal.amount === 0 || three.personal.refi.length >= 2);
  assert.ok(F.finWarnings(cases[6], '2026-12-16').some((w) => /3 personal loans/.test(w)));
});

test('agreement with the real-estate tool: the same limits and the same maximum loans, month by month', () => {
  for (const re of [
    { asOf: '2026-11', income: 40000, existingLoans: [{ id: 1, name: 'Alpha', type: 'personal', balance: 300000, installment: 9000, monthsLeft: 36, rate: 6, ageMonths: 24 }], properties: [], joint: { on: false } },
    { asOf: '2026-11', income: 22000, dbrCap: 70, existingLoans: [{ id: 1, name: 'A', type: 'personal', balance: 90000, installment: 4000, monthsLeft: 25, rate: 5 }, { id: 2, name: 'B', type: 'personal', balance: 60000, installment: 2500, monthsLeft: 27, rate: 7 }], properties: [], joint: { on: false } },
    { asOf: '2026-11', income: 90000, rateQuote: 'apr', plRate: 7, existingLoans: [{ id: 5, name: 'M', type: 'mortgage', balance: 1200000, installment: 9500, monthsLeft: 180, rate: 5.2 }], properties: [], joint: { on: false } },
  ]) {
    const m = F.computeRE({ ...re, incomeGrowth: 0, plans: [] }, { noNeed: true }), P = F.finImport(m.p);
    assert.equal(P.asOf, '2026-11-25');
    for (const row of m.household.capTimeline) {
      const d = F.finAddMonths(P.asOf, row.t), S = F.finState(P, d), o = F.finOffers(P, d, S);
      assert.ok(near(S.inst, row.inst, 1e-9), `inst month ${row.t}`); assert.ok(near(S.totalRoom, row.room, 1e-9)); assert.ok(near(S.mortRoom, row.mortRoom, 1e-9));
      assert.ok(near(o.personal.amount, row.maxTwoPl, 1e-9), `two loans month ${row.t}: ${o.personal.amount} vs ${row.maxTwoPl}`);
      assert.ok(near(o.mortgage.carry, row.maxMortgage, 1e-9));
    }
  }
});

test('the timeline jumps on events only; the planner reaches the amount', () => {
  const P = profile(), rows = F.finTimeline(P, '2026-12-16', 48);
  assert.equal(rows[0].date, '2026-12-16'); assert.ok(rows.every((r, i) => i === 0 || r.date > rows[i - 1].date));
  const ev = rows.filter((r) => r.events.length).map((r) => `${r.date} ${r.events.join(';')}`).join('|');
  assert.match(ev, /2027-06-25 Beta may be refinanced/); assert.match(ev, /2029-02-25 Beta ends/); assert.match(ev, /2029-11-25 Alpha ends/);
  // every row is the engine's answer on that date
  for (const r of [rows[1], rows[10], rows[rows.length - 1]]) { const b = F.finBest(P, r.date); assert.ok(near(r.total, b.total)); assert.ok(near(r.cash, b.cash)); }
  // with growth it is never below without
  const g = F.finTimeline(profile({ incomeGrowthPct: 5 }), '2026-12-16', 48), byDate = new Map(rows.map((r) => [r.date, r]));
  assert.ok(g.filter((r) => byDate.has(r.date)).every((r) => r.total >= byDate.get(r.date).total - 1));
  assert.ok(g.some((r) => r.events.some((e) => /income rises/.test(e))));
  // the planner
  const need = 400000, pl = F.finPlan(P, need, '2027-08-01', '2026-12-16');
  assert.ok(pl.possible); assert.ok(near(pl.best.gross - pl.best.payoff, need)); assert.ok(pl.maxOnDate >= need);
  assert.ok(F.finBest(P, pl.firstDate).cashOnly.cash >= need); assert.ok(pl.firstDate <= '2027-08-01');
  const big = F.finPlan(P, 5000000, '2027-08-01', '2026-12-16'); assert.equal(big.possible, false); assert.equal(big.firstDate, null);
});

test('settling a loan from cash: its cost and what it unlocks; the advice per loan', () => {
  const P = profile(), u = F.finUnlock(P, '2026-12-16', 2), S = F.finState(P, '2026-12-16');
  assert.ok(near(u.cost, loan(S, 'Beta').settleCost)); assert.ok(u.extraCash > 0); assert.ok(near(u.net, u.extraCash - u.cost));
  const after = F.finState({ ...P, loans: P.loans.map((l) => (l.id === 2 ? { ...l, settleDate: '2026-12-16' } : l)) }, '2026-12-16');
  assert.equal(after.personalCount, 1); assert.ok(near(after.inst, S.inst - loan(S, 'Beta').inst));
  const adv = F.finAdvice(P, '2026-12-16');
  assert.equal(adv.length, 2); assert.ok(adv.every((a) => ['keep', 'buyout', 'settleCash', 'room'].includes(a.verdict) && a.why.length > 10 && a.unlock));
  assert.ok(F.finWarnings(profile({ income: 20000 }), '2026-12-16').some((w) => /above the 65% limit/.test(w)));
  assert.ok(F.finWarnings(profile({ income: 25000 }), '2026-12-16').some((w) => /Alpha takes 37%/.test(w)));
});

test('import from a real-estate scenario: a month\'s figures become the state after that month\'s collection', () => {
  const P = F.finImport({ asOf: '2026-12', income: 50000, incomeGrowth: 2, cashAvailable: 700000, dbrCap: 70, lmRate: 4.8, lmTenure: 22, landLtv: 85, samaBands: false,
    existingLoans: [{ id: 7, name: 'X', balance: 100000, installment: 3840, monthsLeft: 28, rate: 6, securedOn: 'p1' }, { id: 8, name: 'gone', balance: 0, installment: 0, monthsLeft: 0, rate: 0 }],
    properties: [{ id: 'p1', name: 'Flat', value: 900000, ltv: 70 }] });
  assert.equal(P.asOf, '2026-12-25'); assert.equal(P.loans.length, 1); assert.equal(P.loans[0].type, 'mortgage');
  assert.deepEqual([P.income, P.incomeGrowthPct, P.cash, P.dbrCap, P.mortRate, P.mortTenure, P.purchaseLtv, P.samaBands], [50000, 2, 700000, 70, 4.8, 22, 85, false]);
  assert.equal(P.cashReturn, 4); assert.equal(F.finImport({ altReturn: 3 }).cashReturn, 3); assert.equal(F.finToRE({ ...P, cashReturn: 3 }, '2026-12-25').altReturn, 3);
  // on 16 Dec that month's instalment is not yet collected: one more month left than the scenario says
  assert.equal(F.finState(P, '2026-12-16').loans[0].left, 29); assert.equal(F.finState(P, '2026-12-25').loans[0].left, 28);
});
