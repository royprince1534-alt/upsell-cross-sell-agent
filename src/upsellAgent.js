// upsellAgent.js
//
// Deterministic (not LLM-driven) decision engine on purpose: a money-adjacent
// agent should be maximally explainable and reproducible, not "plausible".
// Every branch below returns a `reasoning` string so the audit log always
// answers "why did the agent do this?" in plain language.

export function decideSuggestion(cart, catalog, policy) {
  const catalogById = Object.fromEntries(catalog.map((item) => [item.id, item]));
  const cartSkuIds = new Set(cart.items.map((i) => i.skuId));

  // --- Guard: unknown SKUs must never crash the pipeline or be guessed at.
  // This is the "one failure handled gracefully" case: fail closed, log it,
  // hand off to a human instead of inventing a price.
  const unknownSkus = cart.items.map((i) => i.skuId).filter((skuId) => !catalogById[skuId]);
  if (unknownSkus.length > 0) {
    return {
      cartId: cart.cartId,
      suggestionType: "none",
      reasoning: `Cart references unknown SKU(s): ${unknownSkus.join(
        ", "
      )}. Catalog lookup failed, so the agent skips suggesting anything and flags the cart for manual review instead of guessing a price.`,
      requiresHumanReview: true,
      requiresApproval: false,
      incrementalValuePaise: 0,
    };
  }

  // --- Find a cart line that has a configured upsell (upgradeTo) or cross-sell (pairsWith) path.
  const mainLine = cart.items.find((i) => {
    const item = catalogById[i.skuId];
    return item.upgradeTo || item.pairsWith;
  });

  if (!mainLine) {
    return {
      cartId: cart.cartId,
      suggestionType: "none",
      reasoning:
        "No item in this cart has a configured upsell/cross-sell path (e.g. an accessory-only cart). Doing nothing is the correct, explainable action here — the agent does not force a suggestion just to have one.",
      requiresHumanReview: false,
      requiresApproval: false,
      incrementalValuePaise: 0,
    };
  }

  const mainItem = catalogById[mainLine.skuId];

  // Prefer cross-sell (lower friction, doesn't touch the item they already picked)
  // over upsell, and never re-suggest something already sitting in the cart.
  const crossSellSku = (mainItem.pairsWith || []).find((skuId) => !cartSkuIds.has(skuId));

  let suggestionType;
  let suggestedSku;
  let basePriceDeltaPaise;

  if (crossSellSku) {
    const candidate = catalogById[crossSellSku];
    suggestionType = "cross-sell";
    suggestedSku = candidate.id;
    basePriceDeltaPaise = candidate.price;
  } else if (mainItem.upgradeTo) {
    const upgrade = catalogById[mainItem.upgradeTo];
    suggestionType = "upsell";
    suggestedSku = upgrade.id;
    basePriceDeltaPaise = (upgrade.price - mainItem.price) * mainLine.qty;
  } else {
    return {
      cartId: cart.cartId,
      suggestionType: "none",
      reasoning:
        "All configured cross-sell items are already in the cart and no upgrade path exists. Nothing further to suggest.",
      requiresHumanReview: false,
      requiresApproval: false,
      incrementalValuePaise: 0,
    };
  }

  // --- Bounded: discount is capped by policy, never improvised.
  const discountPercent = Math.min(policy.maxDiscountPercent, 5);
  const incrementalValuePaise = Math.round(basePriceDeltaPaise * (1 - discountPercent / 100));
  const incrementalValueInr = incrementalValuePaise / 100;

  // --- Gated: above the auto-approve ceiling, the agent must not execute on its own.
  const requiresApproval = incrementalValueInr > policy.autoApproveLimitInr;

  const suggestedItem = catalogById[suggestedSku];
  return {
    cartId: cart.cartId,
    suggestionType,
    suggestedSku,
    reasoning: `${suggestionType === "upsell" ? "Upgrade" : "Bundle"} suggestion: "${
      suggestedItem.name
    }" at ${discountPercent}% off (policy cap: ${policy.maxDiscountPercent}%). Incremental value ₹${incrementalValueInr.toFixed(
      2
    )}.${requiresApproval ? " Exceeds auto-approve limit -> routed to human." : ""}`,
    discountPercent,
    incrementalValuePaise,
    requiresApproval,
    requiresHumanReview: false,
  };
}
