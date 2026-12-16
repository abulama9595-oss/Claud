// Shared helpers for the borrowing-power tests (node --test tests/fin/). Synthetic figures only — never anyone's real loans.
const fs = require('fs'), path = require('path'), vm = require('vm');
// the model files sit at the repository root (Claud) or under web/ (the studio mirror)
const REPO = path.resolve(__dirname, '..', '..');
const ROOT = fs.existsSync(path.join(REPO, 'fin-engine.js')) ? REPO : path.join(REPO, 'web');
// engine.js + re2-engine.js + re2-ui.js + fin-engine.js in one context, as the page loads them
function loadFin() {
  const files = ['engine.js', 're2-engine.js', 're2-ui.js', 'fin-engine.js'];
  const ctx = { console, Math, Date, JSON, Array, Object, Number, String, Infinity, NaN, isNaN, isFinite, parseFloat, parseInt, Set, Map, RegExp, Error };
  ctx.globalThis = ctx; ctx.window = ctx; vm.createContext(ctx);
  const srcs = files.map((f) => fs.readFileSync(path.join(ROOT, f), 'utf8')), names = new Set();
  for (const s of srcs) for (const m of s.matchAll(/^(?:const|let|var|function)\s+([A-Za-z_$][\w$]*)/gm)) names.add(m[1]);
  vm.runInContext(srcs.join('\n;\n') + '\n;globalThis.__api = {' + [...names].map((n) => `${n}: typeof ${n} === "undefined" ? undefined : ${n}`).join(', ') + '};', ctx, { filename: 'fin-bundle.js' });
  return ctx.__api;
}
const near = (a, b, tol) => Math.abs(a - b) <= (tol == null ? 1e-6 : tol) * Math.max(1, Math.abs(b));
// a synthetic borrower
const profile = (extra) => ({ asOf: '2026-11-25', collectionDay: 25, income: 40000, cash: 500000, livingExpenses: 12000,
  loans: [{ id: 1, name: 'Alpha', type: 'personal', balance: 300000, installment: 9000, monthsLeft: 36, rate: 6, ageMonths: 24 },
    { id: 2, name: 'Beta', type: 'personal', balance: 150000, installment: 6000, monthsLeft: 27, rate: 7.5, ageMonths: 5 }],
  properties: [], ...(extra || {}) });
module.exports = { ROOT, loadFin, near, profile };
