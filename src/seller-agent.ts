/**
 * Verkoper-agent: A2A-server (Agent Card + JSON-RPC) én een x402-betaalde
 * data-API. Onderhandeling is regelgebaseerd; na een deal wordt de lookup
 * pas vrijgegeven als de koper via x402 heeft betaald.
 */
import { randomUUID } from "node:crypto";
import express from "express";
import type { Server } from "node:http";
import {
  A2A_PROTOCOL_VERSION,
  AGENT_CARD_PATH,
  type AgentCard,
  type Message,
} from "@a2a-js/sdk";
import {
  AgentEvent,
  AgentExecutor,
  DefaultRequestHandler,
  ExecutionEventBus,
  InMemoryTaskStore,
  RequestContext,
} from "@a2a-js/sdk/server";
import { agentCardHandler, jsonRpcHandler, UserBuilder } from "@a2a-js/sdk/server/express";
import { HTTPFacilitatorClient } from "@x402/core/server";
import { paymentMiddleware, x402ResourceServer } from "@x402/express";
import { ExactEvmScheme } from "@x402/evm/exact/server";
import { catalogSummary, findCompany, type CompanyRecord } from "./catalog.js";
import {
  LIST_PRICE_USD,
  NETWORK,
  SELLER_MIN_PRICE_USD,
  SELLER_PORT,
  facilitatorUrl,
  sellerBaseUrl,
  usd,
} from "./config.js";
import { log } from "./log.js";
import { agentMessage, extractPayload, type NegotiationMessage } from "./protocol.js";
import type { Address } from "viem";

export interface Deal {
  id: string;
  query: string;
  priceUsd: number;
  company: CompanyRecord;
}

export interface SellerServer {
  url: string;
  close: () => Promise<void>;
  deals: Map<string, Deal>;
}

class SellerExecutor implements AgentExecutor {
  constructor(
    private readonly deals: Map<string, Deal>,
    private readonly baseUrl: string,
  ) {}

  cancelTask = async (): Promise<void> => {};

  async execute(requestContext: RequestContext, eventBus: ExecutionEventBus): Promise<void> {
    const incoming = requestContext.userMessage;
    const payload = extractPayload(incoming);
    const contextId = requestContext.contextId;
    log.verkoper(`A2A-bericht ontvangen (${payload?.type ?? "onbekend"}).`);

    const reply = this.handle(payload, contextId);
    eventBus.publish(AgentEvent.message(reply));
    eventBus.finished();
  }

  private handle(payload: NegotiationMessage | undefined, contextId: string): Message {
    if (!payload) {
      return agentMessage(contextId, { type: "reject", reason: "Geen JSON-payload gevonden." }, "Ik begreep het bericht niet.");
    }

    switch (payload.type) {
      case "catalog":
        log.verkoper("Catalogus opgevraagd (gratis, alleen namen).");
        return agentMessage(
          contextId,
          {
            type: "catalog",
          } as NegotiationMessage,
          `Beschikbare bedrijven (alleen namen, details zijn betaald):\n${JSON.stringify(catalogSummary(), null, 2)}`,
        );

      case "quote_request": {
        const company = findCompany(payload.query);
        if (!company) {
          log.verkoper(`Geen record voor "${payload.query}".`);
          return agentMessage(
            contextId,
            { type: "not_found", query: payload.query },
            `Ik heb geen data voor "${payload.query}".`,
          );
        }
        log.verkoper(
          `Offerte voor "${company.naam}": vraagprijs ${usd(LIST_PRICE_USD)}, minimum ${usd(SELLER_MIN_PRICE_USD)}.`,
        );
        return agentMessage(
          contextId,
          {
            type: "offer",
            query: payload.query,
            listPriceUsd: LIST_PRICE_USD,
            minPriceUsd: SELLER_MIN_PRICE_USD,
            currency: "USDC",
            network: NETWORK,
          },
          `Ik heb data over ${company.naam}. Prijs: ${usd(LIST_PRICE_USD)} USDC per opvraging (minimum ${usd(SELLER_MIN_PRICE_USD)}).`,
        );
      }

      case "counter": {
        const company = findCompany(payload.query);
        if (!company) {
          return agentMessage(
            contextId,
            { type: "not_found", query: payload.query },
            `Ik heb geen data voor "${payload.query}".`,
          );
        }
        if (payload.offerPriceUsd + 1e-9 < SELLER_MIN_PRICE_USD) {
          log.verkoper(`Tegenbod ${usd(payload.offerPriceUsd)} is te laag (minimum ${usd(SELLER_MIN_PRICE_USD)}).`);
          return agentMessage(
            contextId,
            { type: "reject", reason: `Minimumprijs is ${usd(SELLER_MIN_PRICE_USD)}.` },
            `Dat is te laag. Ik ga niet onder ${usd(SELLER_MIN_PRICE_USD)}.`,
          );
        }
        const deal = this.openDeal(payload.query, payload.offerPriceUsd, company);
        log.verkoper(`Akkoord op ${usd(deal.priceUsd)}. Deal ${deal.id} → ${dealUrl(this.baseUrl, deal.id)}`);
        return this.dealMessage(contextId, deal);
      }

      default:
        return agentMessage(
          contextId,
          { type: "reject", reason: `Onverwacht berichttype: ${payload.type}` },
          "Dat berichttype verwachtte ik niet.",
        );
    }
  }

  private openDeal(query: string, priceUsd: number, company: CompanyRecord): Deal {
    const deal: Deal = { id: randomUUID(), query, priceUsd, company };
    this.deals.set(deal.id, deal);
    return deal;
  }

