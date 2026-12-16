# Borrowing power tool (`finance.html`, `fin-engine.js`, `tests/fin/`)

What can I borrow, today or on any date ahead? A day-based model of one borrower through the bank's tests. The header comment of `fin-engine.js` is the source of truth for the model. It loads after `engine.js`, `re2-engine.js` and `re2-ui.js` and reuses their primitives (`reSamaCap`, `rePmt`, `rePrincipalFor`, `reFlatToApr`, `reSettleCost`, `reSettleAdvice`), so both tools apply the same rules.

## Where the figures come from
No figures live in the code. On first open the page lists the real-estate tool's saved scenarios (`re2_scenarios`) and its working copy (`re2_current`); `finImport` turns the one you pick into a profile. A scenario's loans are a month's figures: the state **after that month's collection**, so the profile's `asOf` is that month's collection day. The profile is then the tool's own (`fin_current`, `fin_current_name`, `fin_scenarios` — synced on studio like any `_scenarios` key) and every figure is editable.

## The collection-day rule
Every instalment is collected on `collectionDay` (25; a loan may carry its own; the last day of a shorter month). On a date a loan has paid every collection in (asOf, date], so its balance, months left, age and settlement cost change on that day. A date before `asOf` walks back. Settlement cost = balance + the profit accrued since the last collection (by days) + the fee (`settleFeeMonths` months' profit, `reSettleCost`). A loan with a `settleDate` (a what-if) is gone from that day; a loan with its own `asOf` starts from that date (a loan you plan to take).

## Income
`income` at `asOf`; the latest `incomeChanges[{from, income}]` in force replaces it; it grows `incomeGrowthPct` % on each 1st of `growthMonth`. The date bar offers 0 / 2 / 3 / 5 % or your own figure; the chart adds a dashed "no income growth" line when growth is on.

## The tests and the offers
- All instalments ≤ `capPct` % of income (SAMA's bands when `samaBands`, else `dbrCap`); one personal loan's instalment ≤ `perLoanCap` %, its amount ≤ `plCap`, at most `maxPersonalLoans` running, `plTenure` years; mortgage instalments ≤ `mortgageCap` %; a mortgage ≤ LTV × value less what is secured on the property (or `purchasePrice × purchaseLtv` for a home you would buy); a personal loan may be refinanced once `refiMinMonths` old unless `canRefi` is false.
- `finOffers`: the new personal loan(s), each loan's refinance (top-up / buy-out: cash = new loan − settlement cost; also the cash at the same instalment), the mortgage — each with the rule that limits it.
- `finBest`: every subset of refinanceable loans + new loans in the free slots, then the mortgage on the room left, or the mortgage first — whichever borrows more in total. `total` = `cash` + `replaces` + `toSeller`; `debtAfter`, `instAfter`, `profit`; `cashOnly` = the most cash from personal loans alone.
- `finTimeline` (60 months, after every collection and every 1st with an income change): rows with the events that moved it. `finPlan(amount, byDate)`: the cheapest mix on that date, the earliest date it is possible. `finUnlock`: what settling a loan from cash costs and how much more borrowing it opens. `finAdvice`: the real-estate tool's keep / settle / buy-out verdict per loan (`finToRE` → `reSettleAdvice`, compared with `cashReturn`), plus the unlock. `finWarnings`: limits already exceeded.

## The page
A sticky date bar (date, Today, Next 25th, a 0–60 month slider, income growth); the answer (total you can borrow, cash in hand, what only replaces old loans, debt and instalments after, the profit it costs); the three offers; watch-outs; the five-year chart with its events table (click to move the date); your loans on the date with keep-or-settle and the unlock; "I need an amount by a date"; the next 12 months date by date; your income and loans (editable, with a what-if settle date and "add a loan"); the bank's rules and terms. Print / PDF; Save; "Bring in again".

## Version tags and tests
`fin-engine.js?v=` = first 10 hex of sha1(fin-engine.js); the three shared engine files carry the tag `realestate-v2.html` uses — after changing any of them set it here too (`tests/fin/page.test.js` prints both and fails otherwise). `node --test "tests/fin/*.test.js"` (13): dates, the collection-day rule, income, every test and its named limit, refinancing, the best mix (every rule still holds after it), **agreement with the real-estate engine's `household.capTimeline` month by month**, the timeline and planner, settling and the advice, the import, the page. Synthetic figures only.
