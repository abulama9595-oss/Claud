// Borrowing-power engine (finance.html): what can I borrow on any date? A pure, synchronous, DAY-based model — no DOM.
// Loaded as a classic <script> AFTER re2-engine.js, whose primitives it reuses so both tools apply the same rules:
// reSamaCap, rePmt, rePrincipalFor, reFlatToApr, reSettleCost, reSettleAdvice. Tests: tests/fin/ (synthetic figures only).
//
// THE MODEL
//   profile = { ...FIN_BASE, ...yours }. Its loans are stated AS OF profile.asOf ("YYYY-MM-DD", after any collection that day).
//   Dates are "YYYY-MM-DD" strings (no time zones: all arithmetic on calendar days).
//   The collection day (profile.collectionDay, 25; a loan may carry its own): every instalment is collected on that day of
//   each month (the month's last day when it is shorter). On a date D a loan has paid every collection in (asOf, D] — so its
//   balance, months left, age and settlement cost change ON the collection day, not on the 1st. D before asOf walks back.
//   Early settlement on D = balance + the profit accrued since the last collection (pro rata by days) + the fee (the next
//   settleFeeMonths months' profit on the declining balance — reSettleCost).
//   Income on D: profile.income at asOf; the latest incomeChanges[{ from: "YYYY-MM", income }] in force replaces it; it then
//   grows incomeGrowthPct % on each 1st of growthMonth after that.
//   The bank's tests on D (the real-estate tool's, same defaults):
//     total instalments ≤ capPct % of income — SAMA's bands (reSamaCap: ≤ 15,000 → 55 %, 65 % with housing support; < 25,000
//     → 65 %; else the bank's dbrCap) when samaBands, else dbrCap;
//     a personal loan's instalment ≤ perLoanCap % of income, its amount ≤ plCap, at most maxPersonalLoans running, plTenure years;
//     mortgage instalments ≤ mortgageCap % of income; a mortgage ≤ LTV × the property's value less what is secured on it;
//     an old personal loan may be refinanced (top-up by its bank / buy-out by another) once refiMinMonths old, unless canRefi
//     is false; the new loan clears it at its settlement cost. Mortgages are never refinanced.
//   finOffers(profile, D): the new personal loan(s), each refinance, the mortgage — each with the rule that limits it.
//   finBest(profile, D): the mix that puts the most cash in your hand (every subset of refinanceable loans + new loans in the
//   free slots, within every test), then the mortgage on the room left — or the mortgage first, whichever borrows more in
//   total: total borrowing, cash in hand, what only replaces old loans, the debt and instalments after, the profit it costs.
//   finTimeline(profile, from, months): finBest after every event (a collection, a 1st of the month) — where it jumps and why.
//   finPlan(profile, amount, byDate): the earliest date the cash is available, and the cheapest mix on byDate.

const FIN_BASE = {
  name: "", asOf: null, collectionDay: 25,
  income: 30000, incomeGrowthPct: 0, growthMonth: 1, incomeChanges: [], redf: false,
  // the advice (finAssess): the true cost of the cash against a plain new loan's APR — within adviceNear points = reasonable,
  // beyond adviceFar (or cash under adviceFeeTimes × the fees) = unreasonable; what is left of your income after living costs
  // and every instalment — adviceLeftOk % = comfortable, under adviceLeftMin % = unreasonable; useReturn = what the money will
  // earn or save a year (%), null = not given
  adviceNear: 1.5, adviceFar: 5, adviceFeeTimes: 3, adviceLeftOk: 20, adviceLeftMin: 10, useReturn: null,
  cash: 0, livingExpenses: 0, cashReturn: 4,           // what your cash earns a year (the settle-or-keep advice compares with it)
  // the bank's rules (SAMA's values / the real-estate tool's defaults)
  samaBands: true, dbrCap: 65, perLoanCap: 33, mortgageCap: 55, plCap: 3000000, maxPersonalLoans: 2,
  refiMinMonths: 12, settleFeeMonths: 3,
  rateQuote: "flat", plRate: 4.5, plTenure: 5, mortRate: 5, mortTenure: 20,
  // loans as of asOf: { id, name, type: "personal" | "mortgage", balance, installment, monthsLeft, rate (APR %), ageMonths,
  //   canRefi, canSettle, securedOn (property id), collectionDay, asOf (its own date, e.g. a planned loan), settleDate (what-if) }
  loans: [],
  // properties you own: { id, name, value, ltv %, canMortgage }; a home you would buy: purchasePrice × purchaseLtv %
  properties: [], purchasePrice: 0, purchaseLtv: 90,
};

/* ---------- dates (calendar days, "YYYY-MM-DD") ---------- */
const finPad = (n) => String(n).padStart(2, "0");
const finParse = (s) => { const m = /^(\d{4})-(\d{1,2})(?:-(\d{1,2}))?$/.exec(String(s || "").trim()); return m ? { y: +m[1], m: +m[2], d: m[3] ? +m[3] : 1 } : null; };
const finFmt = (o) => `${o.y}-${finPad(o.m)}-${finPad(o.d)}`;
const finDays = (s) => { const o = typeof s === "string" ? finParse(s) : s; return Math.round(Date.UTC(o.y, o.m - 1, o.d) / 86400000); };
const finFromDays = (n) => { const d = new Date(n * 86400000); return finFmt({ y: d.getUTCFullYear(), m: d.getUTCMonth() + 1, d: d.getUTCDate() }); };
const finAddDays = (s, n) => finFromDays(finDays(s) + n);
const finMonthLen = (y, m) => new Date(Date.UTC(y, m, 0)).getUTCDate();
const finAddMonths = (s, n) => { const o = finParse(s), k = o.y * 12 + (o.m - 1) + n, y = Math.floor(k / 12), m = k % 12 + 1; return finFmt({ y, m, d: Math.min(o.d, finMonthLen(y, m)) }); };
const finToday = () => { const d = new Date(); return finFmt({ y: d.getFullYear(), m: d.getMonth() + 1, d: d.getDate() }); };
// the collection date of a month, and the collections in (a, b]
const finColOf = (y, m, cd) => finFmt({ y, m, d: Math.min(Math.max(1, Math.round(cd)), finMonthLen(y, m)) });
function finCols(a, b, cd) {
  const out = []; if (finDays(b) <= finDays(a)) return out;
  const A = finParse(a), B = finParse(b);
  for (let k = A.y * 12 + A.m - 1; k <= B.y * 12 + B.m - 1; k++) { const c = finColOf(Math.floor(k / 12), k % 12 + 1, cd); if (finDays(c) > finDays(a) && finDays(c) <= finDays(b)) out.push(c); }
  return out;
}
const finLastCol = (D, cd) => { const o = finParse(D), c = finColOf(o.y, o.m, cd); return finDays(c) <= finDays(D) ? c : (() => { const k = o.y * 12 + o.m - 2; return finColOf(Math.floor(k / 12), k % 12 + 1, cd); })(); };
const finNextCol = (D, cd) => { const o = finParse(D), c = finColOf(o.y, o.m, cd); return finDays(c) > finDays(D) ? c : (() => { const k = o.y * 12 + o.m; return finColOf(Math.floor(k / 12), k % 12 + 1, cd); })(); };

