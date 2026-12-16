// The advice (finAssess): the true cost of the cash, the three checks, the verdict; the extra profit. Synthetic figures only.
const test = require('node:test'), assert = require('node:assert/strict');
const { loadFin, near, profile } = require('./helpers.js');
const F = loadFin();
const free = { livingExpenses: 0 };   // (so affordability does not decide, unless a test wants it to)

test('the true cost of the cash: a plain new loan costs its APR; a refinance into dearer money costs more', () => {
  const o = F.finOffers(profile({ ...free, loans: [] }), '2026-12-16'), S = o.state;
  assert.ok(near(o.personal.advice.trueCost, S.rPl, 1e-6)); assert.equal(o.personal.advice.price, 'ok');
  // by hand: the rate that discounts the instalments to the amount
  assert.ok(near(F.finTrueCost(100000, new Array(60).fill(F.rePmt(100000, 7, 60))), 7, 1e-6));
  assert.equal(F.finTrueCost(0, [1, 2]), null);
  const r = F.finOffers(profile(free), '2026-12-16').refis.find((x) => x.name === 'Alpha');
  assert.ok(r.advice.trueCost > r.newApr + 0.5);                        // old debt re-borrowed at a dearer rate, and the fee
  // the extra payments: the new instalment less the old loan's, then the new one alone once the old would have ended
  const A = F.finState(profile(free), '2026-12-16').loans[0], fl = F.finFlows([{ inst: r.inst, n: 60 }], [A]);
  assert.equal(fl.length, 60); assert.ok(near(fl[0], r.inst - A.inst)); assert.ok(near(fl[59], r.inst));
  assert.ok(near(F.finRemProfit(A), F.finSched(A).reduce((a, x) => a + x, 0) - A.bal));
});

test('the extra profit: new profit + fees − the old profit you stop paying', () => {
  for (const d of ['2026-12-16', '2027-06-25', '2029-03-01']) {
    const b = F.finBest(profile(), d);
    assert.ok(near(b.extraProfit, b.profit + b.feesPaid - b.oldProfitSaved));
    assert.ok(near(b.oldProfitSaved, b.personal.refi.reduce((a, l) => a + F.finRemProfit(l), 0)));
  }
  const none = F.finBest(profile({ loans: [] }), '2026-12-16');
  assert.equal(none.feesPaid, 0); assert.equal(none.oldProfitSaved, 0); assert.ok(near(none.extraProfit, none.profit));
  // one refinanced loan at the maximum: the same figure as the plan's step and the offer card
  const d = '2026-12-25', P = profile(), b = F.finBest(P, d), st = F.finScenario(P, [{ loanId: 1, kind: 'refi', date: d, size: 'max' }]).steps[0];
  assert.equal(b.personal.refi.length, 1); assert.ok(near(b.extraProfit, st.extraProfit));
  assert.ok(near(F.finOffers(P, d).refis[0].extraProfit, st.extraProfit));
  assert.ok(near(st.advice.trueCost, F.finOffers(P, d).refis[0].advice.trueCost));
});

test('the price check: near a plain loan = reasonable, further = costly, far or fee-heavy = unreasonable', () => {
  const P = F.finMerge(profile(free)), S = F.finState(P, '2026-12-16'), ref = S.rPl;
  const at = (gap, extra) => { const n = 60, inst = F.rePmt(100000, ref + gap, n); return F.finAssess({ ...P, ...(extra || {}) }, S, { cash: 100000, fees: 0, flows: new Array(n).fill(inst), instAfter: S.inst }); };
  assert.deepEqual([at(0).price, at(1.4).price, at(1.6).price, at(4.9).price, at(5.1).price], ['ok', 'ok', 'costly', 'costly', 'bad']);
  assert.deepEqual([at(0).verdict, at(1.6).verdict, at(5.1).verdict], ['take', 'costly', 'no']);
  assert.equal(at(1.6, { adviceNear: 2 }).price, 'ok'); assert.equal(at(4, { adviceFar: 3 }).price, 'bad');
  assert.match(at(5.1).reasons[0], /points above a plain new loan/);
  // the cash under three times the fees
  const fee = (cash, fees) => F.finAssess(P, S, { cash, fees, flows: new Array(60).fill(F.rePmt(cash, ref, 60)), instAfter: S.inst });
  assert.equal(fee(29000, 10000).price, 'bad'); assert.equal(fee(31000, 10000).price, 'ok'); assert.match(fee(29000, 10000).reasons[0], /less than 3 times the fees/);
  assert.equal(F.finAssess(P, S, { cash: 0, fees: 0, flows: [], instAfter: S.inst }), null);
});

