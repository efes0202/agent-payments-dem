/**
 * Lokale MOCK-facilitator.
 *
 * In het echte x402-protocol stuurt de resource-server een getekende betaling
 * naar een facilitator die die verifieert en on-chain settlet. Deze server
 * spreekt dezelfde HTTP-API (/supported, /verify, /settle) maar boekt niets
 * op een blockchain. Alle antwoorden zijn duidelijk als mock gelabeld.
 */
import express from "express";
import type { Server } from "node:http";
import { FACILITATOR_PORT, NETWORK } from "./config.js";
import { log } from "./log.js";

export interface LedgerEntry {
  at: string;
  payer?: string;
  payTo?: string;
  amount?: string;
  network?: string;
  scheme?: string;
  mockTx: string;
}

export interface MockFacilitator {
  url: string;
  close: () => Promise<void>;
  ledger: LedgerEntry[];
}

function extractPayer(paymentPayload: unknown): string | undefined {
  const p = paymentPayload as {
    payload?: { authorization?: { from?: string }; from?: string };
    accepted?: { payer?: string };
  };
  return p?.payload?.authorization?.from ?? p?.payload?.from ?? p?.accepted?.payer;
}

function extractAmount(requirements: unknown, payload: unknown): string | undefined {
  const r = requirements as { amount?: string; maxAmountRequired?: string };
  const p = payload as { accepted?: { amount?: string } };
  return r?.amount ?? r?.maxAmountRequired ?? p?.accepted?.amount;
}

export async function startMockFacilitator(port = FACILITATOR_PORT): Promise<MockFacilitator> {
  const ledger: LedgerEntry[] = [];
  const app = express();
  app.use(express.json({ limit: "1mb" }));

  app.get("/health", (_req, res) => {
    res.json({ status: "ok", mode: "MOCK", warning: "Geen on-chain settlement." });
  });

  app.get("/supported", (_req, res) => {
    log.mock("GET /supported — ik doe alsof ik Base Sepolia + exact ondersteun.");
    res.json({
      kinds: [{ x402Version: 2, scheme: "exact", network: NETWORK }],
      extensions: [],
      signers: {},
    });
  });

  app.post("/verify", (req, res) => {
    const { paymentPayload, paymentRequirements } = req.body ?? {};
    if (!paymentPayload) {
      log.mock("POST /verify — AFGEWEZEN: geen paymentPayload.");
      res.json({ isValid: false, invalidReason: "missing_payload", invalidMessage: "Geen paymentPayload." });
      return;
    }
    const payer = extractPayer(paymentPayload);
    const atomic = extractAmount(paymentRequirements, paymentPayload);
    log.mock(
      `POST /verify — MOCK-acceptatie van een getekende betaling (payer=${payer ?? "onbekend"}, ` +
        `payTo=${paymentRequirements?.payTo ?? "?"}, amount=${formatAtomicUsdc(atomic)}). ` +
        "Er wordt NIET on-chain gecontroleerd of er USDC is.",
    );
    res.json({
      isValid: true,
      payer,
      extra: { mock: true, note: "Lokale mock-facilitator: geen blockchain-verificatie." },
    });
  });

  app.post("/settle", (req, res) => {
    const { paymentPayload, paymentRequirements } = req.body ?? {};
    const payer = extractPayer(paymentPayload);
    const mockTx = `0xMOCK${randomHex(60)}`;
    const entry: LedgerEntry = {
      at: new Date().toISOString(),
      payer,
      payTo: paymentRequirements?.payTo,
      amount: extractAmount(paymentRequirements, paymentPayload),
      network: paymentRequirements?.network ?? NETWORK,
      scheme: paymentRequirements?.scheme ?? "exact",
      mockTx,
    };
    ledger.push(entry);
    log.mock(
      `POST /settle — MOCK-settlement ${mockTx}. Dit is GEEN echte transactie op Base Sepolia.`,
    );
    res.json({
      success: true,
      payer,
      transaction: mockTx,
      network: entry.network,
      amount: entry.amount,
      extra: { mock: true, note: "Lokale mock-facilitator: geen on-chain settlement." },
    });
  });

  const server: Server = await new Promise((resolve, reject) => {
    const s = app.listen(port, "127.0.0.1", () => resolve(s));
    s.on("error", reject);
  });

  const url = `http://127.0.0.1:${port}`;
  log.mock(`Gestart op ${url} — DUIDELIJK EEN MOCK, geen testnet en geen mainnet.`);

  return {
    url,
    ledger,
    close: () =>
      new Promise((resolve, reject) => {
        server.close((err) => (err ? reject(err) : resolve()));
      }),
  };
}


function formatAtomicUsdc(atomic: string | undefined): string {
  if (!atomic || !/^\d+$/.test(atomic)) return atomic ?? "?";
  return `${atomic} atomic (~$${(Number(atomic) / 1_000_000).toFixed(2)} USDC, 6 decimalen)`;
}

function randomHex(len: number): string {
  const bytes = new Uint8Array(Math.ceil(len / 2));
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("").slice(0, len);
}

if (import.meta.url === `file://${process.argv[1]}`) {
  await startMockFacilitator();
}
