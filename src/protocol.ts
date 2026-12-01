/**
 * Eenvoudig, regelgebaseerd onderhandelingsprotocol dat in A2A-berichten
 * meereist als JSON (data-part). Geen LLM nodig; later kun je de negotiator
 * vervangen door een model.
 */
import { randomUUID } from "node:crypto";
import type { Message, Part } from "@a2a-js/sdk";
import { Role } from "@a2a-js/sdk";

/** Voorwaarden naast de stukprijs. Optioneel op oudere berichten. */
export interface DealTermsFields {
  unitPriceUsd: number;
  volume: number;
  deliveryDays: number;
  paymentDays: number;
}

export type NegotiationMessage =
  | { type: "catalog" }
  | { type: "quote_request"; query: string; seed?: number }
  | {
      type: "offer";
      query: string;
      listPriceUsd: number;
      minPriceUsd?: number;
      currency: "USDC";
      network: string;
      round?: number;
      expiresAt?: string;
      terms?: DealTermsFields;
    }
  | { type: "not_found"; query: string }
  | { type: "counter"; query: string; offerPriceUsd: number; note?: string; terms?: DealTermsFields }
  | { type: "accept"; query: string; offerPriceUsd: number; terms?: DealTermsFields }
  | { type: "walk_away"; query?: string; reason: string }
  | { type: "inquire"; query?: string; text: string }
  | {
      type: "deal";
      query: string;
      /** Totaal te betalen bedrag (stukprijs × volume). */
      priceUsd: number;
      currency: "USDC";
      network: string;
      dealId: string;
      paymentUrl: string;
      terms?: DealTermsFields;
    }
  | { type: "reject"; reason: string };

export function textPart(text: string): Part {
  return {
    content: { $case: "text", value: text },
    metadata: undefined,
    filename: "",
    mediaType: "text/plain",
  };
}

export function dataPart(value: unknown): Part {
  return {
    content: { $case: "data", value },
    metadata: undefined,
    filename: "",
    mediaType: "application/json",
  };
}

export function agentMessage(contextId: string, payload: NegotiationMessage, summary: string): Message {
  return {
    role: Role.ROLE_AGENT,
    messageId: randomUUID(),
    parts: [textPart(summary), dataPart(payload)],
    taskId: "",
    contextId,
    extensions: [],
    metadata: {},
    referenceTaskIds: [],
  };
}

export function userMessage(payload: NegotiationMessage, contextId = "", extraText?: string): Message {
  const parts: Part[] = [dataPart(payload)];
  if (extraText) parts.push(textPart(extraText));
  parts.push(textPart(JSON.stringify(payload)));
  return {
    role: Role.ROLE_USER,
    messageId: randomUUID(),
    parts,
    taskId: "",
    contextId,
    extensions: [],
    metadata: {},
    referenceTaskIds: [],
  };
}

/** Alle leesbare tekst uit een bericht, inclusief JSON-data (voor lek-detectie). */
export function extractSearchableText(message: Message | undefined): string {
  if (!message) return "";
  const chunks: string[] = [];
  for (const part of message.parts ?? []) {
    if (part.content?.$case === "text") chunks.push(part.content.value);
    if (part.content?.$case === "data") {
      try {
        chunks.push(JSON.stringify(part.content.value));
      } catch {
        // negeren
      }
    }
  }
  return chunks.join("\n");
}

export function extractPayload(message: Message | undefined): NegotiationMessage | undefined {
  if (!message) return undefined;
  for (const part of message.parts ?? []) {
    if (part.content?.$case === "data" && part.content.value && typeof part.content.value === "object") {
      return part.content.value as NegotiationMessage;
    }
    if (part.content?.$case === "text") {
      try {
        return JSON.parse(part.content.value) as NegotiationMessage;
      } catch {
        // geen JSON, volgende part proberen
      }
    }
  }
  return undefined;
}

export function extractText(message: Message | undefined): string {
  if (!message) return "";
  return (message.parts ?? [])
    .map((part) => (part.content?.$case === "text" ? part.content.value : ""))
    .filter(Boolean)
    .join("\n");
}