test('the affordability check: what is left after living costs and every instalment', () => {
  const mk = (living) => { const P = F.finMerge(profile({ livingExpenses: living })), S = F.finState(P, '2026-12-16'); return F.finAssess(P, S, { cash: 100000, fees: 0, flows: new Array(60).fill(F.rePmt(100000, S.rPl, 60)), instAfter: 20000 }); };
  // income 40,000, instalments 20,000 after: left = 20,000 − living
  assert.deepEqual([mk(12000).afford, mk(12001).afford, mk(16000).afford, mk(16001).afford, mk(25000).afford], ['ok', 'costly', 'costly', 'bad', 'bad']);
  assert.deepEqual([mk(12000).verdict, mk(14000).verdict, mk(17000).verdict], ['take', 'costly', 'no']);
  assert.ok(near(mk(14000).left, 6000)); assert.ok(near(mk(14000).leftPct, 15));
  assert.match(mk(14000).reasons[1], /tight/); assert.match(mk(25000).reasons[1], /does not fit/); assert.match(mk(17000).reasons[1], /Too heavy/);
});

test('worth it for its purpose, and the verdict is the worst of the checks', () => {
  const P0 = profile({ ...free, loans: [] });
  const cost = F.finOffers(P0, '2026-12-16').personal.advice.trueCost;
  const hi = F.finOffers({ ...P0, useReturn: cost + 2 }, '2026-12-16').personal.advice, lo = F.finOffers({ ...P0, useReturn: cost - 2 }, '2026-12-16').personal.advice;
  assert.equal(F.finOffers(P0, '2026-12-16').personal.advice.worth, null);
  assert.equal(hi.worth, true); assert.equal(lo.worth, false);
  assert.match(hi.reasons[2], /worth it/); assert.match(lo.reasons[2], /not worth it/);
  assert.match(F.finOffers(P0, '2026-12-16').personal.advice.reasons[2], /pays only if the money earns or saves more than/);
  // (two loans at the limit leave 35% of income, so only the purpose decides here)
  assert.equal(hi.verdict, 'take'); assert.equal(lo.verdict, 'costly');
  // the best mix, the planner and the plan carry the advice too; the timeline rows its verdict
  const b = F.finBest(profile(), '2027-06-25'); assert.ok(['take', 'costly', 'no'].includes(b.advice.verdict)); assert.equal(b.advice.verdict, 'no'); assert.equal(b.advice.afford, 'bad');
  assert.ok(F.finPlan(profile(), 300000, '2027-08-01', '2026-12-16').best.advice.trueCost > 0);
  const sc = F.finScenario(profile(free), [{ loanId: 1, kind: 'refi', date: '2026-12-25', size: 'max' }, { loanId: 2, kind: 'refi', date: '2027-06-25', size: 'max' }]);
  assert.ok(sc.steps.every((x) => x.advice)); assert.ok(sc.advice && sc.advice.trueCost > 0);
  const rank = { take: 0, costly: 1, no: 2 }; assert.equal(rank[sc.advice.verdict], Math.max(...sc.steps.map((x) => rank[x.advice.verdict])));
  assert.ok(F.finTimeline(profile(), '2026-12-16', 12).every((r) => r.verdict === null || ['take', 'costly', 'no'].includes(r.verdict)));
});