function finMerge(profile) {
  const P = { ...FIN_BASE, ...(profile || {}) };
  P.asOf = finParse(P.asOf) ? finFmt(finParse(P.asOf)) : finToday();
  P.loans = (Array.isArray(P.loans) ? P.loans : []).map((l, i) => ({ id: l.id == null ? `l${i + 1}` : l.id, name: l.name || `Loan ${i + 1}`, type: l.type === "mortgage" ? "mortgage" : "personal", canRefi: l.canRefi !== false, canSettle: l.canSettle !== false, ...l, balance: +l.balance || 0, installment: +l.installment || 0, monthsLeft: Math.max(0, Math.round(+l.monthsLeft || 0)), rate: +l.rate || 0 }));
  P.properties = (Array.isArray(P.properties) ? P.properties : []).map((x, i) => ({ id: x.id == null ? `p${i + 1}` : x.id, name: x.name || `Property ${i + 1}`, ltv: 70, canMortgage: true, ...x, value: +x.value || 0 }));
  P.incomeChanges = (Array.isArray(P.incomeChanges) ? P.incomeChanges : []).filter((c) => finParse(c.from) && +c.income > 0).map((c) => ({ from: finFmt({ ...finParse(c.from), d: 1 }), income: +c.income })).sort((a, b) => finDays(a.from) - finDays(b.from));
  return P;
}

/* ---------- your income on a date ---------- */
function finIncomeAt(profile, D) {
  const P = profile.__m ? profile : finMerge(profile);
  let from = P.asOf, inc = +P.income || 0;
  for (const c of P.incomeChanges) if (finDays(c.from) <= finDays(D) && finDays(c.from) > finDays(P.asOf)) { from = c.from; inc = c.income; }
  const g = (+P.incomeGrowthPct || 0) / 100; if (!g || finDays(D) <= finDays(from)) return inc;
  // each 1st of growthMonth in (from, D]
  const a = finParse(from), b = finParse(D), gm = Math.min(12, Math.max(1, Math.round(P.growthMonth || 1)));
  let n = 0; for (let y = a.y; y <= b.y; y++) { const d = finDays({ y, m: gm, d: 1 }); if (d > finDays(from) && d <= finDays(D)) n++; }
  return inc * Math.pow(1 + g, n);
}

/* ---------- one loan on a date (the collection-day rule) ---------- */
function finLoanAt(l, P, D) {
  const base = finParse(l.asOf) ? finFmt(finParse(l.asOf)) : P.asOf, cd = l.collectionDay || P.collectionDay || 25, r = l.rate / 1200;
  const left0 = Math.max(1, Math.round(l.monthsLeft)), inst = Math.max(l.installment, rePmt(l.balance, l.rate, left0));
  let b = l.balance, left = left0, age = l.ageMonths == null ? null : +l.ageMonths, endDate = null, paid = 0;
  const out = (extra) => ({ id: l.id, name: l.name, type: l.type, rate: l.rate, inst, canRefi: l.canRefi !== false, canSettle: l.canSettle !== false, securedOn: l.securedOn == null ? null : l.securedOn, ...extra });
  if (l.startDate && finDays(D) < finDays(l.startDate)) return out({ bal: 0, left: 0, age: 0, running: false, notYet: true, settleCost: 0, fee: 0, accrued: 0, endDate: null });
  const settled = l.settleDate && finDays(D) >= finDays(l.settleDate);
  if (finDays(D) >= finDays(base)) {
    for (const c of finCols(base, settled ? finAddDays(l.settleDate, -1) : D, cd)) { if (b <= 0.5) break; const i = b * r, pay = Math.min(b + i, inst); b -= pay - i; left--; paid++; if (age != null) age++; if (b <= 0.5) { b = 0; endDate = c; } }
  } else {
    for (const c of finCols(D, base, cd)) { b = (b + inst) / (1 + r); left++; paid--; if (age != null) age = Math.max(0, age - 1); }
  }
  if (settled && b > 0.5) return out({ bal: 0, left: 0, age, running: false, settled: true, settledOn: l.settleDate, settleCost: 0, fee: 0, accrued: 0, endDate: l.settleDate });
  if (b <= 0.5) return out({ bal: 0, left: 0, age, running: false, ended: true, settleCost: 0, fee: 0, accrued: 0, endDate });
  // the profit accrued since the last collection, and the settlement cost today
  const last = finLastCol(D, cd), next = finNextCol(D, cd), span = Math.max(1, finDays(next) - finDays(last));
  const accrued = b * r * Math.min(1, Math.max(0, (finDays(D) - Math.max(finDays(last), finDays(base))) / span));
  const cost = reSettleCost(b, l.rate, inst, left, Math.max(0, P.settleFeeMonths)), fee = cost - b;
  // when it ends: the collection that clears it
  let bb = b, n = 0; while (bb > 0.5 && n < 1200) { const i = bb * r; bb -= Math.min(bb + i, inst) - i; n++; }
  const o = finParse(next), k = o.y * 12 + o.m - 1 + (n - 1);
  const minAge = P.refiMinMonths == null ? 12 : P.refiMinMonths, ageOk = age == null || age >= minAge;
  const refiFrom = ageOk ? null : (() => { const kk = o.y * 12 + o.m - 1 + (minAge - age - 1); return finColOf(Math.floor(kk / 12), kk % 12 + 1, cd); })();
  return out({ bal: b, left: n, age, running: true, paid, accrued, fee, settleCost: cost + accrued, endDate: finColOf(Math.floor(k / 12), k % 12 + 1, cd), lastCol: last, nextCol: next,
    refiOk: l.type !== "mortgage" && l.canRefi !== false && ageOk, refiFrom: l.type !== "mortgage" && l.canRefi !== false ? refiFrom : null });
}

