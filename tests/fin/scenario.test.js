// Your own plan (finScenario): actions carried out in date order through the bank's tests. Synthetic figures only.
const test = require('node:test'), assert = require('node:assert/strict');
const { loadFin, near, profile } = require('./helpers.js');
const F = loadFin();
const loan = (S, name) => S.loans.find((l) => l.name === name);

test('a refinance on a date: cash = the new loan less the settlement cost that day; max, same and your own instalment', () => {
  const P = profile(), d = '2026-12-25', S = F.finState(P, d), A = loan(S, 'Alpha'), offer = F.finOffers(P, d).refis.find((r) => r.name === 'Alpha');
  const mx = F.finScenario(P, [{ loanId: 1, kind: 'refi', date: d, size: 'max' }]).steps[0];
  assert.ok(mx.ok); assert.ok(near(mx.cash, mx.amount - mx.payoff)); assert.ok(near(mx.payoff, A.settleCost));
  assert.ok(near(mx.amount, offer.amount)); assert.ok(near(mx.cash, offer.cash)); assert.ok(near(mx.instNew, offer.inst));
  const same = F.finScenario(P, [{ loanId: 1, kind: 'refi', date: d, size: 'same' }]).steps[0];
  assert.ok(same.ok); assert.ok(near(same.instNew, A.inst)); assert.ok(near(same.cash, offer.cashSameInst)); assert.ok(same.cash < mx.cash);
  const own = F.finScenario(P, [{ loanId: 1, kind: 'refi', date: d, size: 11000 }]).steps[0];
  assert.ok(near(own.instNew, 11000)); assert.ok(own.cash > same.cash && own.cash < mx.cash);
  // an instalment outside the range is kept inside it
  assert.ok(near(F.finScenario(P, [{ loanId: 1, kind: 'refi', date: d, size: 999999 }]).steps[0].instNew, mx.instNew));
  assert.ok(near(F.finScenario(P, [{ loanId: 1, kind: 'refi', date: d, size: 1 }]).steps[0].cash, 0, 1e-6));
  // the new loan: five years from that day, first instalment on the next collection day
  assert.equal(mx.endDate, '2031-12-25');
  // too young: refused, with the first date it may be done
  const young = F.finScenario(P, [{ loanId: 2, kind: 'refi', date: '2027-03-25', size: 'max' }]).steps[0];
  assert.equal(young.ok, false); assert.match(young.why, /12 months/); assert.equal(young.firstDate, '2027-06-25');
  assert.ok(F.finScenario(P, [{ loanId: 2, kind: 'refi', date: '2027-06-25', size: 'max' }]).steps[0].ok);
  assert.equal(F.finFirstUnified(P, '2026-12-16'), '2027-06-25');
});

test('order matters: each step sees what the earlier ones left; a refinanced loan waits 12 months again', () => {
  const P = profile(), acts = [{ loanId: 2, kind: 'refi', date: '2027-06-25', size: 'max' }, { loanId: 1, kind: 'refi', date: '2026-12-25', size: 'max' }];
  const r = F.finScenario(P, acts);
  assert.equal(r.steps.map((s) => s.name).join(), 'Alpha,Beta');                     // by date, not as listed
  // Alpha took the free room in December, so Beta's refinance in June keeps its own instalment only
  const alone = F.finScenario(P, [acts[0]]).steps[0];
  assert.ok(r.steps[1].ok && r.steps[1].instNew < alone.instNew - 1); assert.ok(r.steps[1].cash < alone.cash);
  assert.ok(near(r.cashIn, r.steps[0].cash + r.steps[1].cash)); assert.equal(r.cashOut, 0);
  // the old loans are gone from that day and the new ones run in their place
  const S = F.finState(r.profile, '2027-06-25');
  assert.ok(!loan(S, 'Alpha').running && !loan(S, 'Beta').running); assert.equal(S.personalCount, 2);
  assert.ok(near(S.inst, r.steps[1].instAfter));
  // the new loan may not be refinanced again before it is 12 months old
  const again = F.finScenario(r.profile, [{ loanId: r.steps[0].newId, kind: 'refi', date: '2027-06-25', size: 'max' }]).steps[0];
  assert.equal(again.ok, false); assert.equal(again.firstDate, '2027-12-25');
  // acting twice on one loan: the second is refused
  const twice = F.finScenario(P, [{ loanId: 1, kind: 'refi', date: '2026-12-25' }, { loanId: 1, kind: 'settle', date: '2027-02-25' }]);
  assert.equal(twice.steps[1].ok, false); assert.match(twice.steps[1].why, /already cleared/);
});

test('settling from cash and a new loan in the plan; every rule holds after every step', () => {
  const P = profile(), d = '2026-12-25';
  const r = F.finScenario(P, [{ loanId: 2, kind: 'settle', date: d }, { kind: 'new', date: d, size: 'max' }, { loanId: 1, kind: 'refi', date: '2027-01-25', size: 'max' }]);
  const [s, n, f] = r.steps;
  assert.ok(s.ok && near(s.cash, -loan(F.finState(P, d), 'Beta').settleCost)); assert.ok(near(r.cashOut, -s.cash));
  assert.ok(n.ok && n.cash > 0);                                                        // the slot Beta freed
  assert.equal(F.finScenario(P, [{ kind: 'new', date: d }]).steps[0].ok, false);        // without it: two loans already running
  assert.ok(near(r.net, r.cashIn - r.cashOut));
  for (const st of r.steps.filter((x) => x.ok)) {
    const S = F.finState(r.profile, st.date);
    assert.ok(st.instAfter <= S.income * S.capPct / 100 + 1e-6);
    assert.ok(S.loans.filter((l) => l.running && l.type !== 'mortgage').every((l) => l.inst <= S.perLoanInst + 1e-6 || !l.id.toString().startsWith('plan')));
  }
  assert.ok(F.finState(r.profile, '2027-01-25').personalCount <= 2);
  assert.ok(f.ok);
});

test('an empty plan changes nothing; all on one date never beats the tool\'s best for that date', () => {
  const P = profile(), e = F.finScenario(P, []);
  assert.equal(e.steps.length, 0); assert.equal(e.net, 0);
  for (const d of ['2026-12-16', '2027-09-25', '2029-06-25']) assert.ok(near(F.finBest(e.profile, d).total, F.finBest(P, d).total));
  for (const d of ['2027-06-25', '2027-12-10', '2028-05-25']) {
    const S = F.finState(P, d), acts = S.loans.filter((l) => l.running && l.refiOk).map((l) => ({ loanId: l.id, kind: 'refi', date: d, size: 'max' }));
    const r = F.finScenario(P, acts), best = F.finBest(P, d).cashOnly.cash;
    assert.ok(r.steps.every((s) => s.ok)); assert.ok(r.net <= best + 1, `${r.net} vs ${best}`); assert.ok(r.net >= best - 1);   // two loans, two top-ups: the same budget
  }
});
