---
name: demo-ready
description: Get the machine ready for the mmani-demo-prs SE demo (v2, current CodeRabbit UI) — sync the local repo to the pre-review branch, run the freshness check, spin up the live sandbox so F1/F2 reproduce in the storefront, open a fresh Chrome window with all demo tabs (SE deck first), and open VS Code + the CLI for the local review. Trigger on "/demo-ready", "get me ready for the demo", "set up the demo", "demo prep".
---

# demo-ready (v2)

Prepares everything for the `coderabbit-demo/mmani-demo-prs` SE demo on the **current CodeRabbit
UI**. Source of truth for the flow and the freshness rules is
`docs/demo-guide/mmani-demo-guide-v2.html` on the **`demo/guide-v2`** branch (PR #32; it is not on
`main`) — Freshness check + Appendix A/B/C. Run the phases in
order and report a short summary at the end.

Repo path: `~/projects/mmani-demo-prs`. **Never push** `v2/discount-codes`,
`v2/sdlc-wishlist-clean`, or `agent/discount-codes` — any push to a reviewed branch re-triggers a
review. Nothing here pushes.

The v2 demo has three acts, all driven from the guide:
- **PR #20** — `v2/discount-codes` → main, "feat(orders): add discount code redemption route
  (SC-50)". The main review: F1 SQL injection (`discounts.ts:20`) and F2 double-counted discount
  (`discounts.ts:73`, cap `:29`, `db.ts:17`), Merge Risk, pre-merge checks, Verify, Deep Scan +
  Reproduce.
- **PR #31** — `v2/sdlc-wishlist-clean` → main, "feat(catalog): shopper wishlist (SC-60)". The
  agentic SDLC loop (CLI review → CLI Verify → PR findings → PR Verify → Fix with AI → re-review
  → checks → auto-merge via the `sdlc-loop` label).
- **Appendix A** — focused single-feature PRs #21–#29 (SC-51…SC-59) if a narrower demo is wanted.

PR #32 (`demo/guide-v2`) is the runbook itself, not a demo stop.

## Phase 1 — Sync local to the pre-review state

Run in the repo (local-only; fetch/switch/pull, no push):

```bash
R=~/projects/mmani-demo-prs
git -C "$R" fetch origin
git -C "$R" switch v2/discount-codes
git -C "$R" pull --ff-only
git -C "$R" branch -f demo/agent-base "$(git -C "$R" merge-base origin/v2/discount-codes origin/main)"
```

`demo/agent-base` is the **merge-base** of the branch and main. Use it — not `main` — as the
review base: `v2/discount-codes` is a `Merge branch 'main'` head, so diffing against `main`
directly shows ~100 noisy files, while the merge-base isolates the 13-file discount feature.

Verify the invariants the CLI / VS Code review and the live sandbox depend on:

```bash
git -C "$R" rev-parse --short HEAD               # expect: e7a13a2
git -C "$R" rev-parse --short demo/agent-base    # expect: df75131
git -C "$R" diff --stat demo/agent-base..HEAD | tail -1   # expect: 13 files changed
git -C "$R" status --porcelain                   # expect: empty (clean working tree)
```

If the working tree is dirty, warn: a leftover rehearsal fix (applied suggestion / Fix with AI)
must be discarded before the demo. If HEAD moved past `e7a13a2`, the branch advanced on origin —
flag it; the guide screenshots were captured at `e7a13a2`.

## Phase 2 — Freshness check

Auto-checked above: branch is `v2/discount-codes`, HEAD `e7a13a2`, clean tree. Print the
remaining items (live, eyeball in the browser once the tabs are open) as a checklist:

- **PR #20** open, ready for review, labeled **Demo - Do not merge**; F1 and F2 review comments
  present and unresolved. Summary shows Merge Risk and the pre-merge checks (Success Criteria
  graded against **SC-50**).
- **PR #31** open, ready for review; the `sdlc-loop` automation ("SDLC loop: merge sdlc-loop PRs
  when checks pass") is active. The CodeRabbit **Security** check may still be red if the blocker
  hasn't cleared — know its state before you present the auto-merge step.
- **Deep Scan Findings** for `mmani-demo-prs` shows **"Discount SQL injection enables database
  takeover"** (High, CWE-89, `discounts.ts:20-21`) from the full scan on `v2/discount-codes`
  (latest scan `b5ad65c4`). A scan of `main` has no F1.
- The F1 finding has a **Reproduction guide** (Runtime verification tab, guide written at commit
  `e7a13a2`). "Run this guide" (hosted verification) needs the paid Agent add-on; if it isn't
  enabled, present the guide and use the **live sandbox** (Phase 3) instead.
- **Do not** start a new Deep Scan, and **do not** click Recheck / Fix / Create PR / Commit on a
  finding during the demo — each re-scans or pushes and can mark F1 Fixed.
