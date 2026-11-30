/**
 * Start de mock-facilitator, de verkoper-agent, en draait daarna drie scenario's
 * met de koper-agent: twee geslaagde aankopen en één weigering door het beleid.
 *
 *   npm install
 *   npm start
 */
import { createBuyerAgent } from "./buyer-agent.js";
import { isMockMode, usd, MAX_PER_REQUEST_USD, MAX_TOTAL_USD, facilitatorUrl } from "./config.js";
import { log } from "./log.js";
import { startMockFacilitator, type MockFacilitator } from "./mock-facilitator.js";
import { SpendingPolicy } from "./policy.js";
import { startSeller, type SellerServer } from "./seller-agent.js";
import { loadWallets } from "./wallets.js";

async function waitForHealth(url: string, label: string, attempts = 30): Promise<void> {
  for (let i = 0; i < attempts; i++) {
    try {
      const res = await fetch(`${url}/health`);
      if (res.ok) return;
    } catch {
      // nog niet klaar
    }
    await new Promise((r) => setTimeout(r, 150));
  }
  throw new Error(`${label} werd niet bereikbaar op ${url}/health`);
}

async function main(): Promise<void> {
  console.log("\n=== Agent Payments Demo (A2A + x402) ===\n");
  if (isMockMode()) {
    log.info(
      "Modus: LOKALE MOCK-FACILITATOR. Er wordt geen testnet- of mainnet-geld verplaatst. " +
        "Zet X402_MODE=testnet + gefinancierde wallets voor echte Base Sepolia USDC (zie README).",
    );
  } else {
    log.info(`Modus: TESTNET. Facilitator = ${facilitatorUrl()}. Alleen test-USDC op Base Sepolia.`);
  }

  const wallets = loadWallets();
  log.info(`Koper-wallet:  ${wallets.buyer.address}`);
  log.info(`Verkoper-adres: ${wallets.sellerAddress}`);

  let facilitator: MockFacilitator | undefined;
  let seller: SellerServer | undefined;

  try {
    if (isMockMode()) {
      facilitator = await startMockFacilitator();
      await waitForHealth(facilitator.url, "Mock-facilitator");
    }

    seller = await startSeller({
      sellerAddress: wallets.sellerAddress,
      facilitator: facilitator?.url ?? facilitatorUrl(),
    });
    await waitForHealth(seller.url, "Verkoper-agent");

    const policy = new SpendingPolicy(MAX_PER_REQUEST_USD, MAX_TOTAL_USD);
    log.beleid(`Beleid van de koper: ${policy.describe()}.`);

    const buyer = await createBuyerAgent({
      sellerUrl: seller.url,
      account: wallets.buyer,
      policy,
    });
    await buyer.discover();

    log.info("— Scenario 1: catalogus (gratis) —");
    await buyer.requestCatalog();

    const queries = ["Koffiehuis Antwerpen BV", "Noordzee Data NV", "Schelde Logistics BV"];

    log.info("— Scenario 2 en 3: twee lookups die binnen het beleid horen te passen —");
    const results = [];
    for (const query of queries.slice(0, 2)) {
      results.push(await buyer.buyLookup(query));
    }

    log.info("— Scenario 4: derde lookup, bedoeld om op het totaalplafond te stuiten —");
    results.push(await buyer.buyLookup(queries[2]!));

    console.log("\n=== Samenvatting ===\n");
    for (const r of results) {
      if (r.ok) {
        const record = (r.data as { record?: { naam?: string } } | undefined)?.record;
        log.ok(`${r.query}: betaald ${usd(r.priceUsd)} — ${record?.naam ?? "data ontvangen"}`);
      } else {
        log.fout(`${r.query}: ${r.reason}`);
      }
    }
    console.log("");
    log.beleid(policy.summary());

    if (facilitator) {
      log.mock(`Ledger (${facilitator.ledger.length} mock-settlements):`);
      for (const entry of facilitator.ledger) {
        const amount =
          entry.amount && /^\d+$/.test(entry.amount)
            ? `${entry.amount} atomic (~$${(Number(entry.amount) / 1_000_000).toFixed(2)})`
            : (entry.amount ?? "?");
        log.mock(`  ${entry.mockTx}  payer=${entry.payer ?? "?"}  amount=${amount}  payTo=${entry.payTo ?? "?"}`);
      }
    }

    const okCount = results.filter((r) => r.ok).length;
    const failCount = results.filter((r) => !r.ok).length;
    if (okCount < 2 || failCount < 1) {
      throw new Error(
        `Onverwachte uitkomst: verwacht minstens 2 geslaagde betalingen en 1 beleidsweigering, kreeg ${okCount} ok / ${failCount} fout.`,
      );
    }
    log.ok("Demo geslaagd: ontdekken, onderhandelen, betalen en beleidsweigering werken.");
  } finally {
    await seller?.close();
    await facilitator?.close();
  }
}

main().catch((err) => {
  log.fout(err instanceof Error ? (err.stack ?? err.message) : String(err));
  process.exit(1);
});
