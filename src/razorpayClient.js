// razorpayClient.js
//
// Thin wrapper around the Razorpay Orders API (test mode). Money actions only
// ever happen here, in one place, so they're easy to audit. On failure we
// retry once, then fail closed and fall back to the customer's original cart
// instead of leaving them stuck or double-charging.

import Razorpay from "razorpay";

export function initRazorpay() {
  if (!process.env.RAZORPAY_KEY_ID || !process.env.RAZORPAY_KEY_SECRET) {
    throw new Error(
      "Missing RAZORPAY_KEY_ID / RAZORPAY_KEY_SECRET. Copy .env.example to .env and fill in your TEST mode keys."
    );
  }
  return new Razorpay({
    key_id: process.env.RAZORPAY_KEY_ID,
    key_secret: process.env.RAZORPAY_KEY_SECRET,
  });
}

export async function createOrderWithRetry({ instance, cart, decision, catalogById }) {
  const baseAmountPaise = cart.items.reduce(
    (sum, line) => sum + (catalogById[line.skuId]?.price || 0) * line.qty,
    0
  );

  // Only fold the suggestion into the order if it was actually approved to
  // execute automatically (not gated, not a lookup failure).
  const suggestionApproved =
    decision.suggestionType !== "none" && !decision.requiresApproval && !decision.requiresHumanReview;
  const suggestionAmountPaise = suggestionApproved ? decision.incrementalValuePaise : 0;
  const totalAmountPaise = baseAmountPaise + suggestionAmountPaise;

  const options = {
    amount: totalAmountPaise,
    currency: "INR",
    receipt: `${cart.cartId}_${Date.now()}`,
    notes: {
      cartId: cart.cartId,
      customer: cart.customerName,
      suggestionType: decision.suggestionType,
      suggestedSku: decision.suggestedSku || "none",
      agentReasoning: decision.reasoning,
    },
  };

  const MAX_ATTEMPTS = 2; // = one retry after the first failure
  let lastError;

  for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
    try {
      const order = await instance.orders.create(options);
      return {
        status: "success",
        orderId: order.id,
        amountPaise: totalAmountPaise,
        suggestionIncluded: suggestionApproved,
        attempts: attempt,
      };
    } catch (err) {
      lastError = err;
      if (attempt < MAX_ATTEMPTS) {
        await new Promise((resolve) => setTimeout(resolve, 500)); // brief backoff, then retry
      }
    }
  }

  // Graceful failure: never crash the batch, never leave the customer stuck.
  return {
    status: "failed",
    error: lastError?.error?.description || lastError?.message || "unknown Razorpay error",
    fallback: "Order not created. Customer is shown their original cart, without the suggestion, unchanged.",
    attempts: MAX_ATTEMPTS,
  };
}
