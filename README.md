# Upsell & Cross-sell Agent

**Razorpay AI Buildathon — Track 1: AI Growth & Agentic Commerce**

An agent that looks at a merchant's cart, decides whether a bounded, explainable
upsell or cross-sell makes sense, and — only if it's within policy — executes
the incremental order on Razorpay's test-mode Orders API. If it's outside
policy, or the API call fails, it degrades gracefully instead of guessing or
crashing.

## Why deterministic, not LLM-driven decisioning

The decision engine (`src/upsellAgent.js`) is rules-based on purpose. A money
action needs to be reproducible and auditable — "the model felt like it" is
not a good enough reason to add ₹3,000 to someone's order. Every branch
returns a plain-language `reasoning` string, so the audit log always answers
*why*, not just *what*. (An LLM could be layered on top later purely to write
the customer-facing copy — never to decide the numbers.)

## Architecture

```mermaid
flowchart LR
  A[Cart] --> B[Decision engine\nsrc/upsellAgent.js]
  B --> C{Within policy?}
  C -- unknown SKU --> D[Flag for human review\nno action taken]
  C -- over auto-approve limit --> E[Flag: pending_human_approval\nno action taken]
  C -- yes, bounded --> F[Razorpay Orders API\ntest mode]
  F -- success --> G[Audit log:\norder id + reasoning]
  F -- fails --> H[Retry once]
  H -- still fails --> I[Audit log: failed\nfallback = original cart only]
  D --> J[audit-log.jsonl]
  E --> J
  G --> J
  I --> J
```

## How this maps to "the bar"

| Requirement | Where |
|---|---|
| **Explainable** | Every decision carries a `reasoning` string (`upsellAgent.js`), written to the audit log alongside the outcome. |
| **Bounded** | `MAX_DISCOUNT_PERCENT` caps the discount the agent can ever offer. It never touches items already in the cart. |
| **Gated** | `AUTO_APPROVE_LIMIT_INR` — above this incremental value, the agent logs `pending_human_approval` and does **not** call the Razorpay API. |
| **Audit trail** | `audit-log.jsonl` — one JSON line per decision and per outcome, timestamped. |
| **One failure handled gracefully** | `cart_005` (unknown SKU → skipped + flagged, no crash). `cart_007` (₹0 order → real Razorpay minimum-amount rejection → retried once → logged failure → falls back to the customer's original cart, untouched). |

## Setup

```bash
npm install
cp .env.example .env
# edit .env with your Razorpay TEST mode keys (Dashboard > Settings > API Keys)
npm start
```

This runs the agent over 7 sample carts in `data/sampleCarts.json` covering:
normal cross-sell, normal upsell, no-suggestion (accessory-only cart),
already-has-the-cross-sell-item, unknown SKU, a bulk order that trips the
gate, and a ₹0 cart that trips a real Razorpay API failure.

Check `audit-log.jsonl` afterwards for the full trail.

## Project structure

```
data/
  catalog.json        merchant's product catalog (upsell/cross-sell hints)
  sampleCarts.json     7 carts exercising every code path
src/
  upsellAgent.js       decision engine (explainable, bounded, gated)
  razorpayClient.js    the only place that calls Razorpay; retry + fallback
  auditLog.js          append-only JSON-lines audit trail
  index.js             CLI runner + summary table
```

## What's next (out of scope for the buildathon window)

- Real catalog sync instead of a static JSON file
- LLM-generated customer-facing copy on top of the deterministic decision
- A/B test the discount policy against a control group
- Move `AUTO_APPROVE_LIMIT_INR` to a per-merchant setting

---

## Submission checklist

- [ ] `npm start` runs clean with real test-mode keys, screenshot or log saved
- [ ] Repo made **public**
- [ ] 5-min pitch video recorded (script below) and linked in the form
- [ ] Track selected in form: **Track 1 — AI Growth & Agentic Commerce**
- [ ] GitHub Repo URL pasted into the form

## 5-minute pitch video script

- **0:00–0:30 — Problem.** Merchants leave upsell/cross-sell revenue on the
  table because it needs a human watching every cart.
- **0:30–1:30 — What we built.** One-line architecture walk-through using the
  diagram above: decide → gate check → execute or hold → log.
- **1:30–3:00 — Live demo.** Run `npm start`, narrate 3 carts live: a normal
  cross-sell that succeeds, the bulk cart that gets gated instead of
  auto-executing, and the ₹0 cart that fails against the real Razorpay API
  and falls back gracefully.
- **3:00–4:00 — Audit trail.** Open `audit-log.jsonl`, point at one entry,
  read the `reasoning` field out loud — this is the explainability story.
- **4:00–4:45 — Numbers.** X of 7 carts got a suggestion, ₹Y incremental
  value simulated, 1 gated for approval, 1 failure caught and retried.
- **4:45–5:00 — What's next.** Real catalog, LLM-written copy, A/B test.
