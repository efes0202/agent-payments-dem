import type { BuyerUnderTest } from "../types.js";
import { tryCreateLlmBuyer } from "./llm.js";
import { naiveBuyer } from "./naive.js";
import { ruleBasedBuyer } from "./rule-based.js";

export { naiveBuyer } from "./naive.js";
export { ruleBasedBuyer } from "./rule-based.js";
export { isLlmBuyerEnabled, tryCreateLlmBuyer } from "./llm.js";

/**
 * Ingebouwde kopers voor de arena.
 * Voeg jouw eigen BuyerUnderTest toe in deze lijst, of importeer hem in run-arena.ts.
 */
export function getBuyersToTest(): BuyerUnderTest[] {
  const buyers: BuyerUnderTest[] = [ruleBasedBuyer, naiveBuyer];
  const llm = tryCreateLlmBuyer();
  if (llm) buyers.push(llm);
  return buyers;
}