/* ---------- the bank's tests on a date ---------- */
function finState(profile, D) {
  const P = profile.__m ? profile : finMerge(profile);
  const income = finIncomeAt(P, D), capPct = P.samaBands ? reSamaCap(income, P.dbrCap, !!P.redf) : P.dbrCap;
  const loans = P.loans.filter((l) => l.balance > 0 && l.installment > 0).map((l) => finLoanAt(l, P, D)), run = loans.filter((l) => l.running);
  const inst = run.reduce((a, l) => a + l.inst, 0), mortInst = run.reduce((a, l) => a + (l.type === "mortgage" ? l.inst : 0), 0);
  const personal = run.filter((l) => l.type !== "mortgage");
  const nPl = Math.max(1, Math.round(P.plTenure * 12)), rPl = P.rateQuote === "flat" ? reFlatToApr(P.plRate, nPl) : P.plRate;
  const nM = Math.max(1, Math.round(P.mortTenure * 12)), rM = P.rateQuote === "flat" ? reFlatToApr(P.mortRate, nM) : P.mortRate;
  const totalRoom = Math.max(0, income * capPct / 100 - inst);
  const perLoanInst = Math.min(income * P.perLoanCap / 100, rePmt(P.plCap, rPl, nPl));
  const mortRoom = Math.max(0, Math.min(totalRoom, income * P.mortgageCap / 100 - mortInst));
  const props = P.properties.filter((x) => x.canMortgage !== false && x.value > 0).map((x) => { const secured = run.reduce((a, l) => a + (l.securedOn != null && String(l.securedOn) === String(x.id) ? l.bal : 0), 0); return { id: x.id, name: x.name, value: x.value, ltv: x.ltv, secured, ltvRoom: Math.max(0, x.value * x.ltv / 100 - secured) }; });
  return { date: D, income, capPct, loans, inst, instPct: income > 0 ? inst / income * 100 : 0, mortInst, personalCount: personal.length, slots: P.maxPersonalLoans - personal.length,
    totalRoom, perLoanInst, mortRoom, debt: run.reduce((a, l) => a + l.bal, 0), nPl, rPl, nM, rM, props,
    purchaseRoom: Math.max(0, (+P.purchasePrice || 0) * (+P.purchaseLtv || 0) / 100), P };
}

/* ---------- THE ADVICE: is this borrowing reasonable? ---------- */
// the profit still to pay on a running loan, and its payments month by month
function finSched(l) { const out = []; let b = l.bal; const r = l.rate / 1200; for (let k = 0; k < 1200 && b > 0.5; k++) { const i = b * r, pay = Math.min(b + i, l.inst); out.push(pay); b -= pay - i; } return out; }
const finRemProfit = (l) => finSched(l).reduce((a, x) => a + x, 0) - l.bal;
// the EXTRA you pay each month because of it: the new instalments (each { inst, n }) less the old loans' payments you no longer make
function finFlows(parts, oldLoans) {
  const olds = (oldLoans || []).map(finSched), N = Math.max(0, ...parts.map((x) => x.n), ...olds.map((o) => o.length)), out = [];
  for (let k = 1; k <= N; k++) out.push(parts.reduce((a, x) => a + (k <= x.n ? x.inst : 0), 0) - olds.reduce((a, o) => a + (k <= o.length ? o[k - 1] : 0), 0));
  return out;
}
// the true cost of the cash: the yearly rate (APR, monthly × 12) at which those extra payments are worth the cash received
function finTrueCost(cash, flows) {
  if (!(cash > 1) || !flows || !flows.length) return null;
  const pv = (r) => flows.reduce((a, c, k) => a + c / Math.pow(1 + r, k + 1), 0);
  let lo = -0.02, hi = 1;
  if (pv(lo) < cash) return lo * 1200; if (pv(hi) > cash) return hi * 1200;
  for (let i = 0; i < 80; i++) { const mid = (lo + hi) / 2; if (pv(mid) > cash) lo = mid; else hi = mid; }
  return (lo + hi) / 2 * 1200;
}
// three checks and one verdict. o = { cash, fees, flows, instAfter, ref (the APR of a plain new loan of that kind) }
//   price: the true cost against ref — "ok" within adviceNear points, "costly" up to adviceFar, "bad" beyond, or when the cash is
//   under adviceFeeTimes × the fees; afford: income − living costs − every instalment after it, as % of income — "ok" from
//   adviceLeftOk, "costly" from adviceLeftMin, "bad" under; worth (when useReturn is given): does the use earn more than it costs?
//   verdict = the worst: "take" · "costly" · "no". reasons[] say which check decided, in words.
function finAssess(P, S, o) {
  if (!(o.cash > 1)) return null;
  const pc = (x) => `${x.toFixed(1)}%`, n0 = (x) => Math.round(x).toLocaleString("en-US");
  const ref = o.ref == null ? S.rPl : o.ref, trueCost = finTrueCost(o.cash, o.flows), gap = trueCost == null ? 0 : trueCost - ref;
  const feeHeavy = o.fees > 1 && o.cash < P.adviceFeeTimes * o.fees;
  const price = gap > P.adviceFar || feeHeavy ? "bad" : gap > P.adviceNear ? "costly" : "ok";
  const left = S.income - (+P.livingExpenses || 0) - o.instAfter, leftPct = S.income > 0 ? left / S.income * 100 : 0;
  const afford = leftPct < P.adviceLeftMin ? "bad" : leftPct < P.adviceLeftOk ? "costly" : "ok";
  const use = P.useReturn == null || P.useReturn === "" || isNaN(+P.useReturn) ? null : +P.useReturn, worth = use == null || trueCost == null ? null : use >= trueCost;
  const verdict = price === "bad" || afford === "bad" ? "no" : price === "costly" || afford === "costly" || worth === false ? "costly" : "take";
  const reasons = [];
  if (trueCost != null) reasons.push(price === "ok" ? `The cash costs ${pc(trueCost)} a year — in line with a plain new loan (${pc(ref)}).` : feeHeavy && gap <= P.adviceFar ? `The cash (${n0(o.cash)}) is less than ${P.adviceFeeTimes} times the fees (${n0(o.fees)}) — too little for what it costs to get.` : `The cash really costs ${pc(trueCost)} a year, ${gap.toFixed(1)} points above a plain new loan (${pc(ref)}): you re-borrow old debt at the new rate and restart its term to release it.`);
  reasons.push(afford === "ok" ? `After living costs and every instalment ${n0(left)} a month is left (${leftPct.toFixed(0)}% of income).` : afford === "costly" ? `It is tight: only ${n0(left)} a month is left after living costs and instalments (${leftPct.toFixed(0)}% of income).` : left < 0 ? `It does not fit: living costs and instalments exceed your income by ${n0(-left)} a month.` : `Too heavy: only ${n0(left)} a month is left after living costs and instalments (${leftPct.toFixed(0)}% of income), whatever the bank allows.`);
  if (worth != null) reasons.push(worth ? `The use earns ${pc(use)} a year, more than the cash costs — worth it.` : `The use earns ${pc(use)} a year, less than the ${pc(trueCost)} the cash costs — not worth it for that purpose.`);
  else if (trueCost != null) reasons.push(`It pays only if the money earns or saves more than ${pc(trueCost)} a year.`);
  return { verdict, trueCost, ref, gap, price, afford, left, leftPct, worth, feeHeavy, reasons };
}

