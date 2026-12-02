const DEAL = {
  dealId: "deal_2026_000184",
  buyer: {
    agent: "https://agent.aannemer-mechelen.example",
    kbo: "0987.654.321"
  },
  seller: {
    agent: "https://agent.houthandel-de-eik.example",
    kbo: "0123.456.789"
  },
  terms: {
    product: "Sawn oak, grade A, KD 10–12 %, FSC Mix Credit, EUDR declaration",
    quantity: 2000,
    unit: "kg",
    unitPrice: 2.09,
    currency: "EUR",
    volumeDiscountPct: 5,
    deliveryBy: "2026-12-15",
    paymentTermDays: 0
  },
  a2aTaskId: "task_7f3c19a2e4b8",
  payment: {
    method: "x402",
    network: "base",
    txHash: "0xEXAMPLED00d1042a11ce000000000000000000000000000000000000000184",
    amount: "4180.00"
  },
  termsHash: "sha256:example_c4f91e0b7a2d88e1a0c3b6d5e4f1029384756abcdeff0011223344556677",
  signatures: {
    buyer: "example.ed25519.buyer.signature",
    seller: "example.ed25519.seller.signature"
  },
  status: "paid",
  delivery: { confirmedAt: null }
};

const MANDATE_MAX = 4800;
const EIK_FLOOR = 4050;
const FIRST_OFFER = 4650;

const MESSAGES = [
  {
    who: "seller",
    from: "Houthandel De Eik · quote",
    bid: { eik: "Bid €4,650" },
    rows: [
      ["product", "Sawn oak, grade A"],
      ["dryness", "KD 10–12 %"],
      ["certificate", "FSC Mix Credit"],
      ["origin proof", "EUDR declaration on file"],
      ["quantity", "2000 kg"],
      ["unit price", "2.325 EUR"],
      ["total", "€4,650"],
      ["delivery", "2026-12-15"],
      ["payment term", "30 days"]
    ]
  },
  {
    who: "seller",
    from: "Vlaams Hout & Zaag · quote",
    bid: { vlaams: "Counter €4,390" },
    rows: [
      ["product", "Sawn oak, grade A"],
      ["total", "€4,390"],
      ["delivery", "2026-12-18"],
      ["payment term", "30 days"]
    ]
  },
  {
    who: "buyer whatif",
    from: "Buying agent · what if",
    rows: [
      ["to", "Houthandel De Eik"],
      ["proposal", "What if: one delivery and pay now?"],
      ["counter-offer", "€4,180"]
    ]
  },
  {
    who: "seller",
    from: "Houthandel De Eik · agreed",
    bid: { eik: "Bid €4,180", eiken: "Bid €4,520" },
    rows: [
      ["reply", "Yes: €470 off if you pay now and take one delivery"],
      ["unit price", "2.09 EUR"],
      ["volume discount", "5%"],
      ["total", "€4,180"],
      ["delivery", "2026-12-15"],
      ["payment term", "Pay now"]
    ]
  }
];

function euro(n) {
  return "€" + Math.round(Number(n)).toLocaleString("en-GB");
}

function euro2(n) {
  return "€" + Number(n).toLocaleString("en-GB", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2
  });
}

function parsePrice(raw) {
  if (raw == null) return null;
  let s = String(raw).trim();
  if (!s) return null;
  s = s.replace(/€/g, "").replace(/\s/g, "");
  if (/^\d{1,3}(,\d{3})+(\.\d+)?$/.test(s)) s = s.replace(/,/g, "");
  else if (/^\d{1,3}(\.\d{3})+(,\d+)?$/.test(s)) s = s.replace(/\./g, "").replace(",", ".");
  else if (s.includes(",") && !s.includes(".")) s = s.replace(",", ".");
  const n = Number(s);
  return Number.isFinite(n) ? n : null;
}

function defaultDeal() {
  return {
    price: 4180,
    quantityKg: 2000,
    unitPrice: 2.09,
    deliveryBy: "2026-12-15",
    deliveryLabel: "Tue 15 December 2026 · Mechelen",
    paymentTermDays: 0,
    paymentLabel: "Paid now (was 30 days)",
    volumeLabel: "2 tons of sawn oak",
    whatif: "Pay now and one delivery? Yes: €470 off.",
    seller: "Houthandel De Eik"
  };
}

let dealState = defaultDeal();

function termLabel(days) {
  return days === 0 ? "Pay now" : `${days} days`;
}

function paymentLabel(days) {
  if (days === 0) return "Paid now (was 30 days)";
  return `${days} days`;
}

