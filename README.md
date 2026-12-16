# Dental Clinic · Financial Feasibility Study

An interactive financial model for establishing a 10-chair dental clinic in
Riyadh, Saudi Arabia. Same engine, two presentations — pick a layout from the
landing page.

| File | What it is |
|------|-----------|
| `index.html` | Landing page — choose a version |
| `redesign.html` | Redesigned, investor-document layout (executive study + live KPIs + print/PDF) |
| `original.html` | Original single-scroll workspace, preserved for comparison |
| `pods.html` | Concept model: mall dental-hygiene-pod network |
| `realestate-v2.html` + `re2-engine.js` | The real-estate tool: build or buy a villa, a building or land, every property you own, your loans, the plans and the tool's pick, checked against the bank's debt-burden limits. (`realestate.html` now sends you there; the previous version was retired.) |
| `opportunity.html` + `opp-engine.js` | Land opportunity: is a plot worth developing? Typical Riyadh rules (editable) → what you may build and sell, the costs, profit, IRR, break-evens and the most to pay for the land; a ranked list of plots; opens a promising plot in the real-estate tool. |
| `finance.html` + `fin-engine.js` | Borrowing power: what you can borrow today or on any date ahead — a new personal loan, a top-up or buy-out, a mortgage — through the bank's tests, with instalments collected on the 25th and your income growth. |
| `serve.ps1` | Static file server for Windows (PowerShell) |

Both layouts run the **identical** model: a live financial engine (revenue
ramp, staffing, CapEx, VAT, cash-flow trough, IRR/NPV, sensitivity &
break-even). It's a single-file React app — React, ReactDOM, Babel and
Recharts are loaded from CDNs, so **no build step** is required; you just need
a static server (the CDN scripts require `http://`, not `file://`).

## Run it

### Windows (PowerShell)
```powershell
./serve.ps1
# then open http://localhost:5500/
```

### macOS / Linux (Python)
```bash
python3 -m http.server 5500
# then open http://localhost:5500/
```

### Anything with Node
```bash
npx serve -l 5500 .
```

## Notes
- Saved scenarios are stored in the browser via `localStorage` (key
  `dental_scenarios`), so they persist per-browser with no backend.
- **Export / Import** in the scenario bar moves scenarios between browsers or
  machines: *Export* downloads a JSON bundle (all saved scenarios + the current
  model); *Import* reads such a file back (it also accepts a single scenario or
  a bare inputs object) and merges it into your saved list.
- All monetary figures are in SAR '000 unless labelled otherwise.