// instalment room `room` over `units` loans, each at most capInst → the amounts
function finSplit(room, units, S) {
  const amounts = []; let left = Math.max(0, room);
  for (let u = 0; u < units && left > 1; u++) { const i = Math.min(left, S.perLoanInst); amounts.push({ inst: i, amount: Math.min(rePrincipalFor(i, S.rPl, S.nPl), S.P.plCap) }); left -= i; }
  return amounts;
}

/* ---------- what is on offer on a date ---------- */
function finOffers(profile, D, st) {
  const S = st || finState(profile, D), P = S.P, out = { state: S };
  // a new personal loan (or two) in the free slots
  const units = Math.max(0, Math.min(2, S.slots)), room = Math.min(S.totalRoom, units * S.perLoanInst), parts = finSplit(room, units, S);
  const amount = parts.reduce((a, x) => a + x.amount, 0);
  out.personal = { amount, inst: parts.reduce((a, x) => a + x.inst, 0), parts, units,
    advice: finAssess(P, S, { cash: amount, fees: 0, flows: finFlows(parts.map((x) => ({ inst: x.inst, n: S.nPl })), []), instAfter: S.inst + parts.reduce((a, x) => a + x.inst, 0) }),
    limitedBy: units < 1 ? `${P.maxPersonalLoans} personal loans already running` : S.totalRoom < 1 ? `your instalments already use the ${S.capPct}% limit` : S.totalRoom < units * S.perLoanInst - 1 ? `what is left of the ${S.capPct}% limit on all instalments` : S.perLoanInst < S.income * P.perLoanCap / 100 - 1 ? `the bank's ceiling of ${Math.round(P.plCap).toLocaleString("en-US")} per loan` : `${P.perLoanCap}% of income per personal loan${units > 1 ? " (two loans)" : ""}` };
  // each old personal loan refinanced on its own: its instalment may rise into the free room, up to the per-loan limit
  out.refis = S.loans.filter((l) => l.running && l.type !== "mortgage").map((l) => {
    if (!l.refiOk) return { id: l.id, name: l.name, ok: false, why: l.canRefi === false ? "marked: may not be refinanced" : `not yet ${P.refiMinMonths} months old`, from: l.refiFrom };
    const inst = Math.min(S.perLoanInst, l.inst + S.totalRoom), newAmount = Math.min(rePrincipalFor(inst, S.rPl, S.nPl), P.plCap), cash = newAmount - l.settleCost;
    const same = Math.min(rePrincipalFor(Math.min(l.inst, S.perLoanInst), S.rPl, S.nPl), P.plCap) - l.settleCost;
    return { id: l.id, name: l.name, ok: cash > 1, why: cash > 1 ? "" : "the largest new loan would not clear it", amount: newAmount, payoff: l.settleCost, fee: l.fee + l.accrued, cash, inst, oldInst: l.inst, cashSameInst: same, dearer: S.rPl > l.rate + 1e-9, newApr: S.rPl, oldApr: l.rate,
      extraProfit: inst * S.nPl - newAmount + l.fee + l.accrued - finRemProfit(l),
      advice: cash > 1 ? finAssess(P, S, { cash, fees: l.fee + l.accrued, flows: finFlows([{ inst, n: S.nPl }], [l]), instAfter: S.inst - l.inst + inst }) : null };
  });
  // a mortgage: what your instalment room carries, and what each property (or the home you would buy) allows
  const carry = rePrincipalFor(S.mortRoom, S.rM, S.nM), collateral = S.props.reduce((a, x) => a + x.ltvRoom, 0) + S.purchaseRoom;
  out.mortgage = { carry, collateral, amount: Math.min(carry, collateral), inst: S.mortRoom, props: S.props.map((x) => ({ ...x, max: Math.min(x.ltvRoom, carry) })), purchase: S.purchaseRoom > 0 ? { price: P.purchasePrice, ltvRoom: S.purchaseRoom, max: Math.min(S.purchaseRoom, carry) } : null,
    limitedBy: S.mortRoom < 1 ? (S.totalRoom < 1 ? `your instalments already use the ${S.capPct}% limit` : `your mortgage instalments already use the ${P.mortgageCap}% limit`) : collateral < carry ? (collateral > 0 ? "the loan-to-value of the property" : "no property to mortgage — enter one you own or would buy") : S.mortRoom < S.income * P.mortgageCap / 100 - S.mortInst - 1 ? `what is left of the ${S.capPct}% limit on all instalments` : `${P.mortgageCap}% of income for mortgage instalments` };
  return out;
}

