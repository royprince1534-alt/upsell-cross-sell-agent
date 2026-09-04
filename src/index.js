// index.js
//
// Runs the agent over a batch of sample carts and prints a summary. This is
// what you run live in the pitch video — it exercises every path the brief
// asks for: a normal upsell, a normal cross-sell, "no suggestion" cases, a
// catalog lookup failure, a gated high-value cart, and a real Razorpay API
// failure that gets retried then falls back gracefully.

import "dotenv/config";
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";
import { decideSuggestion } from "./upsellAgent.js";
import { initRazorpay, createOrderWithRetry } from "./razorpayClient.js";
import { appendAuditEntry, resetAuditLog, readAuditLog } from "./auditLog.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

const catalog = JSON.parse(fs.readFileSync(path.join(__dirname, "../data/catalog.json"), "utf-8"));
const carts = JSON.parse(fs.readFileSync(path.join(__dirname, "../data/sampleCarts.json"), "utf-8"));
const catalogById = Object.fromEntries(catalog.map((item) => [item.id, item]));

const policy = {
  maxDiscountPercent: Number(process.env.MAX_DISCOUNT_PERCENT || 10),
  maxSuggestionsPerCart: Number(process.env.MAX_SUGGESTIONS_PER_CART || 1),
  autoApproveLimitInr: Number(process.env.AUTO_APPROVE_LIMIT_INR || 50000),
};

async function main() {
  resetAuditLog();
  const instance = initRazorpay();

  console.log(`\nRunning upsell/cross-sell agent on ${carts.length} sample carts`);
  console.log(
    `Policy: max discount ${policy.maxDiscountPercent}%, auto-approve up to ₹${policy.autoApproveLimitInr}\n`
  );

  const summary = [];

  for (const cart of carts) {
    const decision = decideSuggestion(cart, catalog, policy);
    appendAuditEntry({ stage: "decision", cart, decision });

    let outcome;
    if (decision.requiresHumanReview) {
      outcome = { status: "skipped_needs_review" };
    } else if (decision.requiresApproval) {
      outcome = { status: "pending_human_approval" };
    } else {
      outcome = await createOrderWithRetry({ instance, cart, decision, catalogById });
    }

    appendAuditEntry({ stage: "outcome", cartId: cart.cartId, outcome });

    summary.push({
      cart: cart.cartId,
      customer: cart.customerName,
      suggestion: decision.suggestionType,
      status: outcome.status,
      detail:
        outcome.status === "success"
          ? `order ${outcome.orderId}`
          : outcome.status === "failed"
          ? outcome.error
          : outcome.status === "pending_human_approval"
          ? `incremental ₹${(decision.incrementalValuePaise / 100).toFixed(2)} > limit`
          : decision.reasoning,
    });

    console.log(`- ${cart.cartId} (${cart.customerName}): ${decision.suggestionType} -> ${outcome.status}`);
  }

  console.table(summary);
  console.log(`Full audit trail written to audit-log.jsonl (${readAuditLog().length} entries)\n`);
}

main().catch((err) => {
  console.error("Fatal error running agent batch:", err.message);
  process.exit(1);
});