function unitPriceFor(price, kg) {
  return Math.round((price / kg) * 1000) / 1000;
}

const params = new URLSearchParams(location.search);
const FAST = params.has("shot") || params.has("fast") || window.matchMedia("(prefers-reduced-motion: reduce)").matches;
const DELAY = FAST ? 40 : 700;

const screens = () => [...document.querySelectorAll(".screen")];

function show(name, { push = true } = {}) {
  screens().forEach((s) => s.classList.toggle("is-on", s.dataset.screen === name));
  document.body.dataset.screen = name;
  const app = document.getElementById("app");
  if (app) app.scrollTop = 0;
  window.scrollTo(0, 0);
  if (name !== "onderhandeling") closeSheet(true);
  if (push) {
    try {
      const url = new URL(location.href);
      url.hash = name;
      history.pushState({ screen: name }, "", url);
    } catch (err) {
      /* some file:// browsers block pushState */
    }
  }
  if (name === "onderhandeling") playNegotiation();
  if (name === "betaling") playPayment();
  if (name === "zoeken" && !params.has("hold")) {
    window.setTimeout(() => show("verkopers"), FAST ? 80 : 900);
  }
}

function current() {
  return document.querySelector(".screen.is-on")?.dataset.screen || "opdracht";
}

function esc(s) {
  return String(s).replace(/[&<>"']/g, (c) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;"
  }[c]));
}

function setText(id, val) {
  const el = document.getElementById(id);
  if (el) el.textContent = val;
}

function showActions(on) {
  const box = document.getElementById("nego-actions");
  if (box) box.hidden = !on;
}

function applyBid(bid) {
  if (!bid) return;
  if (bid.eik) setText("bid-eik", bid.eik);
  if (bid.vlaams) setText("bid-vlaams", bid.vlaams);
  if (bid.eiken) {
    setText("bid-eiken", bid.eiken);
    document.getElementById("bid-eiken")?.classList.add("bid");
  }
}

function resetBids() {
  setText("bid-eik", "Bid €4,650");
  setText("bid-vlaams", "Counter €4,390");
  setText("bid-eiken", "Waiting for a bid");
  document.getElementById("bid-eiken")?.classList.remove("bid");
}

function appendDealMsg(msg) {
  const thread = document.getElementById("deal-thread");
  if (!thread) return;
  const el = document.createElement("article");
  el.className = "deal-msg"
    + (msg.who.includes("buyer") ? " buyer" : "")
    + (msg.who.includes("whatif") ? " whatif" : "");
  const kv = (msg.rows || [])
    .map(([k, v]) => `<span>${esc(k)}</span><span>${esc(v)}</span>`)
    .join("");
  el.innerHTML = `<div class="from">${esc(msg.from)}<span class="tag tag-gold">Example</span></div><div class="kv">${kv}</div>`;
  thread.appendChild(el);
  applyBid(msg.bid);
  el.scrollIntoView({ block: "nearest", behavior: FAST ? "auto" : "smooth" });
}

let negotiationStarted = false;
let negoBusy = false;

function playNegotiation() {
  const thread = document.getElementById("deal-thread");
  const typing = document.getElementById("typing");
  if (!thread) return;
  if (negotiationStarted && thread.childElementCount) {
    if (!negoBusy) showActions(true);
    return;
  }
  negotiationStarted = true;
  dealState = defaultDeal();
  resetBids();
  thread.innerHTML = "";
  showActions(false);
  refreshApproval();
  playMessageList(MESSAGES, {
    buyer: "Buying agent is making a ‘what if’…",
    seller: "Reply in the deal language…"
  });
}

function playMessageList(list, labels) {
  const typing = document.getElementById("typing");
  let i = 0;
  negoBusy = true;
  showActions(false);
  const step = () => {
    if (i >= list.length) {
      if (typing) typing.hidden = true;
      showActions(true);
      negoBusy = false;
      refreshApproval();
      return;
    }
    const msg = list[i];
    if (typing) {
      typing.hidden = false;
      typing.textContent = msg.who.includes("buyer")
        ? (labels.buyer || "Buying agent is making a new offer…")
        : (labels.seller || "Seller is answering in the deal language…");
    }
    window.setTimeout(() => {
      appendDealMsg(msg);
      i += 1;
      step();
    }, DELAY);
  };
  step();
}