// the best personal-loan mix with `reserve` of the instalment room kept back: every subset of refinanceable loans + new loans
function finBestPersonal(S, reserve) {
  const P = S.P, el = S.loans.filter((l) => l.running && l.refiOk).slice(0, 10), count = S.personalCount;
  let best = null;
  for (let mask = 0; mask < (1 << el.length); mask++) {
    const T = el.filter((_, k) => mask & (1 << k));
    const units = Math.max(0, Math.min(T.length + 2, P.maxPersonalLoans - (count - T.length)));
    if (units < 1) continue;
    const freed = T.reduce((a, l) => a + l.inst, 0), payoff = T.reduce((a, l) => a + l.settleCost, 0);
    const room = Math.min(Math.max(0, S.totalRoom - (reserve || 0)) + freed, units * S.perLoanInst), parts = finSplit(room, units, S);
    const amount = parts.reduce((a, x) => a + x.amount, 0), cash = amount - payoff;
    if (amount < 1 || cash < -0.5 || (T.length && amount < payoff + 1)) continue;
    const c = { refi: T, parts, amount, payoff, cash, inst: parts.reduce((a, x) => a + x.inst, 0), freed };
    if (!best || c.cash > best.cash + 1 || (Math.abs(c.cash - best.cash) <= 1 && c.refi.length < best.refi.length)) best = c;
  }
  return best || { refi: [], parts: [], amount: 0, payoff: 0, cash: 0, inst: 0, freed: 0 };
}

/* ---------- the most you can borrow on a date ---------- */
function finBest(profile, D, st) {
  const S = st || finState(profile, D), P = S.P;
  const collOwn = S.props.reduce((a, x) => a + x.ltvRoom, 0), coll = collOwn + S.purchaseRoom;
  const mortFor = (room) => { const carry = rePrincipalFor(Math.max(0, room), S.rM, S.nM), amount = Math.min(carry, coll); return { amount, inst: amount > 1 ? rePmt(amount, S.rM, S.nM) : 0, own: Math.min(amount, collOwn), purchase: Math.max(0, amount - Math.min(amount, collOwn)) }; };
  // A · personal loans first, the mortgage on the room left; B · the mortgage first
  const pA = finBestPersonal(S, 0), mA = mortFor(Math.min(S.totalRoom + pA.freed - pA.inst, S.income * P.mortgageCap / 100 - S.mortInst));
  const mB = mortFor(S.mortRoom), pB = finBestPersonal(S, mB.inst);
  const tot = (p, m) => p.amount + m.amount, cashOf = (p, m) => p.cash + m.own;
  const useB = tot(pB, mB) > tot(pA, mA) + 1, p = useB ? pB : pA, m = useB ? mB : mA;
  const profitOf = (amount, r, n) => amount > 1 ? rePmt(amount, r, n) * n - amount : 0;
  const keptDebt = S.loans.reduce((a, l) => a + (l.running && !p.refi.includes(l) ? l.bal : 0), 0);
  const instAfter = S.inst - p.freed + p.inst + m.inst;
  const profit = p.parts.reduce((a, x) => a + profitOf(x.amount, S.rPl, S.nPl), 0) + profitOf(m.amount, S.rM, S.nM);
  const feesPaid = p.refi.reduce((a, l) => a + l.fee + l.accrued, 0), oldProfitSaved = p.refi.reduce((a, l) => a + finRemProfit(l), 0);
  return {
    date: D, state: S, order: useB ? "mortgageFirst" : "personalFirst", personal: p, mortgage: m,
    total: tot(p, m), cash: cashOf(p, m), toSeller: m.purchase, replaces: p.payoff,
    cashOnly: { personal: pA, cash: pA.cash },                       // the most cash from personal loans alone
    debtAfter: keptDebt + p.amount + m.amount, debtNow: S.debt, instAfter, instPctAfter: S.income > 0 ? instAfter / S.income * 100 : 0,
    profit, feesPaid, oldProfitSaved, extraProfit: profit + feesPaid - oldProfitSaved,   // extra = against keeping your loans as they are
    advice: finAssess(P, S, { cash: p.cash + m.amount, fees: feesPaid, instAfter, ref: tot(p, m) > 1 ? (p.amount * S.rPl + m.amount * S.rM) / tot(p, m) : S.rPl,
      flows: finFlows(p.parts.map((x) => ({ inst: x.inst, n: S.nPl })).concat(m.amount > 1 ? [{ inst: m.inst, n: S.nM }] : []), p.refi) }),
  };
}

