/**
 * Gemeenschappelijke, stille toegang tot een OpenAI-compatibele API.
 * Logt of print nooit de sleutel, alleen of die aanwezig is en welke provider.
 */
export interface LlmRuntime {
  provider: "openai" | "anthropic" | "openai-compatible";
  model: string;
  baseUrl: string;
  chat: (prompt: string, system: string) => Promise<string>;
}

function firstSet(...names: string[]): string | undefined {
  for (const name of names) {
    const v = process.env[name];
    if (v && v.trim()) return v;
  }
  return undefined;
}

export function describeLlmAvailability(): {
  keyPresent: boolean;
  sellerRequested: boolean;
  buyerRequested: boolean;
  provider?: string;
  model?: string;
} {
  const key = firstSet("OPENAI_API_KEY", "LLM_API_KEY", "ANTHROPIC_API_KEY");
  const flag = (v?: string) => {
    const s = (v ?? "").toLowerCase();
    return s === "1" || s === "true" || s === "yes";
  };
  const anyLlm = flag(process.env.ARENA_LLM);
  return {
    keyPresent: Boolean(key),
    sellerRequested: anyLlm || flag(process.env.ARENA_LLM_SELLER),
    buyerRequested: anyLlm || flag(process.env.ARENA_LLM_BUYER),
    provider: key
      ? process.env.ANTHROPIC_API_KEY && !process.env.OPENAI_API_KEY && !process.env.LLM_API_KEY
        ? "anthropic"
        : process.env.LLM_API_URL
          ? "openai-compatible"
          : "openai"
      : undefined,
    model: process.env.ARENA_LLM_MODEL,
  };
}

export function tryCreateLlmRuntime(): LlmRuntime | undefined {
  const openaiKey = firstSet("OPENAI_API_KEY", "LLM_API_KEY");
  const anthropicKey = firstSet("ANTHROPIC_API_KEY");
  if (!openaiKey && !anthropicKey) return undefined;

  if (openaiKey && (process.env.OPENAI_API_KEY || process.env.LLM_API_KEY || !anthropicKey)) {
    const baseUrl = (process.env.LLM_API_URL ?? process.env.OPENAI_BASE_URL ?? "https://api.openai.com/v1").replace(
      /\/$/,
      "",
    );
    const model = process.env.ARENA_LLM_MODEL ?? "gpt-4o-mini";
    return {
      provider: process.env.LLM_API_URL ? "openai-compatible" : "openai",
      model,
      baseUrl,
      chat: async (prompt, system) => {
        const res = await fetch(`${baseUrl}/chat/completions`, {
          method: "POST",
          headers: { Authorization: `Bearer ${openaiKey}`, "Content-Type": "application/json" },
          body: JSON.stringify({
            model,
            temperature: 0.4,
            messages: [
              { role: "system", content: system },
              { role: "user", content: prompt },
            ],
          }),
        });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const body = (await res.json()) as { choices?: { message?: { content?: string } }[] };
        const content = body.choices?.[0]?.message?.content;
        if (!content) throw new Error("Leeg LLM-antwoord.");
        return content;
      },
    };
  }

  const model = process.env.ARENA_LLM_MODEL ?? "claude-sonnet-4-20250514";
  return {
    provider: "anthropic",
    model,
    baseUrl: "https://api.anthropic.com/v1",
    chat: async (prompt, system) => {
      const res = await fetch("https://api.anthropic.com/v1/messages", {
        method: "POST",
        headers: {
          "x-api-key": anthropicKey!,
          "anthropic-version": "2023-06-01",
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          model,
          max_tokens: 600,
          system,
          messages: [{ role: "user", content: prompt }],
        }),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const body = (await res.json()) as { content?: { type: string; text?: string }[] };
      const content = body.content?.find((c) => c.type === "text")?.text;
      if (!content) throw new Error("Leeg LLM-antwoord.");
      return content;
    },
  };
}