function refreshApproval() {
  const d = dealState;
  const saved = FIRST_OFFER - d.price;
  const pct = FIRST_OFFER ? Math.round((saved / FIRST_OFFER) * 100) : 0;
  setText(
    "approve-note",
    `Best deal: ${d.seller}, ${euro(Math.max(0, saved))} less than the first offer.`
  );
  setText("approve-price", euro(d.price));
  setText("approve-old", euro(FIRST_OFFER));
  setText(
    "approve-saved",
    saved > 0 ? `↗ Saved ${euro(saved)} (${pct}%)` : "No saving against the first offer"
  );
  setText("approve-volume", d.volumeLabel);
  setText("approve-delivery", d.deliveryLabel);
  setText("approve-payment", d.paymentLabel);
  setText("approve-whatif-text", d.whatif);
  setText("proof-amount", Number(d.price).toFixed(2));
  setText("proof-qty", String(d.quantityKg));
  setText("proof-unit", String(d.unitPrice));
  setText("proof-delivery", d.deliveryBy);
  setText("proof-term", String(d.paymentTermDays));

  DEAL.terms.quantity = d.quantityKg;
  DEAL.terms.unitPrice = d.unitPrice;
  DEAL.terms.deliveryBy = d.deliveryBy;
  DEAL.terms.paymentTermDays = d.paymentTermDays;
  DEAL.payment.amount = Number(d.price).toFixed(2);
  const json = document.getElementById("deal-json");
  if (json) json.textContent = JSON.stringify(DEAL, null, 2);
}

let paymentStarted = false;
function playPayment() {
  const btn = document.getElementById("btn-naar-bewijs");
  const title = document.getElementById("pay-title");
  const sub = document.getElementById("pay-sub");
  const stage = document.getElementById("pay-stage");
  const steps = [...document.querySelectorAll(".pay-step")];
  const amount = euro2(dealState.price);
  setText("pay-step-settle-amt", amount);
  if (paymentStarted && btn && !btn.hidden) return;
  paymentStarted = true;
  if (btn) btn.hidden = true;
  stage.classList.remove("done");
  steps.forEach((s, idx) => {
    s.classList.toggle("is-on", idx === 0);
    s.classList.remove("is-done");
  });
  title.textContent = "Starting payment";
  sub.textContent = `Network Base · ${amount}`;
  const labels = [
    { t: "Fetching terms", s: "x402 Payment Required" },
    { t: "Settling payment on Base", s: `${amount} · example` },
    { t: "Payment proof received", s: "txHash 0xEXAMPLE…0184" },
    { t: "Signing the deal proof", s: "Both agents are signing now" }
  ];
  let i = 0;
  const tick = () => {
    steps.forEach((s, idx) => {
      s.classList.toggle("is-done", idx < i);
      s.classList.toggle("is-on", idx === i);
    });
    if (i < labels.length) {
      title.textContent = labels[i].t;
      sub.textContent = labels[i].s;
      i += 1;
      window.setTimeout(tick, DELAY * 1.2);
    } else {
      steps.forEach((s) => {
        s.classList.add("is-done");
        s.classList.remove("is-on");
      });
      stage.classList.add("done");
      title.textContent = "Paid, then signed";
      sub.textContent = "x402 on Base is done. Both sides have signed the deal proof.";
      if (btn) btn.hidden = false;
    }
  };
  window.setTimeout(tick, DELAY / 2);
}

function setTab(name) {
  document.querySelectorAll(".tab").forEach((t) => {
    t.classList.toggle("is-on", t.dataset.action === "tab-" + name);
  });
  document.querySelectorAll(".dash-panel").forEach((p) => {
    p.classList.toggle("is-on", p.dataset.panel === name);
  });
}

function selectedInstr() {
  return document.querySelector("#instr-chips .chip.is-on")?.dataset.instr || "lower";
}

function showNotice(msg) {
  const el = document.getElementById("mandate-notice");
  if (!el) return;
  el.hidden = false;
  el.textContent = msg;
}

function clearNotice() {
  const el = document.getElementById("mandate-notice");
  if (!el) return;
  el.hidden = true;
  el.textContent = "";
}

function openSheet() {
  const sheet = document.getElementById("nego-sheet");
  const back = document.getElementById("sheet-backdrop");
  if (!sheet || !back) return;
  clearNotice();
  sheet.hidden = false;
  back.hidden = false;
  const reveal = () => {
    sheet.classList.add("is-on");
    back.classList.add("is-on");
  };
  if (FAST) reveal();
  else requestAnimationFrame(reveal);
}

function closeSheet(immediate) {
  const sheet = document.getElementById("nego-sheet");
  const back = document.getElementById("sheet-backdrop");
  if (!sheet || !back) return;
  sheet.classList.remove("is-on");
  back.classList.remove("is-on");
  const hide = () => {
    if (!sheet.classList.contains("is-on")) {
      sheet.hidden = true;
      back.hidden = true;
    }
  };
  if (immediate || FAST) hide();
  else window.setTimeout(hide, 220);
}