- The Deep Scan **scan branch** setting is parked on `agent/discount-codes` (so an accidental run
  doesn't rescan the demo branch). This does not affect the findings already shown.

## Phase 3 — Spin up the live sandbox (buggy discount branch)

Phase 1 put the repo on `v2/discount-codes`, so the running app is the buggy code and **F1 and F2
reproduce live in the storefront**. `npm run dev` brings up the services + Vite storefront:

- catalog `:4001`, orders `:4002`, gateway `:8080`, storefront (Vite) **`http://localhost:5173`**.

Start it detached so it survives this turn, and confirm it is listening before opening the tab:

```bash
cd ~/projects/mmani-demo-prs
pgrep -f scripts/dev.ts >/dev/null && echo "already running" || nohup npm run dev > "$TMPDIR/demo-dev.log" 2>&1 &
sleep 6
curl -s -o /dev/null -w "5173:%{http_code} 8080:%{http_code}\n" http://localhost:5173 http://localhost:8080
tail -15 "$TMPDIR/demo-dev.log"
```

Port binding and the `nohup` launch need the sandbox disabled. Data is synthetic and resets on
restart. Stop it after the demo with `pkill -f scripts/dev.ts`.

**F1 — SQL injection, live in the storefront (the headline):** Shopping as **Ada** → add any
item (e.g. **Burrow hoodie** $60) → type this payload straight into the **Discount code** box →
**Apply**:

```
z') UNION SELECT 'INJ','fixed',9999900,NULL,1,NULL,NULL,0 --
```

The app returns a fabricated **−$99,999.00** discount and a negative total (**−$199,938.00** on
the $60 cart) — a discount code that never existed, `netCents` driven negative. This is the same
flaw the Deep Scan found and the finding's own reproduction guide proves; see Appendix C of the
guide. (The guide's hosted payload uses a second-order `UPDATE` keyed to the order id; this
storefront payload forges the discount via the UNION row directly so it needs no order id.)

**F2 — discount counted twice:** Shopping as **Ada** → add the **Ceramic carrot mug** ($15) →
apply code **SAVE20** ($20 fixed). The discount is applied both as an adjustment line and in
`discount_cents`, so **Total = −$25.00**. Other seeded codes: `WELCOME10` 10%, `APPAREL15` 15%
apparel, `VIP50` $50/1-use, `SUMMER25` expired.

Leave the storefront tab fresh (empty cart) so the repro is clean on screen during the demo.

## Phase 4 — Open a fresh Chrome window with the demo tabs

A brand-new Chrome window, SE deck as the first tab, in demo order.

`open` is blocked inside the Bash sandbox (error -10822). Run this step with the sandbox disabled
(it still goes through the permission gate). If declined, print the block for the user to paste.

```bash
open -na "Google Chrome" --args --new-window "https://content.coderabbit.ai/content/sales/se-demo/se-demo-deck"
sleep 2
open -a "Google Chrome" \
  "https://app.coderabbit.ai" \
  "https://coderabbit-demo.atlassian.net/browse/SC-50" \
  "https://github.com/coderabbit-demo/mmani-demo-prs/pull/20" \
  "https://github.com/coderabbit-demo/mmani-demo-prs/pull/20/files" \
  "https://github.com/coderabbit-demo/mmani-demo-prs/pull/31" \
  "https://app.coderabbit.ai/security/repositories/coderabbit-demo/mmani-demo-prs/code" \
  "https://app.coderabbit.ai/security/repositories/coderabbit-demo/mmani-demo-prs/code?findingId=22768265-7dc1-457f-a893-fb00f04836ec" \
  "https://app.coderabbit.ai/verify/repositories" \
  "https://app.coderabbit.ai/automations" \
  "http://localhost:5173/"
```

Tab order (deck first, then app home, then one tab per demo stop):
1. SE demo deck · 2. app.coderabbit.ai · 3. Jira **SC-50** · 4. **PR #20** conversation
(summary, Merge Risk, F1/F2 comments, pre-merge checks) · 5. PR #20 **Files** (F1 `discounts.ts:20`,
F2 `:73`/`:29`, `db.ts:17`) · 6. **PR #31** (the SDLC loop) · 7. **Deep Scan Findings** · 8. the
**F1 finding** (Overview + Runtime verification / Reproduction guide) · 9. **Verify** · 10.
**Automations** (the `sdlc-loop` auto-merge rule) · 11. Storefront `localhost:5173` (live buggy
app — Phase 3 must be up first; leave it fresh).

For deep links into a specific review run, Change Stack, or Blast radius, open the PR in the app
and copy the URL on the day — run ids are not pinned here because they change per review. Appendix
A of the guide has the focused-PR (#21–#29) index if a single-feature demo is wanted.

## Phase 5 — Local review in the terminal (CLI)

The v2 demo shows the local review two ways. First the CLI, run on the discount branch against
the merge-base `demo/agent-base` (this is the Part II / Stage 1 "before the PR" beat). Use the
merge-base, not `main` — diffing against `main` reviews ~100 unrelated files:

```bash
cd ~/projects/mmani-demo-prs
coderabbit --version          # expect 0.9.x, org coderabbit-demo
coderabbit review --agent --committed --base demo/agent-base
```

It streams NDJSON findings; F1 (`discounts.ts:20`, "Bind the discount code…") and the F2 findings
are in the output. `coderabbit verify` runs the local Verify pass. Don't apply any fix during the
demo (keeps the tree clean for a re-run).

## Phase 6 — VS Code with the CodeRabbit panel

```bash
code ~/projects/mmani-demo-prs
```

Also sandbox-blocked; run it with the sandbox disabled or print it for the user. In VS Code,
open the **CodeRabbit** panel and set:
- **Current** = `v2/discount-codes`
- **Compare against** = `demo/agent-base` (the merge-base, not `origin/main` — same reason as the CLI)
- **Changes to review** = Committed changes

Then **Review** — the panel surfaces F1/F2 inline on `services/orders/src/discounts.ts`, the same
findings as the CLI and the PR. The integrated terminal can also run the Phase 5 `coderabbit`
commands if you'd rather show the CLI from inside VS Code.

## Final report

One short summary: sync result (branch / HEAD / base / clean?), the freshness checklist, whether
the sandbox came up (5173/8080), whether Chrome / VS Code launched, the state of PR #31's Security
check, and any item that needs the user's attention.