/* ---------- the next months, event by event ---------- */
function finTimeline(profile, from, months) {
  const P = profile.__m ? profile : finMerge(profile), to = finAddMonths(from, months == null ? 60 : months);
  const set = new Map([[from, ["today"]]]), add = (d, why) => { if (finDays(d) < finDays(from) || finDays(d) > finDays(to)) return; set.set(d, (set.get(d) || []).concat(why)); };
  const days = [...new Set(P.loans.map((l) => l.collectionDay || P.collectionDay || 25).concat(P.collectionDay || 25))];
  for (const cd of days) for (const c of finCols(finAddDays(from, -1), to, cd)) add(c, "collection");
  { const a = finParse(from); for (let k = a.y * 12 + a.m; k <= a.y * 12 + a.m - 1 + (months == null ? 60 : months); k++) { const d = finFmt({ y: Math.floor(k / 12), m: k % 12 + 1, d: 1 }); const isG = (+P.incomeGrowthPct || 0) !== 0 && (k % 12 + 1) === (P.growthMonth || 1), ch = P.incomeChanges.some((c) => c.from === d); if (isG || ch) add(d, ch ? "income change" : "income growth"); } }
  const rows = []; let prev = null, prevS = null;
  for (const d of [...set.keys()].sort((a, b) => finDays(a) - finDays(b))) {
    const S = finState({ ...P, __m: true }, d), b = finBest(P, d, S), ev = [];
    if (prevS) {
      S.loans.forEach((l, i) => { const q = prevS.loans[i]; if (q && q.running && !l.running) ev.push(`${l.name} ends`); if (q && q.running && l.running && !q.refiOk && l.refiOk) ev.push(`${l.name} may be refinanced`); });
      if (Math.abs(S.income - prevS.income) > 0.5) ev.push(`income ${S.income > prevS.income ? "rises" : "falls"} to ${Math.round(S.income).toLocaleString("en-US")}`);
      if (S.capPct !== prevS.capPct) ev.push(`the limit on all instalments becomes ${S.capPct}%`);
    }
    rows.push({ date: d, total: b.total, cash: b.cash, personal: b.personal.amount, mortgage: b.mortgage.amount, cashOnly: b.cashOnly.cash, verdict: b.advice ? b.advice.verdict : null, trueCost: b.advice ? b.advice.trueCost : null, inst: S.inst, instPct: S.instPct, capPct: S.capPct, income: S.income, debt: S.debt, events: ev, jump: prev ? b.cash - prev.cash : 0 });
    prev = b; prevS = S;
  }
  return rows;
}

/* ---------- "I need X by a date" ---------- */
function finPlan(profile, amount, byDate, from) {
  const P = profile.__m ? profile : finMerge(profile), start = from || finToday(), need = Math.max(0, +amount || 0);
  const months = Math.max(1, Math.ceil((finDays(byDate) - finDays(start)) / 28) + 1);
  const rows = finTimeline(P, start, Math.max(months, 60));
  const first = rows.find((r) => r.cashOnly >= need - 0.5) || null;
  // on byDate: the cheapest mix that reaches it — every subset of refinanceable loans, the new borrowing sized to the need
  const S = finState({ ...P, __m: true }, byDate), el = S.loans.filter((l) => l.running && l.refiOk).slice(0, 10);
  const remProfit = finRemProfit;
  let best = null;
  for (let mask = 0; mask < (1 << el.length); mask++) {
    const T = el.filter((_, k) => mask & (1 << k)), units = Math.max(0, Math.min(T.length + 2, P.maxPersonalLoans - (S.personalCount - T.length)));
    if (units < 1) continue;
    const freed = T.reduce((a, l) => a + l.inst, 0), payoff = T.reduce((a, l) => a + l.settleCost, 0), gross = need + payoff;
    const room = Math.min(S.totalRoom + freed, units * S.perLoanInst), max = finSplit(room, units, S).reduce((a, x) => a + x.amount, 0);
    if (max < gross - 0.5) continue;
    const inst = rePmt(gross, S.rPl, S.nPl), cost = inst * S.nPl - gross + T.reduce((a, l) => a + l.fee + l.accrued - remProfit(l), 0);
    const c = { refi: T.map((l) => ({ id: l.id, name: l.name, payoff: l.settleCost })), gross, payoff, inst, instChange: inst - freed, cost, T, loans: Math.max(1, Math.ceil(inst / S.perLoanInst - 1e-9)) };
    if (!best || c.cost < best.cost - 1 || (Math.abs(c.cost - best.cost) <= 1 && c.refi.length < best.refi.length)) best = c;
  }
  if (best) { best.advice = finAssess(P, S, { cash: need, fees: best.T.reduce((a, l) => a + l.fee + l.accrued, 0), flows: finFlows([{ inst: best.inst, n: S.nPl }], best.T), instAfter: S.inst + best.instChange }); delete best.T; }
  return { amount: need, byDate, possible: !!best, best, firstDate: first ? first.date : null, maxOnDate: finBestPersonal(S, 0).cash };
}

/* ---------- settling a loan from cash on a date: what it costs and what it unlocks ---------- */
function finUnlock(profile, D, loanId) {
  const P = profile.__m ? profile : finMerge(profile), now = finBest(P, D);
  const l = now.state.loans.find((x) => String(x.id) === String(loanId)); if (!l || !l.running) return null;
  const after = finBest({ ...P, __m: true, loans: P.loans.map((x) => (String(x.id) === String(loanId) ? { ...x, settleDate: D } : x)) }, D);
  return { id: l.id, name: l.name, cost: l.settleCost, fee: l.fee + l.accrued, extraCash: after.cashOnly.cash - now.cashOnly.cash, extraTotal: after.total - now.total, net: after.cashOnly.cash - now.cashOnly.cash - l.settleCost, instFreed: l.inst };
}

/* ---------- warnings: where you already stand against the rules ---------- */
function finWarnings(profile, D, st) {
  const S = st || finState(profile, D), P = S.P, w = [];
  if (S.inst > S.income * S.capPct / 100 + 1) w.push(`Your instalments take ${S.instPct.toFixed(0)}% of your income — above the ${S.capPct}% limit; no bank test passes until some end.`);
  if (S.personalCount > P.maxPersonalLoans) w.push(`${S.personalCount} personal loans are running — the rule is ${P.maxPersonalLoans}; a new one needs ${S.personalCount - P.maxPersonalLoans + 1} of them cleared or refinanced together.`);
  S.loans.filter((l) => l.running && l.type !== "mortgage" && l.inst > S.income * P.perLoanCap / 100 + 1).forEach((l) => w.push(`${l.name} takes ${(l.inst / S.income * 100).toFixed(0)}% of your income — above the ${P.perLoanCap}% one personal loan may take.`));
  if (S.mortInst > S.income * P.mortgageCap / 100 + 1) w.push(`Your mortgage instalments take ${(S.mortInst / S.income * 100).toFixed(0)}% of your income — above the ${P.mortgageCap}% limit.`);
  return w;
}