  private dealMessage(contextId: string, deal: Deal): Message {
    const paymentUrl = dealUrl(this.baseUrl, deal.id);
    return agentMessage(
      contextId,
      {
        type: "deal",
        query: deal.query,
        priceUsd: deal.priceUsd,
        currency: "USDC",
        network: NETWORK,
        dealId: deal.id,
        paymentUrl,
      },
      `Akkoord voor ${usd(deal.priceUsd)} USDC. Haal de data op via x402 op ${paymentUrl}.`,
    );
  }
}

function dealUrl(baseUrl: string, dealId: string): string {
  return `${baseUrl}/data/${dealId}`;
}

function buildAgentCard(baseUrl: string, name?: string, description?: string): AgentCard {
  return {
    name: name ?? "Belgische Bedrijfsdata-agent",
    description:
      description ??
      "Verkoopt fictieve Belgische bedrijfsdata per opvraging. Onderhandelt via A2A en incasseert via x402 (USDC op Base Sepolia, of een lokale mock-facilitator).",
    supportedInterfaces: [
      {
        url: `${baseUrl}/`,
        protocolBinding: "JSONRPC",
        tenant: "",
        protocolVersion: A2A_PROTOCOL_VERSION,
      },
    ],
    provider: {
      organization: "Agent Payments Demo",
      url: baseUrl,
    },
    version: "1.0.0",
    documentationUrl: `${baseUrl}/`,
    capabilities: {
      streaming: false,
      pushNotifications: false,
      extensions: [],
      extendedAgentCard: false,
    },
    securitySchemes: {},
    securityRequirements: [],
    defaultInputModes: ["text", "application/json"],
    defaultOutputModes: ["text", "application/json"],
    skills: [
      {
        id: "company-lookup",
        name: "Bedrijfsdata per opvraging",
        description:
          "Vraag een offerte voor één bedrijf, onderhandel een prijs in USDC, en betaal de lookup via x402.",
        tags: ["data", "payments", "x402", "belgium"],
        examples: ["catalog", "quote Koffiehuis Antwerpen BV"],
        inputModes: ["application/json"],
        outputModes: ["application/json", "text"],
        securityRequirements: [],
      },
    ],
    signatures: [],
  };
}

export async function startSeller(opts: {
  port?: number;
  baseUrl?: string;
  sellerAddress: Address;
  facilitator?: string;
  name?: string;
  description?: string;
  createExecutor?: (deals: Map<string, Deal>, baseUrl: string) => AgentExecutor;
}): Promise<SellerServer> {
  const port = opts.port ?? SELLER_PORT;
  // Alleen een expliciete port/baseUrl wijzigt het adres; de originele demo blijft SELLER_URL volgen.
  const baseUrl = opts.baseUrl ?? (opts.port != null ? `http://127.0.0.1:${opts.port}` : sellerBaseUrl());
  const facUrl = opts.facilitator ?? facilitatorUrl();
  const deals = new Map<string, Deal>();

  const card = buildAgentCard(baseUrl, opts.name, opts.description);
  const executor = opts.createExecutor
    ? opts.createExecutor(deals, baseUrl)
    : new SellerExecutor(deals, baseUrl);
  const handler = new DefaultRequestHandler(card, new InMemoryTaskStore(), executor);

  const facilitatorClient = new HTTPFacilitatorClient({ url: facUrl });
  const resourceServer = new x402ResourceServer(facilitatorClient).register(NETWORK, new ExactEvmScheme());

  const app = express();

  app.get("/health", (_req, res) => {
    res.json({ status: "ok", agent: card.name, facilitator: facUrl });
  });

  app.use(`/${AGENT_CARD_PATH}`, agentCardHandler({ agentCardProvider: handler }));

  app.use(
    paymentMiddleware(
      {
        "GET /data/:dealId": {
          accepts: {
            scheme: "exact",
            price: (ctx) => {
              const dealId = ctx.path.split("/").filter(Boolean).pop() ?? "";
              const deal = deals.get(dealId);
              if (!deal) return usd(LIST_PRICE_USD);
              return usd(deal.priceUsd);
            },
            network: NETWORK,
            payTo: opts.sellerAddress,
          },
          description: "Betaalde bedrijfslookup na A2A-onderhandeling",
          mimeType: "application/json",
        },
      },
      resourceServer,
    ),
  );

  app.get("/data/:dealId", (req, res) => {
    const deal = deals.get(req.params.dealId);
    if (!deal) {
      res.status(404).json({ error: "Onbekende of verlopen deal." });
      return;
    }
    log.verkoper(`Data vrijgegeven voor deal ${deal.id} (${deal.company.naam}) na x402-betaling.`);
    res.json({
      bron: "fictieve demo-dataset, geen echte KBO-data",
      betaald: usd(deal.priceUsd),
      netwerk: NETWORK,
      record: deal.company,
    });
  });

  app.use(jsonRpcHandler({ requestHandler: handler, userBuilder: UserBuilder.noAuthentication }));

  const server: Server = await new Promise((resolve, reject) => {
    const s = app.listen(port, "127.0.0.1", () => resolve(s));
    s.on("error", reject);
  });

  log.verkoper(`A2A-agent luistert op ${baseUrl}`);
  log.verkoper(`Agent Card: ${baseUrl}/${AGENT_CARD_PATH}`);
  log.verkoper(`Facilitator: ${facUrl}`);

  return {
    url: baseUrl,
    deals,
    close: () =>
      new Promise((resolve, reject) => {
        server.close((err) => (err ? reject(err) : resolve()));
      }),
  };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const { loadWallets } = await import("./wallets.js");
  const wallets = loadWallets();
  await startSeller({ sellerAddress: wallets.sellerAddress });
}
