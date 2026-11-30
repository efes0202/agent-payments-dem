/** Gedeelde configuratie voor de educatieve A2A + x402-demo. */

export const NETWORK = "eip155:84532" as const; // Base Sepolia (CAIP-2)
export const USDC_BASE_SEPOLIA = "0x036CbD53842c5426634e7929541eC2318f3dCF7e";

export const SELLER_PORT = Number(process.env.SELLER_PORT ?? 4100);
export const FACILITATOR_PORT = Number(process.env.FACILITATOR_PORT ?? 4020);

export const X402_MODE = (process.env.X402_MODE ?? "mock").toLowerCase();

/** Officiële testnet-facilitator; alleen gebruikt als X402_MODE=testnet. */
export const TESTNET_FACILITATOR_URL =
  process.env.FACILITATOR_URL ?? "https://x402.org/facilitator";

export const LIST_PRICE_USD = 0.1;
export const SELLER_MIN_PRICE_USD = 0.05;
export const MAX_PER_REQUEST_USD = Number(process.env.MAX_PER_REQUEST ?? 0.08);
export const MAX_TOTAL_USD = Number(process.env.MAX_TOTAL ?? 0.15);

export function sellerBaseUrl(): string {
  return process.env.SELLER_URL ?? `http://127.0.0.1:${SELLER_PORT}`;
}

export function facilitatorUrl(): string {
  if (X402_MODE === "testnet") return TESTNET_FACILITATOR_URL;
  return process.env.MOCK_FACILITATOR_URL ?? `http://127.0.0.1:${FACILITATOR_PORT}`;
}

export function isMockMode(): boolean {
  return X402_MODE !== "testnet";
}

export function usd(amount: number): string {
  return `$${amount.toFixed(2)}`;
}
