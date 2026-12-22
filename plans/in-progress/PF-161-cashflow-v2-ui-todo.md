---
id: PF-161
---

# PF-161 — Cashflow v2: five tabs, one palette, an Up next panel

> **GitHub Issue:** _(none)_
> **Status:** In progress
> **Started:** 2026-12-22
> **Board objective:** Make every Cashflow tab show numbers you can trust, look the same, and tell you what to do next.

## Objective

Bring the approved Cashflow v2 prototype into the app: [Personal Finance canvas, page `cashflow-v2`](https://claude.ai/artifact/MaiuS65syJrAkvq9iDKXzV#page-cashflow-v2).

## Decisions

- **One palette.** Teal is money in, saved or better than usual. Coral is money out, over, or worse. Grey is transfers and unspent money. `emerald`, `green`, `red` and `rose` map to these two hues in `tailwind.config.ts`.
- **Overview keeps the original Net Cashflow card.** Everything in it follows the selected period.
- **Lines.** [ui-rules.md](../../ai/design/ui-rules.md) still applies. The only separators are the ones in the approved prototype: under a day heading, under a statement section and above its total.
- **Right panel.** "Up next" replaces Recent. Journey keeps its streak.

## Pull requests

- [ ] Variance API compares the same days (#161)
- [ ] Shared palette, formatting and components
- [ ] Overview
- [ ] Transactions
- [ ] Bank Accounts and Statements
- [ ] Spend Pulse and Up next

## Acceptance Criteria

- [ ] Each tab matches the prototype in light and dark mode, and at a narrow window width.
- [ ] No sample data is shown as if it were real.
- [ ] `npm run lint`, both `tsc` projects, `npm run test:coverage` and `npm run build` pass.
- [ ] The owner has checked each tab against real data.
