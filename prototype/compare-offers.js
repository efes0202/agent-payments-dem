/*
 * Compare offers: convert every quote to one delivered, incl. 21% VAT total.
 * Pure functions, no DOM, no network. The agent does not guess missing fields.
 * Incomplete offers are never ranked as cheapest. Comparison is for the buyer only.
 * Follow-up drafts are built from open questions only (never from the buyer's max).
 */
(function (root) {
  "use strict";

  const VAT_RATE = 0.21;
  const Brief = function () {
    return (typeof root !== "undefined" && root.BriefMail) ||
      (typeof require === "function" ? require("./brief-mail.js") : null);
  };

  function cents(n) {
    return Math.round(Number(n) * 100) / 100;
  }
  function eur2(n) {
    return "€" + cents(n).toLocaleString("en-GB", {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2
    });
  }
  function eur(n) {
    return "€" + Math.round(Number(n)).toLocaleString("en-GB");
  }
  function plural(n, one, many) {
    return `${n} ${Number(n) === 1 ? one : many}`;
  }

  /* ---------- example offers (all fictional, tagged Example in the UI) ---------- */

  // Agreed A2A deal, kept consistent with the existing screens: €4,180 excl. VAT, 2 tons, grade A.
  const A2A_EIK = {
    id: "eik",
    name: "Houthandel De Eik",
    city: "Lier",
    score: 94,
    source: "A2A",
    quoted: 4180,
    vat: "excl",
    delivery: "included",
    deliveryNote: "one delivery to Mechelen by 15 Dec 2026",
    grade: "A",
    quantityTons: 2,
    weeks: null,
    deliveryBy: "2026-12-15",
    deliveryLabel: "Tue 15 December 2026 · Mechelen",
    paymentTermDays: 0,
    paymentLabel: "Pay now",
    unitPriceExcl: 2.09,
    product: "Sawn oak, grade A, KD 10–12 %, FSC Mix Credit",
    quoteText: "Agreed via A2A: €4,180 excl. VAT for 2 tons of sawn oak, grade A. One delivery to Mechelen by 15 December 2026. Pay now (was 30 days), €470 off."
  };

  const EMAIL_EXAMPLES = {
    // Complete: already incl. VAT and delivery.
    peeters: {
      id: "peeters",
      name: "Zagerij Peeters",
      city: "Mol",
      score: 85,
      source: "email",
      email: "info@zagerij-peeters.example",
      quoted: 4950,
      vat: "incl",
      delivery: "included",
      deliveryNote: "delivery to Mechelen included",
      grade: "A",
      quantityTons: 2,
      weeks: 2,
      deliveryBy: null,
      deliveryLabel: "in 2 weeks · Mechelen",
      paymentTermDays: 30,
      paymentLabel: "30 days",
      product: "Sawn oak, kiln-dried (KD 10–12 %)",
      quoteText: "Our all-in price is €4,950 including 21% VAT and delivery to Mechelen, for 2 tons of sawn oak, grade A, in 2 weeks. Payment in 30 days."
    },
    // Incomplete: excl. VAT, no delivery cost mentioned. Must not be ranked, even though the raw figure looks low.
    claes: {
      id: "claes",
      name: "Houthandel Claes",
      city: "Hasselt",
      score: 79,
      source: "email",
      email: "verkoop@houthandel-claes.example",
      quoted: 3980,
      vat: "excl",
      delivery: null,
      grade: "A",
      quantityTons: 2,
      weeks: 3,
      deliveryBy: null,
      deliveryLabel: "in 3 weeks",
      paymentTermDays: 30,
      paymentLabel: "30 days",
      product: "Sawn oak, kiln-dried (KD 10–12 %)",
      quoteText: "Our price is €3,980 excl. VAT for 2 tons of sawn oak, grade A. We can deliver in 3 weeks. Payment in 30 days."
    },
    // Incomplete: delivery and VAT are clear, but the grade is missing. Price can be converted, yet it is not ranked.
    vandamme: {
      id: "vandamme",
      name: "Schrijnwerkerij Van Damme",
      city: "Kortrijk",
      score: 72,
      source: "email",
      email: "hallo@schrijnwerkerij-van-damme.example",
      quoted: 4280,
      vat: "excl",
      delivery: { amount: 95, vat: "excl" },
      deliveryNote: "delivery to Mechelen",
      grade: null,
      quantityTons: 2,
      weeks: 2,
      deliveryBy: null,
      deliveryLabel: "in 2 weeks · Mechelen",
      paymentTermDays: 30,
      paymentLabel: "30 days",
      product: "Sawn oak, kiln-dried (KD 10–12 %)",
      quoteText: "€4,280 excl. VAT for 2 tons of sawn oak, plus €95 excl. VAT for delivery to Mechelen, in 2 weeks. Payment in 30 days."
    },
    // Extra complete email quote (if this seller is picked): excl. VAT, delivery included, slower.
    lambrecht: {
      id: "lambrecht",
      name: "Eikenzagerij Lambrecht",
      city: "Tongeren",
      score: 70,
      source: "email",
      email: "offerte@eikenzagerij-lambrecht.example",
      quoted: 4320,
      vat: "excl",
      delivery: "included",
      deliveryNote: "delivery to Mechelen included",
      grade: "A",
      quantityTons: 2,
      weeks: 4,
      deliveryBy: null,
      deliveryLabel: "in 4 weeks · Mechelen",
      paymentTermDays: 30,
      paymentLabel: "30 days",
      product: "Sawn oak, kiln-dried (KD 10–12 %)",
      quoteText: "€4,320 excl. VAT for 2 tons of sawn oak, grade A, delivery to Mechelen included, in 4 weeks. Payment in 30 days."
    }
  };

  /* ---------- conversion ---------- */

  function deliveryCost(offer) {
    const d = offer && offer.delivery;
    if (d && typeof d === "object" && Number.isFinite(Number(d.amount))) {
      return { amount: cents(d.amount), vat: d.vat || null };
    }
    return null;
  }

  function questionsFor(offer) {
    const q = [];
    if (offer.vat !== "incl" && offer.vat !== "excl") {
      q.push({ field: "vat", ask: "Ask: is this price incl. or excl. VAT?" });
    }
    if (offer.delivery !== "included" && !deliveryCost(offer)) {
      q.push({ field: "delivery", ask: "Ask: is delivery included?" });
    }
    const del = deliveryCost(offer);
    if (del && del.vat !== "incl" && del.vat !== "excl") {
      q.push({ field: "delivery-vat", ask: "Ask: is the delivery cost incl. or excl. VAT?" });
    }
    if (!offer.grade) {
      q.push({ field: "grade", ask: "Ask: which grade is this quote for?" });
    }
    if (offer.weeks == null && !offer.deliveryBy) {
      q.push({ field: "date", ask: "Ask: when can you deliver?" });
    }
    if (!offer.quantityTons && !offer.quantityKg) {
      q.push({ field: "qty", ask: "Ask: what quantity is this quote for?" });
    }
    return q;
  }

  function addVat(amount, vat) {
    if (vat === "excl") return cents(amount * (1 + VAT_RATE));
    if (vat === "incl") return cents(amount);
    return null;
  }

  function vatAmount(amount, vat) {
    if (vat === "excl") return cents(amount * VAT_RATE);
    if (vat === "incl") return 0;
    return null;
  }

  function convert(offer) {
    const questions = questionsFor(offer);
    const priceReady = (offer.vat === "incl" || offer.vat === "excl")
      && (offer.delivery === "included" || (deliveryCost(offer) && (deliveryCost(offer).vat === "incl" || deliveryCost(offer).vat === "excl")));
    const complete = questions.length === 0;
    const steps = [];
    let comparable = null;
    let goodsIncl = null;

    if (offer.quoted != null && Number.isFinite(Number(offer.quoted))) {
      const quoted = cents(offer.quoted);
      if (offer.vat === "excl") steps.push({ kind: "quoted", text: `${eur2(quoted)} excl. VAT` });
      else if (offer.vat === "incl") steps.push({ kind: "quoted", text: `${eur2(quoted)} incl. VAT` });
      else steps.push({ kind: "quoted", text: `${eur2(quoted)} (VAT not stated)` });

      const del = deliveryCost(offer);
      if (offer.delivery === "included") {
        const note = offer.deliveryNote ? ` (${offer.deliveryNote})` : "";
        steps.push({ kind: "delivery", text: `delivery included as quoted${note}` });
        goodsIncl = addVat(quoted, offer.vat);
        if (offer.vat === "excl") {
          const vat = vatAmount(quoted, "excl");
          steps.push({ kind: "vat", text: `excl. VAT +21% (+${eur2(vat)})` });
        }
        if (goodsIncl != null) comparable = goodsIncl;
      } else if (del && (del.vat === "incl" || del.vat === "excl")) {
        const vatWord = del.vat === "excl" ? "excl. VAT" : "incl. VAT";
        steps.push({ kind: "delivery", text: `delivery added ${eur2(del.amount)} as quoted (${vatWord})` });
        const goodsPart = addVat(quoted, offer.vat);
        const delPart = addVat(del.amount, del.vat);
        if (offer.vat === "excl" || del.vat === "excl") {
          // Show +21% on the excl. parts.
          const exclBase = (offer.vat === "excl" ? quoted : 0) + (del.vat === "excl" ? del.amount : 0);
          if (exclBase) steps.push({ kind: "vat", text: `excl. VAT +21% (+${eur2(vatAmount(exclBase, "excl"))})` });
        }
        if (goodsPart != null && delPart != null) comparable = cents(goodsPart + delPart);
      } else {
        steps.push({ kind: "delivery", text: "delivery not in the quote" });
        if (offer.vat === "excl" || offer.vat === "incl") {
          goodsIncl = addVat(quoted, offer.vat);
          if (offer.vat === "excl") {
            steps.push({ kind: "vat", text: `excl. VAT +21% on the goods only would be ${eur2(goodsIncl)} — not a comparable total` });
          }
        }
      }
    }

    const tons = offer.quantityTons || (offer.quantityKg ? offer.quantityKg / 1000 : null);
    const perUnit = comparable != null && tons ? cents(comparable / tons) : null;

    return {
      offer,
      questions,
      complete,
      priceReady: !!priceReady,
      comparable: priceReady ? comparable : null,
      goodsOnly: !priceReady ? goodsIncl : null,
      steps,
      perUnit,
      tons
    };
  }

  function rank(offers) {
    const converted = (offers || []).map(convert);
    const complete = converted
      .filter((c) => c.complete && c.comparable != null)
      .sort((a, b) => a.comparable - b.comparable || b.offer.score - a.offer.score);
    complete.forEach((c, i) => { c.place = i + 1; });
    const incomplete = converted.filter((c) => !c.complete);
    return { complete, incomplete, all: converted };
  }

  function buildFollowUp(seller, converted) {
    const name = (seller && (seller.nameBare || seller.name)) || converted.offer.name;
    const to = (seller && seller.email) || converted.offer.email || "";
    const asks = (converted.questions || []).map((q) => { const t = q.ask.replace(/^Ask:\s*/i, ""); return `- ${t.charAt(0).toUpperCase()}${t.slice(1)}`; });
    const subject = "Follow-up on your oak quote";
    const body = [
      `Dear ${name},`,
      ``,
      `Thank you for your quote. Before I can compare it with other offers, I need to confirm:`,
      ``,
      ...asks,
      ``,
      `Thank you,`,
      `Buying desk, Contractor Mechelen (example)`,
      `(Drafted by a buying agent. Sent by the buyer.)`
    ].join("\n");
    const BM = Brief();
    if (!BM) {
      return { to, subject, body, rewritten: false, held: false };
    }
    const safe = BM.rewriteSafe(body);
    const subj = BM.outboundCheck(subject).ok ? subject : "Follow-up on your oak quote";
    return {
      to,
      subject: subj,
      body: safe == null ? "" : safe,
      rewritten: safe != null && safe !== body,
      held: safe == null
    };
  }

  const api = {
    VAT_RATE,
    A2A_EIK,
    EMAIL_EXAMPLES,
    convert,
    rank,
    questionsFor,
    buildFollowUp,
    eur,
    eur2,
    cents
  };
  root.CompareOffers = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
})(typeof window !== "undefined" ? window : globalThis);