function mandateNotice() {
  return `Your agent cannot offer more than ${euro(MANDATE_MAX)}. That is the limit you set.`;
}

function buyerCard(instruction, proposal, extraRows) {
  return {
    who: "buyer whatif",
    from: "Buying agent · new offer",
    rows: [
      ["to", "Houthandel De Eik"],
      ["instruction", instruction],
      ["proposal", proposal],
      ...(extraRows || [])
    ]
  };
}

function refuseCard(current) {
  return {
    who: "seller",
    from: "Houthandel De Eik · last offer",
    bid: { eik: `Bid ${euro(current.price)}` },
    rows: [
      ["reply", "No, this is our last offer."],
      ["total", euro(current.price)],
      ["delivery", current.deliveryBy],
      ["payment term", termLabel(current.paymentTermDays)]
    ]
  };
}

function agreeCard(next, reply) {
  return {
    who: "seller",
    from: "Houthandel De Eik · agreed",
    bid: { eik: `Bid ${euro(next.price)}` },
    rows: [
      ["reply", reply],
      ["unit price", `${next.unitPrice} EUR`],
      ["total", euro(next.price)],
      ["delivery", next.deliveryBy],
      ["payment term", termLabel(next.paymentTermDays)]
    ]
  };
}

function withPrice(deal, price) {
  const next = { ...deal, price, unitPrice: unitPriceFor(price, deal.quantityKg) };
  const saved = FIRST_OFFER - price;
  if (saved > 0) {
    next.whatif = `${euro(price)} agreed. ${euro(saved)} less than the first offer.`;
  }
  return next;
}

function buildRound(instr, target) {
  const cur = { ...dealState };

  if (instr === "volume") {
    return {
      blocked: "A larger volume (3 tons) at a fair price would come to about €6,270. That is above your max of €4,800. Your agent will not go over that limit."
    };
  }

  if (instr === "lower") {
    const ask = target != null ? target : Math.max(EIK_FLOOR, cur.price - 80);
    if (ask > MANDATE_MAX) return { blocked: mandateNotice() };
    if (ask >= cur.price) {
      return {
        blocked: `Enter a price below the current deal of ${euro(cur.price)}, or pick another instruction.`
      };
    }
    const buyer = buyerCard(
      "Lower target price",
      `Would you do ${euro(ask)} for the same terms?`,
      [["target", euro(ask)]]
    );
    if (ask < EIK_FLOOR) {
      return { messages: [buyer, refuseCard(cur)] };
    }
    const next = withPrice(cur, ask);
    return {
      messages: [buyer, agreeCard(next, `Yes, we can do ${euro(ask)}.`)],
      deal: next
    };
  }

  if (instr === "term") {
    if (cur.paymentTermDays >= 30) {
      return { blocked: "The current deal already has a 30-day payment term. Try another instruction." };
    }
    const ask = target != null ? target : cur.price + 170;
    if (ask > MANDATE_MAX) {
      return {
        blocked: `Paying in 30 days would push the price above your max of ${euro(MANDATE_MAX)}. Your agent will not go over that limit.`
      };
    }
    const buyer = buyerCard(
      "Longer payment term",
      "What if we pay in 30 days?",
      target != null ? [["target", euro(target)]] : []
    );
    if (ask < EIK_FLOOR) return { messages: [buyer, refuseCard(cur)] };
    const next = withPrice(cur, ask);
    next.paymentTermDays = 30;
    next.paymentLabel = "30 days (was pay now)";
    next.whatif = `30-day payment agreed at ${euro(ask)}.`;
    return {
      messages: [buyer, agreeCard(next, `Yes, 30 days is fine at ${euro(ask)}.`)],
      deal: next
    };
  }

  if (instr === "faster") {
    if (cur.deliveryBy <= "2026-12-10") {
      return { blocked: "Delivery is already as early as De Eik can do. Try another instruction." };
    }
    const ask = target != null ? target : cur.price;
    if (ask > MANDATE_MAX) return { blocked: mandateNotice() };
    const buyer = buyerCard(
      "Faster delivery",
      "Could you deliver by 10 December?",
      target != null ? [["target", euro(target)]] : []
    );
    if (ask < EIK_FLOOR) return { messages: [buyer, refuseCard(cur)] };
    const next = withPrice(cur, ask);
    next.deliveryBy = "2026-12-10";
    next.deliveryLabel = "Thu 10 December 2026 · Mechelen";
    next.whatif = `Faster delivery by 10 December, at ${euro(ask)}.`;
    return {
      messages: [buyer, agreeCard(next, "Yes, we can deliver on 10 December.")],
      deal: next
    };
  }

  return { blocked: "Pick an instruction first." };
}