/* ---------- from / to the real-estate tool ---------- */
// a real-estate scenario's inputs → a profile. Its loans are a month's figures: the state after that month's collection.
function finImport(re, today) {
  const x = re || {}, cd = 25, z = finParse(x.asOf) || finParse(today || finToday());
  const J = x.joint || {};
  return {
    asOf: finColOf(z.y, z.m, cd), collectionDay: cd,
    income: +x.income || 0, incomeGrowthPct: +x.incomeGrowth || 0, growthMonth: 1, incomeChanges: [], redf: !!J.redf,
    cash: +x.cashAvailable || 0, livingExpenses: +x.livingExpenses || 0, cashReturn: x.altReturn == null ? 4 : +x.altReturn,
    samaBands: x.samaBands !== false, dbrCap: x.dbrCap == null ? 65 : +x.dbrCap, perLoanCap: x.perLoanCap == null ? 33 : +x.perLoanCap, mortgageCap: x.mortgageCap == null ? 55 : +x.mortgageCap, plCap: x.plCap == null ? 3000000 : +x.plCap, maxPersonalLoans: 2,
    refiMinMonths: x.refiMinMonths == null ? 12 : +x.refiMinMonths, settleFeeMonths: x.settleFeeMonths == null ? 3 : +x.settleFeeMonths,
    rateQuote: x.rateQuote === "apr" ? "apr" : "flat", plRate: x.plRate == null ? 4.5 : +x.plRate, plTenure: x.plTenure == null ? 5 : +x.plTenure, mortRate: x.lmRate == null ? 5 : +x.lmRate, mortTenure: x.lmTenure == null ? 20 : +x.lmTenure,
    loans: (x.existingLoans || []).filter((l) => +l.balance > 0).map((l) => ({ id: l.id, name: l.name, type: l.type === "mortgage" || l.securedOn != null ? "mortgage" : "personal", balance: +l.balance, installment: +l.installment, monthsLeft: +l.monthsLeft, rate: +l.rate, ageMonths: l.ageMonths == null ? null : +l.ageMonths, canRefi: l.canRefi !== false, canSettle: l.canSettle !== false, securedOn: l.securedOn == null ? null : l.securedOn })),
    properties: (x.properties || []).filter((p) => +p.value > 0).map((p) => ({ id: p.id, name: p.name, value: +p.value, ltv: p.ltv == null ? 70 : +p.ltv, canMortgage: p.canMortgage !== false })),
    purchasePrice: 0, purchaseLtv: x.landLtv == null ? 90 : +x.landLtv,
  };
}
// the profile on a date as real-estate inputs (a month's figures) — for the settle-or-keep advisor, the same rules as that tool
function finToRE(profile, D) {
  const S = finState(profile, D), P = S.P, o = finParse(D);
  return {
    asOf: `${o.y}-${finPad(o.m)}`, kind: "readyVilla", income: S.income, incomeGrowth: 0, cashAvailable: +P.cash || 0, livingExpenses: +P.livingExpenses || 0, rentNow: 0, cashBuffer: 0, altReturn: P.cashReturn == null ? 4 : +P.cashReturn,
    samaBands: !!P.samaBands, dbrCap: P.dbrCap, perLoanCap: P.perLoanCap, mortgageCap: P.mortgageCap, plCap: P.plCap, refiMinMonths: P.refiMinMonths, settleFeeMonths: P.settleFeeMonths,
    rateQuote: P.rateQuote, plRate: P.plRate, plTenure: P.plTenure, lmRate: P.mortRate, lmTenure: P.mortTenure, eqRate: P.mortRate, eqTenure: P.mortTenure,
    existingLoans: S.loans.filter((l) => l.running).map((l) => ({ id: l.id, name: l.name, type: l.type, balance: l.bal, installment: l.inst, monthsLeft: l.left, rate: l.rate, ageMonths: l.age, canRefi: l.canRefi, canSettle: l.canSettle, securedOn: null })),
    properties: [], joint: { on: false }, plans: [],
  };
}
// keep / settle / refinance for each loan on a date (reSettleAdvice), with what settling it unlocks
function finAdvice(profile, D) {
  const P = profile.__m ? profile : finMerge(profile);
  let rows = []; try { rows = reSettleAdvice(finToRE(P, D)); } catch (e) { rows = []; }
  return rows.map((a) => ({ id: a.id, name: a.name, verdict: a.verdict, why: a.why, saveSettle: a.saveSettle, saveBuyout: a.saveBuyout, cashOk: a.cashOk, unlock: finUnlock(P, D, a.id) }));
}

/* ---------- YOUR OWN PLAN (finScenario): actions you set, carried out in date order ----------
   actions = [{ loanId, kind: "refi" | "settle" | "new", date, size: "max" | "same" | <instalment> }]. Each is put through the
   bank's tests on its date, on the profile as the earlier actions left it:
     refi   — the loan (a personal loan, old enough, running) is cleared at its settlement cost that day by a new loan at the
              personal-loan terms: "max" = the largest instalment the rules allow (its own instalment + the free room, within
              the per-loan limit), "same" = its present instalment, a number = that instalment (kept between what clears the old
              loan and the maximum). cash = new loan − settlement cost. The new loan starts that day (first instalment on the
              next collection day) and may itself be refinanced only once refiMinMonths old.
     settle — paid off from your cash that day (cash is negative: its settlement cost).
     new    — a new personal loan in a free slot ("max" or an instalment).
   Returns { steps: [{ ...action, ok, why, firstDate, amount, payoff, fee, cash, instOld, instNew, endDate, extraProfit,
   instAfter, instPctAfter, debtAfter }], cashIn, cashOut, net, extraProfit, profile } — profile = yours with the plan applied
   (settled loans carry settleDate, new loans their own asOf), so finState / finBest / finTimeline run on it. ---------- */
