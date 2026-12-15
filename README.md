# Upsell & Cross-sell Agent

**Razorpay AI Buildathon — Track 1: AI Growth & Agentic Commerce**

An agent that looks at a merchant's cart, decides whether a bounded, explainable upsell or cross-sell makes sense, and — only if it's within policy — executes the incremental order on Razorpay's test-mode Orders API. If it's outside policy, or the API call fails, it degrades gracefully instead of guessing or crashing.

---

## Why deterministic, not LLM-driven decisioning

The decision engine (`src/upsellAgent.js`) is rules-based on purpose. A money action needs to be reproducible and auditable — "the model felt like it" is not a good enough reason to add ₹3,000 to someone's order. Every branch returns a plain-language `reasoning` string, so the audit log always answers *why*, not just *what*.

An LLM could be layered on top later purely to write the customer-facing copy — never to decide the numbers.

---

## Architecture

```mermaid
flowchart LR
    A[Merchant cart] --> B[Decision engine<br/>upsellAgent.js]
    B -->|No suggestion / unknown SKU| F[Skip and flag]
    B -->|Suggestion within discount cap| C{Within<br/>AUTO_APPROVE_LIMIT_INR?}
    C -->|No| D[pending_human_approval<br/>no API call]
    C -->|Yes| E[razorpayClient.js<br/>Orders API, test mode]
    E -->|Success| G[Incremental order created]
    E -->|Failure| H[Retry once, then fall back<br/>to original cart]
    F --> L[(audit-log.jsonl)]
    D --> L
    G --> L
    H --> L
```

**Flow:** decide → gate check → execute or hold → log.

---

## How it meets the bar

| Requirement | Where |
| :--- | :--- |
| **Explainable** | Every decision carries a `reasoning` string (`upsellAgent.js`), written to the audit log alongside the outcome. |
| **Bounded** | `MAX_DISCOUNT_PERCENT` caps the discount the agent can ever offer. It never touches items already in the cart. |
| **Gated** | `AUTO_APPROVE_LIMIT_INR` — above this incremental value, the agent logs `pending_human_approval` and does not call the Razorpay API. |
| **Audit trail** | `audit-log.jsonl` — one JSON line per decision and per outcome, timestamped. |
| **Graceful failure** | `cart_005` (unknown SKU → skipped and flagged, no crash). `cart_007` (₹0 order → real Razorpay minimum-amount rejection → retried once → logged failure → falls back to the customer's original cart, untouched). |

---

## Tech Stack

- **Runtime:** Node.js
- **Payments:** Razorpay Orders API (test mode)
- **Decision engine:** Deterministic, rules-based (no LLM in the decision path)
- **Audit trail:** Append-only JSON Lines log

---

## Setup

```bash
npm install
cp .env.example .env
# edit .env with your Razorpay TEST mode keys (Dashboard > Settings > API Keys)
npm start
```

This runs the agent over 7 sample carts in `data/sampleCarts.json`, covering:

1. Normal cross-sell
2. Normal upsell
3. No suggestion (accessory-only cart)
4. Cart already has the cross-sell item
5. Unknown SKU
6. Bulk order that trips the approval gate
7. ₹0 cart that triggers a real Razorpay API failure

Check `audit-log.jsonl` afterwards for the full trail.

> Use **test-mode** keys only. Never commit your `.env` file.

---

## Project Structure

```text
data/
  catalog.json        merchant's product catalog (upsell/cross-sell hints)
  sampleCarts.json    7 carts exercising every code path
src/
  upsellAgent.js      decision engine (explainable, bounded, gated)
  razorpayClient.js   the only place that calls Razorpay; retry + fallback
  auditLog.js         append-only JSON-lines audit trail
  index.js            CLI runner + summary table
```

---

## What's Next

- Real catalog sync instead of a static JSON file
- LLM-generated customer-facing copy on top of the deterministic decision
- A/B test the discount policy against a control group
- Move `AUTO_APPROVE_LIMIT_INR` to a per-merchant setting

---

## Author

**Dev** — [@royprince1534-alt](https://github.com/royprince1534-alt)