function submitInstruction() {
  if (negoBusy) return;
  const instr = selectedInstr();
  const input = document.getElementById("target-price");
  const raw = input ? input.value : "";
  const target = parsePrice(raw);
  if (raw.trim() && target == null) {
    showNotice("Enter a valid price, or leave this field empty.");
    return;
  }
  if (target != null && target > MANDATE_MAX) {
    showNotice(mandateNotice());
    return;
  }
  const result = buildRound(instr, target);
  if (result.blocked) {
    showNotice(result.blocked);
    return;
  }
  closeSheet();
  if (input) input.value = "";
  if (result.deal) dealState = result.deal;
  playMessageList(result.messages, {
    buyer: "Buying agent is making a new offer…",
    seller: "Seller is answering in the deal language…"
  });
}

function resetFlow() {
  negotiationStarted = false;
  paymentStarted = false;
  negoBusy = false;
  dealState = defaultDeal();
  resetBids();
  closeSheet(true);
  refreshApproval();
}

function onAction(action, el) {
  switch (action) {
    case "start-opdracht":
      show("zoeken");
      break;
    case "start-onderhandeling":
      negotiationStarted = false;
      negoBusy = false;
      dealState = defaultDeal();
      show("onderhandeling");
      break;
    case "naar-goedkeuring":
      refreshApproval();
      show("goedkeuring");
      break;
    case "verder-onderhandelen":
      if (!negoBusy) openSheet();
      break;
    case "sluit-sheet":
      closeSheet();
      break;
    case "stuur-instructie":
      submitInstruction();
      break;
    case "goedkeuren":
      paymentStarted = false;
      refreshApproval();
      show("betaling");
      break;
    case "naar-bewijs":
      show("dealbewijs");
      break;
    case "naar-dashboard":
      setTab("score");
      show("dashboard");
      break;
    case "pay-x402":
    case "pay-kaart": {
      document.querySelectorAll(".seg").forEach((s) => s.classList.remove("is-on"));
      el.classList.add("is-on");
      const note = document.getElementById("pay-note");
      const span = note?.querySelector("span");
      if (!span) break;
      if (action === "pay-kaart") {
        span.textContent =
          "In this demo, payment stays on x402, as in the arena. A card would be the other option here. Pay first, then sign the deal proof.";
      } else {
        span.textContent =
          "Pay with x402 first. Then both agents sign the deal proof. The payment proof (txHash) is linked to it and stored in the ledger.";
      }
      break;
    }
    case "afwijzen":
      window.alert("In this prototype you can decline and go back to the sellers. The negotiation then stops with no payment.");
      show("verkopers");
      break;
    case "toggle-kbo": {
      const on = el.getAttribute("aria-checked") !== "true";
      el.setAttribute("aria-checked", String(on));
      break;
    }
    case "tab-score":
    case "tab-agents":
    case "tab-deals":
    case "tab-profiel":
      setTab(action.slice(4));
      break;
    case "opnieuw":
      resetFlow();
      show("opdracht");
      break;
    default:
      break;
  }
}

document.addEventListener("click", (e) => {
  const chip = e.target.closest("#instr-chips .chip");
  if (chip) {
    e.preventDefault();
    document.querySelectorAll("#instr-chips .chip").forEach((c) => {
      c.classList.toggle("is-on", c === chip);
    });
    return;
  }
  if (e.target.id === "sheet-backdrop") {
    closeSheet();
    return;
  }
  const go = e.target.closest("[data-go]");
  if (go) {
    e.preventDefault();
    show(go.dataset.go);
    return;
  }
  const act = e.target.closest("[data-action]");
  if (act) {
    e.preventDefault();
    onAction(act.dataset.action, act);
  }
});

document.addEventListener("keydown", (e) => {
  if (e.key === "Escape") closeSheet();
});

window.addEventListener("popstate", () => {
  const name = (location.hash || "#opdracht").slice(1);
  if (document.querySelector(`[data-screen="${name}"]`)) show(name, { push: false });
});

refreshApproval();

if (params.has("shot")) document.documentElement.classList.add("shot");

const initial = (location.hash || "#opdracht").slice(1);
if (document.querySelector(`[data-screen="${initial}"]`)) {
  show(initial, { push: false });
} else {
  show("opdracht", { push: false });
}