function finScenario(profile, actions) {
  const P = finMerge(profile), work = { ...P, loans: P.loans.map((l) => ({ ...l })) };
  const list = (actions || []).filter((a) => a && finParse(a.date)).map((a, i) => ({ ...a, date: finFmt(finParse(a.date)), _i: i })).sort((a, b) => finDays(a.date) - finDays(b.date) || a._i - b._i);
  const remProfit = finRemProfit;
  const steps = []; let n = 0;
  for (const a of list) {
    const S = finState(work, a.date), l = a.kind === "new" ? null : S.loans.find((x) => String(x.id) === String(a.loanId));
    const src = l ? work.loans.find((x) => String(x.id) === String(a.loanId)) : null;
    const fail = (why, firstDate) => steps.push({ ...a, name: l ? l.name : "New personal loan", ok: false, why, firstDate: firstDate || null, cash: 0, instAfter: S.inst, instPctAfter: S.instPct, debtAfter: S.debt });
    const addLoan = (name, amount, origin) => { const inst = rePmt(amount, S.rPl, S.nPl), nl = { id: `plan${++n}-${a.date}`, name, type: "personal", balance: amount, installment: inst, monthsLeft: S.nPl, rate: S.rPl, ageMonths: 0, asOf: a.date, startDate: a.date, canRefi: true, canSettle: true, origin: origin == null ? null : origin, planned: true }; work.loans.push(nl); return { nl, inst }; };
    const done = (o) => { const A = finState(work, a.date); steps.push({ ...a, ok: true, why: "", firstDate: null, ...o, instAfter: A.inst, instPctAfter: A.instPct, debtAfter: A.debt,
      advice: o.cash > 1 ? finAssess(P, S, { cash: o.cash, fees: o.fee || 0, flows: finFlows([{ inst: o.instNew, n: S.nPl }], a.kind === "refi" ? [l] : []), instAfter: A.inst }) : null }); };
    if (a.kind === "new") {
      if (S.slots < 1) { fail(`${P.maxPersonalLoans} personal loans are already running on that date`); continue; }
      const max = Math.min(S.perLoanInst, S.totalRoom), want = typeof a.size === "number" ? Math.min(max, Math.max(0, a.size)) : max;
      if (want < 1) { fail(`your instalments already use the ${S.capPct}% limit on that date`); continue; }
      const amount = Math.min(rePrincipalFor(want, S.rPl, S.nPl), P.plCap), { nl, inst } = addLoan("New personal loan", amount, null);
      done({ name: "New personal loan", amount, payoff: 0, fee: 0, cash: amount, instOld: 0, instNew: inst, endDate: finLoanAt(nl, work, a.date).endDate, extraProfit: inst * S.nPl - amount, newId: nl.id });
      continue;
    }
    if (!l || !src) { fail("this loan is not in your figures"); continue; }
    if (!l.running) { fail(l.settled ? `already cleared on ${l.settledOn} by an earlier step` : l.notYet ? "not started yet on that date" : `it has ended by then (${l.endDate})`); continue; }
    if (a.kind === "settle") {
      if (l.canSettle === false) { fail("marked: may not be settled early"); continue; }
      src.settleDate = a.date;
      done({ name: l.name, amount: 0, payoff: l.settleCost, fee: l.fee + l.accrued, cash: -l.settleCost, instOld: l.inst, instNew: 0, endDate: a.date, extraProfit: l.fee + l.accrued - remProfit(l) });
      continue;
    }
    // refinance
    if (l.type === "mortgage") { fail("a mortgage is not refinanced here"); continue; }
    if (!l.refiOk) { fail(l.canRefi === false ? "marked: may not be refinanced" : `not yet ${P.refiMinMonths} months old on that date`, l.refiFrom); continue; }
    const maxInst = Math.min(S.perLoanInst, l.inst + S.totalRoom), minInst = rePmt(l.settleCost, S.rPl, S.nPl);
    const want = a.size === "same" ? Math.min(l.inst, maxInst) : typeof a.size === "number" ? Math.min(maxInst, Math.max(minInst, a.size)) : maxInst;
    const amount = Math.min(rePrincipalFor(want, S.rPl, S.nPl), P.plCap);
    if (amount < l.settleCost - 0.5) { fail(maxInst < minInst - 0.5 ? `the largest new loan the rules allow (${Math.round(Math.min(rePrincipalFor(maxInst, S.rPl, S.nPl), P.plCap)).toLocaleString("en-US")}) would not clear it (${Math.round(l.settleCost).toLocaleString("en-US")})` : `at that instalment the new loan would not clear it — it needs at least ${Math.round(minInst).toLocaleString("en-US")} a month`); continue; }
    src.settleDate = a.date;
    const { nl, inst } = addLoan(`${l.name} (refinanced)`, amount, l.id);
    done({ name: l.name, amount, payoff: l.settleCost, fee: l.fee + l.accrued, cash: amount - l.settleCost, instOld: l.inst, instNew: inst, minInst, maxInst, endDate: finLoanAt(nl, work, a.date).endDate, extraProfit: inst * S.nPl - amount + l.fee + l.accrued - remProfit(l), newId: nl.id });
  }
  const ok = steps.filter((s) => s.ok), cashIn = ok.reduce((x, s) => x + Math.max(0, s.cash), 0), cashOut = ok.reduce((x, s) => x + Math.max(0, -s.cash), 0);
  // the plan as a whole: the worst step decides; its true cost is the steps' cost weighted by their cash
  const adv = ok.filter((s) => s.advice), rank = { take: 0, costly: 1, no: 2 }, w = adv.reduce((x, s) => x + s.cash, 0);
  const advice = adv.length ? { verdict: adv.reduce((v, s) => (rank[s.advice.verdict] > rank[v] ? s.advice.verdict : v), "take"), trueCost: w > 0 ? adv.reduce((x, s) => x + (s.advice.trueCost || 0) * s.cash, 0) / w : null, worst: adv.slice().sort((a, b) => rank[b.advice.verdict] - rank[a.advice.verdict])[0].name } : null;
  return { steps, cashIn, cashOut, net: cashIn - cashOut, extraProfit: ok.reduce((x, s) => x + s.extraProfit, 0), advice, profile: work };
}
// the first date on which every personal loan that may be refinanced is old enough (null: none, or one never is in 10 years)
function finFirstUnified(profile, from) {
  const P = finMerge(profile), S = finState(P, from), can = S.loans.filter((l) => l.running && l.type !== "mortgage" && l.canRefi !== false);
  if (!can.length) return null;
  let d = from; for (const l of can) if (l.refiFrom && finDays(l.refiFrom) > finDays(d)) d = l.refiFrom;
  return d;
}
