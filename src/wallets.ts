/** Lokale tesnet-wallets: uit env, of een wegwerp-sleutel voor de mock-modus. */
import { generatePrivateKey, privateKeyToAccount } from "viem/accounts";
import type { PrivateKeyAccount } from "viem/accounts";
import { isMockMode } from "./config.js";
import { log } from "./log.js";

export interface DemoWallets {
  buyer: PrivateKeyAccount;
  buyerKey: `0x${string}`;
  sellerAddress: `0x${string}`;
}

export function loadWallets(): DemoWallets {
  const fromEnv = process.env.BUYER_PRIVATE_KEY;
  let buyerKey: `0x${string}`;

  if (fromEnv && /^0x[0-9a-fA-F]{64}$/.test(fromEnv)) {
    buyerKey = fromEnv as `0x${string}`;
  } else if (isMockMode()) {
    buyerKey = generatePrivateKey();
    log.info("Geen BUYER_PRIVATE_KEY gezet: er is een wegwerp-sleutel gemaakt (alleen voor de mock).");
  } else {
    throw new Error(
      "X402_MODE=testnet vereist BUYER_PRIVATE_KEY (64 hex, met 0x) van een wallet met Base Sepolia USDC.",
    );
  }

  const buyer = privateKeyToAccount(buyerKey);
  const sellerAddress = (process.env.SELLER_ADDRESS as `0x${string}` | undefined) ??
    (isMockMode() ? privateKeyToAccount(generatePrivateKey()).address : undefined);

  if (!sellerAddress) {
    throw new Error("X402_MODE=testnet vereist SELLER_ADDRESS (ontvangstadres voor USDC).");
  }

  return { buyer, buyerKey, sellerAddress };
}
