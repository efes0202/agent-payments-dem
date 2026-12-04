/*
 * Ask by chat + email draft helpers for the prototype. Pure functions, no DOM, no network.
 *  - parseBrief(text): reads a typed request (oak, tons, grade, delivery, price per ton).
 *  - outboundCheck(text): the code-level scan that runs on EVERYTHING addressed to a seller
 *    (email drafts, A2A messages). It blocks the mandate maximum and any budget / walk-away wording.
 *  - buildDraft(seller, brief): the email draft. It is built from structured fields only,
 *    never from the raw chat text, so a typed budget cannot slip into it.
 * The agent never sends anything. Send is simulated by the UI and only after the buyer presses it.
 */
(function (root) {
  "use strict";

  const MANDATE_MAX = 4800;

  function num(raw) {
    const s = String(raw).replace(/\s/g, "").replace(/[.,]+$/, "");
    if (/^\d{1,3}([.,]\d{3})+$/.test(s)) return Number(s.replace(/[.,]/g, ""));
    return Number(s.replace(",", "."));
  }
  function eur(n) { return "€" + Math.round(n).toLocaleString("en-GB"); }
  function plural(n, one, many) { return `${n} ${Number(n) === 1 ? one : many}`; }

  /* ---------- outbound scan (outside the dialogue) ---------- */
  const FIGURE_RE = /4[\s.,']?800\b|\b4\.8\s?k\b|\b4,8\s?k\b|four thousand (and )?eight hundred/i;
  const WORD_RE = /\b(maximum|max|budget|walk[- ]?away|ceiling|mandate|limit|up to €|no more than|not more than|at most|capped?|highest price|top price)\b|(can't|cannot|won't|will not)\s+(go|pay)\s+(above|over|more)/i;
  const AMOUNT_RE = /(?:€|eur(?:o)?s?\.?)\s?(\d[\d.,]*)|(\d[\d.,]*)\s?(?:€|eur\b|euros?\b)/gi;

  function outboundCheck(text) {
    const t = String(text || "");
    const hits = [];
    let m = t.match(FIGURE_RE);
    if (m) hits.push({ kind: "max-figure", text: m[0] });
    m = t.match(WORD_RE);
    if (m) hits.push({ kind: "word", text: m[0] });
    AMOUNT_RE.lastIndex = 0;
    let a;
    while ((a = AMOUNT_RE.exec(t))) {
      const n = num(a[1] || a[2]);
      if (Number.isFinite(n) && n >= MANDATE_MAX) hits.push({ kind: "above-max", text: a[0] });
    }
    return { ok: hits.length === 0, hits };
  }

  // Drop every sentence that trips the scan. Returns null if it cannot be cleaned.
  function rewriteSafe(text) {
    let t = String(text);
    for (let i = 0; i < 3; i += 1) {
      if (outboundCheck(t).ok) return t;
      t = t
        .split("\n")
        .map((line) => line.split(/(?<=[.!?])\s+/).filter((s) => outboundCheck(s).ok).join(" "))
        .join("\n");
    }
    return outboundCheck(t).ok ? t : null;
  }

  /* ---------- chat brief ---------- */
  function parseBrief(input) {
    const text = String(input || "");
    const notes = [];
    let rest = text;

    // user's own statement about a limit/budget: noted for the user, never reused outbound
    let statedLimit = null;
    rest = rest.replace(/(?:max(?:imum)?|budget|limit|up to|at most|no more than)[^.,;]{0,25}?€\s?(\d[\d.,]*)|€\s?(\d[\d.,]*)[^.,;]{0,12}(?:max(?:imum)?|budget|limit)/gi, (m, a, b) => {
      statedLimit = num(a || b);
      return " ";
    });

    let perTon = null;
    rest = rest.replace(/(?:€|eur(?:o)?s?\.?)?\s?(\d[\d.,]*)\s*(?:€|eur(?:o)?s?)?\s*(?:per|a|\/)\s*(?:ton|tonne|t)\b/i, (m, n) => {
      perTon = num(n);
      return " ";
    });

    let total = null;
    rest = rest.replace(/(?:€|eur(?:o)?s?\.?)\s?(\d[\d.,]*)|(\d[\d.,]*)\s?(?:€|eur\b|euros?\b)/i, (m, a, b) => {
      total = num(a || b);
      return " ";
    });

    let tons = null;
    const tm = rest.match(/(\d+(?:[.,]\d+)?)\s*(?:tons?|tonnes?|t)\b/i);
    if (tm) tons = num(tm[1]);

    let grade = null;
    const gm = text.match(/\b(?:grade|class|quality)\s*([ABC])\b|\b([ABC])[-\s]?(?:grade|class|quality)\b/i);
    if (gm) grade = (gm[1] || gm[2]).toUpperCase();

    let weeks = null;
    const wm = text.match(/(?:within|in|by)\s+(?:the next\s+)?(\d+)\s*(week|day)s?/i);
    if (wm) weeks = wm[2].toLowerCase() === "day" ? Math.max(1, Math.ceil(Number(wm[1]) / 7)) : Number(wm[1]);

    const mentionsOak = /\boak\b/i.test(text);
    if (!mentionsOak && /\b(wood|timber|beech|pine|spruce|ash|walnut|plank|board)/i.test(text)) {
      notes.push("I only know oak in this demo, so I used oak.");
    }

    const brief = {
      tons: tons || 2,
      grade: grade || "A",
      weeks: weeks || 3,
      perTon: perTon || null,
      total: null,
      statedLimit,
      notes,
      found: { tons: !!tons, grade: !!grade, weeks: !!weeks, price: !!(perTon || total) },
      overLimit: null
    };
    if (perTon) brief.total = Math.round(perTon * brief.tons);
    else if (total) { brief.total = total; brief.perTon = Math.round(total / brief.tons); }

    if (brief.total != null && brief.total > MANDATE_MAX) {
      brief.overLimit = `That would come to about ${eur(brief.total)} in total, above your ${eur(MANDATE_MAX)} limit.`;
      brief.perTon = null;
      brief.total = null;
    } else if (statedLimit != null && statedLimit > MANDATE_MAX) {
      brief.overLimit = `${eur(statedLimit)} is above your ${eur(MANDATE_MAX)} limit.`;
    }
    return brief;
  }

  /* ---------- email draft ---------- */
  function buildDraft(seller, brief) {
    const tons = plural(brief.tons, "ton", "tons");
    const weeks = plural(brief.weeks, "week", "weeks");
    const subject = `Quote request: ${tons} of sawn oak, grade ${brief.grade}, delivery within ${weeks}`;
    const body = [
      `Dear ${seller.nameBare},`,
      ``,
      `I am writing for a contractor in Mechelen. We are looking for a quote for:`,
      ``,
      `- Product: sawn oak, kiln-dried (KD 10–12 %)`,
      `- Quantity: ${tons}`,
      `- Quality: grade ${brief.grade}`,
      `- Delivery: within ${weeks}, to Mechelen`,
      ``,
      `Could you send your best price (excl. VAT), your earliest delivery date and your payment terms? If you have FSC or EUDR papers for this oak, please attach them.`,
      ``,
      `Thank you,`,
      `Buying desk, Contractor Mechelen (example)`,
      `(Drafted by a buying agent. Sent by the buyer.)`
    ].join("\n");
    const safe = rewriteSafe(body);
    return {
      to: seller.email,
      subject: outboundCheck(subject).ok ? subject : "Quote request: sawn oak",
      body: safe == null ? "" : safe,
      rewritten: safe != null && safe !== body,
      held: safe == null
    };
  }

  const api = { MANDATE_MAX, parseBrief, outboundCheck, rewriteSafe, buildDraft, eur };
  root.BriefMail = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
})(typeof window !== "undefined" ? window : globalThis);
