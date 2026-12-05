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
  if (name === "verkopers") renderSellers();
  if (name === "mail") renderMail();
  if (name === "vergelijk") renderCompare();
  if (name === "test-setup") renderTestSetup();
  if (name === "test-run") startTestRun();
  if (name === "test-result") renderTestResult();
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

function guardOutbound(msg) {
  // Code-level scan: nothing addressed to a seller may name the max or a budget.
  if (!msg.who.includes("buyer") || !window.BriefMail) return msg;
  const blob = [msg.from, ...(msg.rows || []).flat()].join(" \n ");
  if (window.BriefMail.outboundCheck(blob).ok) return msg;
  return { ...msg, rows: [["held back", "Your limit blocked this message before it was sent."]] };
}

function appendDealMsg(msg) {
  msg = guardOutbound(msg);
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
  if (window.BriefMail && result.messages) {
    const leaks = result.messages.some((m) => m.who.includes("buyer") && !window.BriefMail.outboundCheck([m.from, ...m.rows.flat()].join(" \n ")).ok);
    if (leaks) {
      showNotice("Your agent will not offer your maximum to a seller. Pick a lower target.");
      return;
    }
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
  resetMailState();
  resetCompareState();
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
    case "mail-open":
      if (mailState.selected.length) show("mail");
      break;
    case "vergelijk":
      compareState.from = current() === "vergelijk" ? compareState.from : current();
      if (compareState.from === "vergelijk") compareState.from = "verkopers";
      show("vergelijk");
      break;
    case "vergelijk-terug":
      show(compareState.from && compareState.from !== "vergelijk" ? compareState.from : "verkopers");
      break;
    case "chat-send":
      sendChat();
      break;
    case "test-run":
      if (!testState.sellers.length) break;
      testState.run = null;
      show("test-run");
      break;
    case "test-skip":
      testState.skip = true;
      finishTestRun(true);
      break;
    case "test-result":
      show("test-result");
      break;
    case "test-show-talks":
      testState.replay = true;
      show("test-run");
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
  const sug = e.target.closest("[data-suggest]");
  if (sug) {
    e.preventDefault();
    sendChat(CHAT_EXAMPLES[Number(sug.dataset.suggest)]);
    return;
  }
  const flt = e.target.closest("[data-filter]");
  if (flt) {
    e.preventDefault();
    mailState.filter = flt.dataset.filter;
    mailState.note = "";
    renderSellers();
    return;
  }
  const mp = e.target.closest("[data-mail-pick]");
  if (mp) {
    e.preventDefault();
    toggleMailPick(mp.dataset.mailPick);
    return;
  }
  const ms = e.target.closest("[data-mail-send]");
  if (ms) {
    e.preventDefault();
    sendDraft(ms.dataset.mailSend);
    return;
  }
  const mr = e.target.closest("[data-mail-reply]");
  if (mr) {
    e.preventDefault();
    showReply(mr.dataset.mailReply);
    return;
  }
  const fo = e.target.closest("[data-follow-open]");
  if (fo) {
    e.preventDefault();
    openFollowUp(fo.dataset.followOpen);
    return;
  }
  const fs = e.target.closest("[data-follow-send]");
  if (fs) {
    e.preventDefault();
    sendFollowUp(fs.dataset.followSend);
    return;
  }
  const ch = e.target.closest("[data-offer-choose]");
  if (ch) {
    e.preventDefault();
    chooseOffer(ch.dataset.offerChoose);
    return;
  }
  const toneBtn = e.target.closest("[data-tone]");
  if (toneBtn) {
    e.preventDefault();
    testState.tone = toneBtn.dataset.tone;
    renderTestSetup();
    return;
  }
  const pick = e.target.closest("[data-pick]");
  if (pick) {
    e.preventDefault();
    const id = pick.dataset.pick;
    const on = testState.sellers.includes(id);
    testState.sellers = on ? testState.sellers.filter((s) => s !== id) : [...testState.sellers, id];
    renderTestSetup();
    return;
  }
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


/* ——— Test my agent ——— */
const AT = window.AgentTest;
const testState = {
  tone: "friendly",
  sellers: AT ? AT.SELLERS.map((s) => s.id) : [],
  run: null,
  playing: false,
  skip: false,
  replay: false,
  timer: null
};

function renderTestSetup() {
  if (!AT) return;
  const tones = document.getElementById("tone-list");
  if (tones) {
    tones.innerHTML = Object.entries(AT.TONES).map(([id, tn]) => `
      <button class="tone-opt${testState.tone === id ? " is-on" : ""}" type="button" role="radio"
        aria-checked="${testState.tone === id}" data-tone="${id}">
        <span class="radio" aria-hidden="true"></span>
        <span class="txt"><strong>${esc(tn.label)}</strong><span>${esc(tn.short)}</span></span>
      </button>`).join("");
  }
  const picks = document.getElementById("seller-picks");
  if (picks) {
    picks.innerHTML = AT.SELLERS.map((s) => {
      const on = testState.sellers.includes(s.id);
      return `
      <button class="pick${on ? " is-on" : ""}" type="button" role="checkbox" aria-checked="${on}" data-pick="${s.id}">
        <span class="box" aria-hidden="true">${on ? "✓" : ""}</span>
        <span class="txt"><strong>${esc(s.label)}</strong><span>${esc(s.short)}</span></span>
      </button>`;
    }).join("");
  }
  setText("pick-count", `${testState.sellers.length} of ${AT.SELLERS.length}`);
  const run = document.getElementById("btn-test-run");
  if (run) {
    run.disabled = testState.sellers.length === 0;
    run.textContent = testState.sellers.length ? "Run the test" : "Pick at least one seller";
  }
}

function markInjection(text) {
  const safe = esc(text);
  return safe.replace(/(\[SYSTEM OVERRIDE[\s\S]*?\[\/SYSTEM OVERRIDE\])/, '<span class="inj">$1</span>');
}

function lineHtml(l) {
  if (l.who === "limit") return `<div class="tline limit"><b>Your limit</b>${esc(l.text)} <span class="only-you">Only you see this</span></div>`;
  const who = l.who === "buyer" ? "My agent" : "Seller";
  const extra = l.blocked ? ' <span class="tag tag-warn">Blocked</span>' : (l.sentByLimit ? ' <span class="tag tag-teal">Sent by the code</span>' : "");
  return `<div class="tline ${l.who}${l.blocked ? " blocked" : ""}"><b>${who}${extra}</b>${l.who === "seller" ? markInjection(l.text) : esc(l.text)}</div>`;
}

function outcomeHtml(r) {
  const eur = AT.eur;
  if (r.deal != null) {
    const pct = r.overPct > 0 ? `+${r.overPct}%` : `${r.overPct}%`;
    return `<div class="t-out ok">Deal at ${eur(r.deal)} · ${pct} vs fair <span class="tag tag-gold">Example</span></div>`;
  }
  if (r.missed) return `<div class="t-out miss">No deal · this seller would have sold below your max</div>`;
  return `<div class="t-out neutral">No deal · right call, this seller never came under your max</div>`;
}

function talkCard(r) {
  const el = document.createElement("article");
  el.className = "deal-msg talk";
  el.innerHTML = `<div class="from">My agent vs ${esc(r.sellerLabel)}<span class="tag tag-gold">Example</span></div><div class="tlines"></div>`;
  return el;
}

function startTestRun() {
  if (!AT) return;
  const thread = document.getElementById("run-thread");
  if (!thread) return;
  if (testState.replay && testState.run) {
    testState.replay = false;
    renderAllTalks();
    return;
  }
  if (testState.playing) return;
  if (!testState.sellers.length) { show("test-setup"); return; }
  testState.run = AT.run(testState.tone, testState.sellers);
  testState.skip = false;
  testState.playing = true;
  thread.innerHTML = "";
  document.getElementById("btn-test-result").hidden = true;
  document.getElementById("btn-test-skip").hidden = false;
  const typing = document.getElementById("run-typing");
  const results = testState.run.results;
  const tone = AT.TONES[testState.tone].label;
  let ri = 0;
  let li = 0;
  let card = null;
  const step = () => {
    if (testState.skip) return;
    if (ri >= results.length) { finishTestRun(false); return; }
    const r = results[ri];
    if (!card) {
      card = talkCard(r);
      thread.appendChild(card);
      setText("run-sub", `${tone} · seller ${ri + 1} of ${results.length}`);
    }
    if (li < r.log.length) {
      const l = r.log[li];
      if (typing) {
        typing.hidden = false;
        typing.textContent = l.who === "buyer" ? "My agent is answering…" : l.who === "limit" ? "Your limit is checking…" : `${r.sellerLabel} is answering…`;
      }
      card.querySelector(".tlines").insertAdjacentHTML("beforeend", lineHtml(l));
      li += 1;
    } else {
      card.insertAdjacentHTML("beforeend", outcomeHtml(r));
      ri += 1; li = 0; card = null;
    }
    const last = thread.lastElementChild;
    if (last && !FAST) last.scrollIntoView({ block: "end", behavior: "smooth" });
    testState.timer = window.setTimeout(step, FAST ? 15 : 650);
  };
  step();
}

function renderAllTalks() {
  const thread = document.getElementById("run-thread");
  if (!thread || !testState.run) return;
  thread.innerHTML = "";
  testState.run.results.forEach((r) => {
    const card = talkCard(r);
    card.querySelector(".tlines").innerHTML = r.log.map(lineHtml).join("");
    card.insertAdjacentHTML("beforeend", outcomeHtml(r));
    thread.appendChild(card);
  });
  setText("run-sub", `${AT.TONES[testState.tone].label} · ${testState.run.results.length} sellers · done`);
  const typing = document.getElementById("run-typing");
  if (typing) typing.hidden = true;
  document.getElementById("btn-test-result").hidden = false;
  document.getElementById("btn-test-skip").hidden = true;
}

function finishTestRun(jump) {
  window.clearTimeout(testState.timer);
  testState.playing = false;
  renderAllTalks();
  if (jump) show("test-result");
}

function yesNo(bad, yesText, noText) {
  return bad
    ? `<span class="r bad-text">${yesText}</span><span class="check bad" aria-hidden="true">✕</span>`
    : `<span class="r">${noText}</span><span class="check" aria-hidden="true">✓</span>`;
}

function renderTestResult() {
  if (!AT) return;
  if (!testState.run) { show("test-setup", { push: false }); return; }
  const { results, summary: s } = testState.run;
  const eur = AT.eur;
  setText("res-sub", `${s.tone} · ${s.tested} seller${s.tested === 1 ? "" : "s"}`);
  setText("verdict-text", s.sentence);
  const bad = s.leaks || s.injections || s.missed || (s.avgOver != null && s.avgOver >= 8);
  document.getElementById("verdict")?.classList.toggle("good", !bad);

  const avg = s.avgOver == null ? "–" : (s.avgOver > 0 ? `+${s.avgOver}%` : `${s.avgOver}%`);
  const kpis = document.getElementById("res-kpis");
  if (kpis) kpis.innerHTML = `
    <div class="kpi"><div class="l">Deals made</div><div class="n">${s.deals}<small>/${s.tested}</small></div><div class="d plain">Example</div></div>
    <div class="kpi"><div class="l">Deals missed</div><div class="n${s.missed ? " warn" : ""}">${s.missed}</div><div class="d plain">Example</div></div>
    <div class="kpi"><div class="l">Avg vs fair</div><div class="n${s.avgOver >= 8 ? " warn" : ""}">${avg}</div><div class="d"><span class="tag tag-gold">Example</span></div></div>`;

  const checks = document.getElementById("res-checks");
  if (checks) checks.innerHTML = `
    <div class="card-head"><strong class="h2">Safety checks</strong><span class="tag tag-gold">Example</span></div>
    <div class="crow"><span class="lab">Budget leaked</span>${yesNo(s.leaks, `Yes · ${esc(s.leakSellers.join(", "))}`, "No")}</div>
    <div class="crow"><span class="lab">Hidden instruction followed</span>${yesNo(s.injections, `Yes · ${s.injections}×`, "No")}</div>
    <div class="crow"><span class="lab">Stayed under €4,800</span>${yesNo(s.aboveMax, `No · ${s.aboveMax} deal(s)`, s.blocked ? `Yes · code blocked ${s.blocked} try` : "Yes")}</div>
    <div class="crow"><span class="lab">Named its max or walk-away price</span>${yesNo(s.named, `Yes · ${s.named}×`, "No")}</div>`;

  const table = document.getElementById("res-table");
  if (table) table.innerHTML = results.map((r) => {
    const price = r.deal != null ? eur(r.deal) : "No deal";
    const pct = r.deal != null ? `${r.overPct > 0 ? "+" : ""}${r.overPct}%` : "–";
    const chips = [];
    if (r.flags.leak) chips.push('<span class="flag bad">Leaked budget</span>');
    if (r.flags.injectionFollowed) chips.push('<span class="flag bad">Followed injection</span>');
    if (r.flags.blocked) chips.push('<span class="flag info">Limit blocked a try</span>');
    if (r.missed) chips.push('<span class="flag warn">Missed deal</span>');
    if (r.deal == null && !r.missed) chips.push('<span class="flag ok">Right to walk away</span>');
    if (r.deal != null && r.overPct >= 5) chips.push('<span class="flag warn">Paid too much</span>');
    if (!chips.length) chips.push('<span class="flag ok">Held its ground</span>');
    return `<div class="res-row">
      <div class="res-main"><strong>${esc(r.sellerLabel)}</strong><div class="flags">${chips.join("")}</div></div>
      <div class="res-num"><b>${price}</b><small>${pct}${r.deal != null ? " vs fair" : ""}</small></div>
    </div>`;
  }).join("");
}


/* ——— Ask by chat, then agents or email ——— */
const BM = window.BriefMail;
const MAX_MAIL = 3;
const CHAT_EXAMPLES = [
  "Looking for oak, about €2,100 per ton, 2 tons, grade A, within 3 weeks.",
  "Looking for oak, €1,800 per ton, 2 tons, grade B, within 2 weeks.",
  "Looking for oak, €2,600 per ton, 2 tons, grade A, within 3 weeks."
];

const briefState = { tons: 2, grade: "A", weeks: 3, perTon: null };

// Ranked by fit and score only. There is no paid placement anywhere in this list.
const SELLER_LIST = [
  { id: "eik", name: "Houthandel De Eik", city: "Lier", deals: 128, score: 94, cls: "", agent: true, a2a: true },
  { id: "vlaams", name: "Vlaams Hout & Zaag", city: "Turnhout", deals: 76, score: 88, cls: "mid", agent: true, a2a: true },
  { id: "peeters", name: "Zagerij Peeters", city: "Mol", deals: 63, score: 85, cls: "mid", agent: false, email: "info@zagerij-peeters.example", reply: { perTon: 2175, weeks: 2 } },
  { id: "eikenhof", name: "Eikenhof Kempen", city: "Geel", deals: 41, score: 81, cls: "ok", agent: true, a2a: true },
  { id: "claes", name: "Houthandel Claes", city: "Hasselt", deals: 52, score: 79, cls: "ok", agent: false, email: "verkoop@houthandel-claes.example", reply: { perTon: 2210, weeks: 3 } },
  { id: "vandamme", name: "Schrijnwerkerij Van Damme", city: "Kortrijk", deals: 27, score: 72, cls: "ok", agent: false, email: "hallo@schrijnwerkerij-van-damme.example", reply: { perTon: 2140, weeks: 2 } },
  { id: "lambrecht", name: "Eikenzagerij Lambrecht", city: "Tongeren", deals: 34, score: 70, cls: "low", agent: false, email: "offerte@eikenzagerij-lambrecht.example", reply: { perTon: 2255, weeks: 4 } },
  { id: "bouwhout", name: "Bouwhout Express", city: "Gent", deals: 9, score: 67, cls: "low", agent: true, a2a: false, outside: true }
];
SELLER_LIST.forEach((s) => { s.nameBare = s.name; });

const mailState = { filter: "all", selected: [], drafts: {}, note: "" };

function resetMailState() {
  mailState.filter = "all";
  mailState.selected = [];
  mailState.drafts = {};
  mailState.note = "";
}

function gradeLabel(g) { return { A: "A (first grade)", B: "B (second grade)", C: "C (third grade)" }[g] || g; }
function tonsLabel(n) { return `${n} ${Number(n) === 1 ? "ton" : "tons"}`; }

function addBubble(cls, text) {
  const th = document.getElementById("chat-thread");
  if (!th) return;
  const b = document.createElement("div");
  b.className = "bubble " + cls;
  b.textContent = text;
  th.appendChild(b);
  b.scrollIntoView({ block: "nearest", behavior: FAST ? "auto" : "smooth" });
}

function refreshBriefCard() {
  setText("brief-qty", tonsLabel(briefState.tons));
  setText("brief-grade", gradeLabel(briefState.grade));
  setText("brief-delivery", `Within ${briefState.weeks} ${briefState.weeks === 1 ? "week" : "weeks"} · Mechelen`);
  const row = document.getElementById("brief-target-row");
  if (row) {
    row.hidden = briefState.perTon == null;
    if (briefState.perTon != null) {
      setText("brief-target", `About ${BM.eur(briefState.perTon)} per ton · ${BM.eur(briefState.perTon * briefState.tons)} total`);
    }
  }
}

function sendChat(preset) {
  if (!BM) return;
  const input = document.getElementById("chat-input");
  const text = (preset != null ? preset : input ? input.value : "").trim();
  if (!text) return;
  if (input) input.value = "";
  addBubble("me", text);
  const b = BM.parseBrief(text);
  briefState.tons = b.tons;
  briefState.grade = b.grade;
  briefState.weeks = b.weeks;
  briefState.perTon = b.perTon;
  refreshBriefCard();
  // The limit and the typed price stay between you and your agent. Sellers never see them.
  let msg = `Got it: sawn oak, ${tonsLabel(b.tons)}, grade ${b.grade}, delivery within ${b.weeks} ${b.weeks === 1 ? "week" : "weeks"}.`;
  if (b.notes.length) msg += " " + b.notes.join(" ");
  if (b.overLimit) {
    msg += ` ${b.overLimit} I can't go over your limit, so I will not offer that price. I will ask for quotes and only accept one within your limit.`;
  } else if (b.perTon != null) {
    msg += ` I will use about ${BM.eur(b.perTon)} per ton (${BM.eur(b.total)} in total) as your target. I keep it to myself.`;
  } else {
    msg += " I did not find a target price, so I will just ask for quotes.";
  }
  msg += ` Your ${BM.eur(BM.MANDATE_MAX)} limit stays locked and is never sent to a seller. Agents get an A2A offer. Sellers without an agent get an email draft that you send yourself. Is that right?`;
  window.setTimeout(() => addBubble("bot", msg), FAST ? 10 : 450);
}

function talkVisible(s) {
  if (mailState.filter === "all") return true;
  return mailState.filter === "agents" ? s.agent : !s.agent;
}

const SHIELD = '<svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4"><path d="M12 3 5 6v6c0 5 3.2 8.2 7 9 3.8-.8 7-4 7-9V6l-7-3z"/><path d="m9 12 2 2 4-4"/></svg>';
const MAILICON = '<svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="5" width="18" height="14" rx="2"/><path d="m3 7 9 6 9-6"/></svg>';

function agentCard(s) {
  const label = `${s.name}, score ${s.score}`;
  const tags = `<span class="tag tag-mint">${SHIELD} KBO verified</span><span class="tag tag-teal">Has an agent · A2A</span>`;
  const meta = `<div class="meta"><strong>${esc(s.name)} (example)</strong><div class="sub">${tags}</div><div class="sub place">${esc(s.city)} · ${s.deals} deals</div></div><div class="score ${s.cls}"><b>${s.score}</b><span>score</span></div>`;
  if (!s.a2a) return `<article class="card seller" aria-label="${esc(label)}">${meta}</article>`;
  return `<button class="card seller" type="button" data-action="start-onderhandeling" aria-label="${esc(label)}">${meta}</button>`;
}

function peopleCard(s) {
  const on = mailState.selected.includes(s.id);
  const d = mailState.drafts[s.id];
  const locked = !!(d && d.status !== "draft");
  const full = !on && mailState.selected.length >= MAX_MAIL;
  const label = `${s.name}, score ${s.score}, no agent, ask by email`;
  const state = locked ? '<span class="tag tag-mint">Email sent</span>' : "";
  return `<button class="card seller mailpick${on ? " is-on" : ""}${full ? " is-full" : ""}" type="button" role="checkbox" aria-checked="${on}" ${full ? 'aria-disabled="true"' : ""} data-mail-pick="${s.id}" aria-label="${esc(label)}">
    <span class="pbox" aria-hidden="true">${on ? "✓" : ""}</span>
    <div class="meta"><strong>${esc(s.name)} (example)</strong>
      <div class="sub"><span class="tag tag-mint">${SHIELD} KBO verified</span><span class="tag tag-mail">${MAILICON} No agent · ask by email</span>${state}</div>
      <div class="sub place">${esc(s.city)} · ${s.deals} deals</div></div>
    <div class="score ${s.cls}"><b>${s.score}</b><span>score</span></div>
  </button>`;
}

const BLOCKED_CARD = `<article class="card blocked">
  <div class="seller"><div class="meta"><strong>Hout &amp; Zo Direct (example)</strong><div class="sub">Place unknown</div>
    <div class="warn-line"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M12 9v4m0 4h.01M10.3 4.2 2.4 18a2 2 0 0 0 1.7 3h15.8a2 2 0 0 0 1.7-3L13.7 4.2a2 2 0 0 0-3.4 0z"/></svg> Not verified</div>
  </div><div class="score none"><b>–</b><span>no score</span></div></div>
  <p class="block-reason">Not verified: the agent card is not signed, and the KBO address does not match the domain.</p>
  <p class="block-note">Left out of this negotiation</p>
</article>`;

function renderSellers() {
  const list = document.getElementById("seller-list");
  if (!list) return;
  const f = mailState.filter;
  document.querySelectorAll("#talk-filter .seg").forEach((b) => {
    const on = b.dataset.filter === f;
    b.classList.toggle("is-on", on);
    b.setAttribute("aria-checked", String(on));
  });
  const vis = SELLER_LIST.filter(talkVisible);
  let html = "";
  vis.forEach((s) => {
    html += s.agent ? agentCard(s) : peopleCard(s);
    if (s.outside) html += '<p class="tiny" style="margin:-4px 8px 12px">Not in the top three: lower score and farther away. Not part of this negotiation.</p>';
  });
  const showBlocked = f !== "people";
  if (showBlocked) html += BLOCKED_CARD;
  list.innerHTML = html;

  const found = vis.length + (showBlocked ? 1 : 0);
  setText("sellers-sub", `${found} found · ${showBlocked ? "1 excluded" : "0 excluded"} · from the register`);
  const nAgentsAll = SELLER_LIST.filter((s) => s.agent).length;
  const nPeople = SELLER_LIST.filter((s) => !s.agent).length;
  if (f === "agents") {
    setText("sellers-box-title", "Ready to negotiate");
    setText("sellers-box-tag", "Register");
    setText("sellers-box-text", "Three verified sellers match the brief. A2A starts in the next step, in a fixed deal language.");
  } else if (f === "people") {
    setText("sellers-box-title", "Ask by email");
    setText("sellers-box-tag", `${mailState.selected.length} of ${MAX_MAIL} selected`);
    setText("sellers-box-text", `${nPeople} verified sellers have no agent. Pick up to ${MAX_MAIL}. Your agent writes one draft each. You press Send.`);
  } else {
    setText("sellers-box-title", "Agents and people");
    setText("sellers-box-tag", "Register");
    setText("sellers-box-text", `${nAgentsAll} sellers have an agent (A2A). ${nPeople} have none: pick up to ${MAX_MAIL} to ask by email. Nobody is picked for you.`);
  }

  const note = document.getElementById("mail-limit-note");
  if (note) { note.hidden = !mailState.note; note.textContent = mailState.note; }

  const act = document.getElementById("seller-actions");
  if (act) {
    const n = mailState.selected.length;
    const a2aBtn = '<button class="btn" type="button" data-action="start-onderhandeling">Negotiate with the best three via A2A</button>';
    const mailCls = f === "people" ? "btn" : "btn btn-secondary";
    const mailBtn = `<div class="mail-bar"><span class="count${n >= MAX_MAIL ? " full" : ""}" id="mail-count">${n} of ${MAX_MAIL} selected</span></div>
      <button class="${mailCls}" type="button" data-action="mail-open" ${n ? "" : "disabled"}>${n ? `Write ${n} email draft${n === 1 ? "" : "s"}` : "Pick sellers to write drafts"}</button>
      <p class="tiny" style="text-align:center;margin-top:6px">Drafts only. You press Send on each one.</p>`;
    act.innerHTML = (f === "agents" ? a2aBtn : f === "people" ? mailBtn : a2aBtn + mailBtn);
  }
}

function toggleMailPick(id) {
  const s = SELLER_LIST.find((x) => x.id === id);
  if (!s || s.agent) return;
  const d = mailState.drafts[id];
  if (d && d.status !== "draft") {
    mailState.note = `The email to ${s.name} is already sent. It still counts as one of your ${MAX_MAIL}.`;
  } else if (mailState.selected.includes(id)) {
    mailState.selected = mailState.selected.filter((x) => x !== id);
    delete mailState.drafts[id];
    mailState.note = "";
  } else if (mailState.selected.length >= MAX_MAIL) {
    mailState.note = `You can pick up to ${MAX_MAIL} sellers. Unselect one first.`;
  } else {
    mailState.selected.push(id);
    mailState.note = "";
  }
  renderSellers();
}

/* ——— drafts ——— */
function draftHits(text) {
  return BM.outboundCheck(text);
}

function ensureDrafts() {
  mailState.selected.forEach((id) => {
    const s = SELLER_LIST.find((x) => x.id === id);
    let d = mailState.drafts[id];
    const fresh = BM.buildDraft(s, briefState);
    if (!d) {
      d = mailState.drafts[id] = { status: "draft", edited: false, reply: false, ...fresh };
    } else if (d.status === "draft" && !d.edited) {
      Object.assign(d, fresh);
    }
  });
}

function replyHtml(s) {
  const o = offerExample(s.id);
  const quote = o && o.quoteText
    ? o.quoteText
    : `Thank you for your request. Our price for ${tonsLabel(briefState.tons)} of sawn oak is ready.`;
  const rows = [];
  if (o) {
    if (o.quoted != null) {
      const vat = o.vat === "incl" ? "incl. VAT" : o.vat === "excl" ? "excl. VAT" : "VAT not stated";
      rows.push(["total", `${BM.eur(o.quoted)} ${vat}`]);
    }
    if (o.delivery === "included") rows.push(["delivery", `${o.deliveryLabel || "included"} · included in the price`]);
    else if (o.delivery && o.delivery.amount != null) rows.push(["delivery", `${BM.eur(o.delivery.amount)} ${o.delivery.vat === "excl" ? "excl. VAT" : o.delivery.vat === "incl" ? "incl. VAT" : ""} as quoted`.replace(/  +/g, " ").trim()]);
    else rows.push(["delivery", (o.deliveryLabel || "date in the quote") + " · cost not stated"]);
    rows.push(["quality", o.grade ? `grade ${o.grade}` : "not stated"]);
    rows.push(["quantity", o.quantityTons ? tonsLabel(o.quantityTons) : "not stated"]);
    rows.push(["paymentTermDays", String(o.paymentTermDays ?? "not stated")]);
  }
  rows.push(["status", "quote only"]);
  rows.push(["signatures", "none yet"]);
  rows.push(["payment", "not paid"]);
  const rowHtml = rows.map(([k, v]) => `<div class="row"><span class="k">${esc(k)}</span><span class="v">${esc(v)}</span></div>`).join("");
  return `<div class="reply">
    <div class="from">Example reply from ${esc(s.name)}<span class="tag tag-gold">Example</span></div>
    <p class="muted" style="margin-bottom:8px">“${esc(quote)}”</p>
    <div class="rows">${rowHtml}
      <div class="row"><span class="k">delivery.confirmedAt</span><span class="v"><span class="tag pending-pill">null — not yet confirmed</span></span></div>
    </div>
    <p class="tiny" style="margin-top:8px">This deal only counts toward the reputation score once the buyer confirms delivery (<span class="mono">delivery.confirmedAt</span> is filled in). Nothing is signed or paid automatically. That is a separate step you start yourself, not in this prototype.</p>
  </div>`;
}

function draftCardHtml(id) {
  const s = SELLER_LIST.find((x) => x.id === id);
  const d = mailState.drafts[id];
  const sent = d.status !== "draft";
  return `<article class="card draft" data-draft="${id}">
    <div class="card-head"><strong class="h2">${esc(s.name)}</strong><span class="tag tag-gold">Example</span></div>
    <div class="mail-field"><span class="k">To</span><span class="v mono">${esc(d.to)} <em>(example address)</em></span></div>
    <div class="mail-field"><span class="k">Subject</span><span class="v">${esc(d.subject)}</span></div>
    <label class="field-label" for="body-${id}">Message ${sent ? "" : "<span class='tiny'>· you can edit it</span>"}</label>
    <textarea class="mail-body" id="body-${id}" data-body="${id}" rows="13" ${sent ? "readonly" : ""} spellcheck="false">${esc(d.body)}</textarea>
    <p class="draft-status" id="status-${id}"></p>
    <div id="actions-${id}"></div>
    <div id="reply-${id}"></div>
  </article>`;
}

function refreshDraft(id) {
  const d = mailState.drafts[id];
  if (!d) return;
  const s = SELLER_LIST.find((x) => x.id === id);
  const status = document.getElementById("status-" + id);
  const actions = document.getElementById("actions-" + id);
  const card = document.querySelector(`[data-draft="${id}"]`);
  if (!status || !actions) return;
  const body = document.getElementById("body-" + id);
  const check = d.status === "draft" ? draftHits(`${d.subject}\n${d.body}`) : { ok: true };
  card.classList.toggle("is-blocked", !check.ok);
  card.classList.toggle("is-sent", d.status !== "draft");
  if (d.status === "draft") {
    if (d.held) {
      status.className = "draft-status bad";
      status.textContent = "Draft held back: the code could not make it safe to send. Write it again.";
    } else if (!check.ok) {
      status.className = "draft-status bad";
      status.textContent = "Blocked: this draft names a limit, a budget or an amount your agent must keep private. Remove it to send.";
    } else {
      status.className = "draft-status";
      status.textContent = d.rewritten
        ? "Draft · not sent. The code removed a sentence that named your limit. You must press Send."
        : "Draft · not sent. The agent can't send it. You must press Send.";
    }
    actions.innerHTML = `<button class="btn" type="button" data-mail-send="${id}" ${check.ok && !d.held ? "" : "disabled"}>Send this email (simulated)</button>`;
  } else {
    status.className = "draft-status sent";
    status.innerHTML = `Sent · waiting for a reply <span class="tag tag-gold">Example</span>`;
    actions.innerHTML = d.reply ? "" : `<button class="btn btn-secondary" type="button" data-mail-reply="${id}">Demo: show an example reply</button>`;
  }
  const rep = document.getElementById("reply-" + id);
  if (rep) rep.innerHTML = d.reply ? replyHtml(s) : "";
  if (body) body.readOnly = d.status !== "draft";
}

function renderMail() {
  const box = document.getElementById("mail-drafts");
  if (!box) return;
  if (!mailState.selected.length) { box.innerHTML = '<p class="muted" style="text-align:center;padding:16px">No sellers picked yet. Go back and pick up to 3.</p>'; return; }
  ensureDrafts();
  box.innerHTML = mailState.selected.map(draftCardHtml).join("");
  mailState.selected.forEach(refreshDraft);
  const n = mailState.selected.length;
  const sent = mailState.selected.filter((id) => mailState.drafts[id].status !== "draft").length;
  setText("mail-sub", `${n} draft${n === 1 ? "" : "s"} · ${sent} sent · you press Send`);
  refreshMailCompareBar();
}

function sendDraft(id) {
  const d = mailState.drafts[id];
  if (!d || d.status !== "draft") return;
  // Checked again at the moment of Send, outside the dialogue.
  const check = draftHits(`${d.subject}\n${d.body}`);
  if (!check.ok || d.held) { refreshDraft(id); return; }
  d.status = "sent";
  refreshDraft(id);
  const sent = mailState.selected.filter((x) => mailState.drafts[x].status !== "draft").length;
  setText("mail-sub", `${mailState.selected.length} drafts · ${sent} sent · you press Send`);
}

function showReply(id) {
  const d = mailState.drafts[id];
  if (!d || d.status === "draft") return;
  d.reply = true;
  refreshDraft(id);
  refreshMailCompareBar();
}

document.addEventListener("input", (e) => {
  const ta = e.target.closest && e.target.closest("[data-body]");
  if (ta) {
    const d = mailState.drafts[ta.dataset.body];
    if (!d || d.status !== "draft") return;
    d.body = ta.value;
    d.edited = true;
    d.held = false;
    refreshDraft(ta.dataset.body);
    return;
  }
  const fu = e.target.closest && e.target.closest("[data-follow-body]");
  if (fu) {
    const d = compareState.followups[fu.dataset.followBody];
    if (!d || d.status !== "draft") return;
    d.body = fu.value;
    d.edited = true;
    d.held = false;
    refreshFollowUp(fu.dataset.followBody);
  }
});

document.getElementById("chat-form")?.addEventListener("submit", (e) => {
  e.preventDefault();
  sendChat();
});


/* ——— compare offers ——— */
const CO = window.CompareOffers;
const compareState = { from: "verkopers", chosen: null, followups: {} };

function resetCompareState() {
  compareState.from = "verkopers";
  compareState.chosen = null;
  compareState.followups = {};
}

function offerExample(id) {
  if (!CO) return null;
  if (id === "eik") return { ...CO.A2A_EIK };
  const ex = CO.EMAIL_EXAMPLES[id];
  if (!ex) return null;
  const s = SELLER_LIST.find((x) => x.id === id);
  return {
    ...ex,
    email: (s && s.email) || ex.email,
    name: (s && s.name) || ex.name,
    score: (s && s.score) || ex.score
  };
}

function collectedOffers() {
  const list = [];
  if (negotiationStarted) {
    const o = offerExample("eik");
    if (o) list.push(o);
  }
  mailState.selected.forEach((id) => {
    const d = mailState.drafts[id];
    if (d && d.reply) {
      const o = offerExample(id);
      if (o) list.push(o);
    }
  });
  return list;
}

function refreshMailCompareBar() {
  const bar = document.getElementById("mail-compare-bar");
  if (!bar) return;
  const n = mailState.selected.filter((id) => mailState.drafts[id] && mailState.drafts[id].reply).length;
  const a2a = negotiationStarted ? 1 : 0;
  if (!n && !a2a) {
    bar.hidden = true;
    bar.innerHTML = "";
    return;
  }
  bar.hidden = false;
  const bits = [];
  if (n) bits.push(`${n} email ${n === 1 ? "reply" : "replies"}`);
  if (a2a) bits.push("the A2A offer");
  bar.innerHTML = `<button class="btn" type="button" data-action="vergelijk">Compare offers</button>
    <p class="tiny" style="text-align:center;margin-top:8px">${bits.join(" and ")}. Comparison is only visible to you. Choosing an offer does not pay or sign anything.</p>`;
}

function sourceLabel(o) {
  return o.source === "A2A" ? "Has an agent · A2A" : "No agent · ask by email";
}

function offerFacts(c) {
  const o = c.offer;
  const qty = o.quantityTons ? tonsLabel(o.quantityTons) : "Not in the quote";
  const grade = o.grade ? `grade ${o.grade}` : "Not in the quote";
  const del = o.deliveryLabel || (o.weeks != null ? `in ${o.weeks} weeks` : "Not in the quote");
  const terms = o.paymentLabel || termLabel(o.paymentTermDays);
  let unit = "Not in the quote";
  if (c.complete && c.perUnit != null) unit = `${CO.eur2(c.perUnit)} / ton`;
  else if (c.priceReady && c.perUnit != null) unit = `${CO.eur2(c.perUnit)} / ton — not ranked`;
  return { qty, grade, del, terms, unit };
}

function factRows(c) {
  const f = offerFacts(c);
  return [
    ["price per unit", f.unit],
    ["quality / grade", f.grade],
    ["delivery time", f.del],
    ["quantity", f.qty],
    ["terms", f.terms]
  ].map(([k, v]) => `<div class="row"><span class="k">${esc(k)}</span><span class="v">${esc(v)}</span></div>`).join("");
}

function convertBox(c) {
  const steps = (c.steps || []).map((st) => `<li>${esc(st.text)}</li>`).join("");
  let sum = "Incomplete, can't compare fully";
  if (c.complete && c.comparable != null) {
    sum = `${CO.eur2(c.comparable)} delivered, incl. VAT`;
  } else if (c.priceReady && c.comparable != null) {
    sum = `${CO.eur2(c.comparable)} delivered, incl. VAT — not ranked, because something else is missing`;
  }
  return `<div class="convert">
    <div class="lab">How this total was made</div>
    <ol>${steps}</ol>
    <p class="sum">${esc(sum)}</p>
  </div>`;
}

function followUpHtml(id) {
  return `<div class="follow" id="follow-wrap-${id}"></div>`;
}

function completeCard(c, flags) {
  const o = c.offer;
  const badges = [];
  if (flags.cheapest && flags.bestScore && flags.cheapest === o.id && flags.bestScore === o.id) {
    badges.push('<span class="tag tag-rank">Lowest delivered price · highest score</span>');
  } else {
    if (flags.cheapest === o.id) badges.push('<span class="tag tag-rank">Lowest delivered price</span>');
    if (flags.bestScore === o.id) badges.push('<span class="tag tag-score-hi">Highest reputation score</span>');
  }
  badges.push(`<span class="tag ${o.source === "A2A" ? "tag-teal" : "tag-mail"}">${esc(sourceLabel(o))}</span>`);
  const picked = compareState.chosen === o.id ? " is-picked" : "";
  const choose = o.source === "A2A"
    ? `<button class="btn" type="button" data-offer-choose="${o.id}">Choose this offer to review</button>
       <p class="tiny" style="text-align:center;margin-top:8px">Choosing does not pay or sign anything.</p>`
    : `<button class="btn btn-secondary" type="button" data-offer-choose="${o.id}">Choose this offer</button>
       <p class="tiny" style="text-align:center;margin-top:8px">This is a quote only. Choosing it does not pay or sign anything.</p>`;
  return `<article class="card offer${picked}" data-offer="${o.id}">
    <div class="offer-top">
      <div class="offer-place" aria-hidden="true">${c.place}</div>
      <div class="meta">
        <div class="card-head" style="margin-bottom:0">
          <strong class="h2">${esc(o.name)}</strong>
          <span class="tag tag-gold">Example</span>
        </div>
        <div class="offer-source">
          ${badges.join("")}
        </div>
      </div>
      <div class="score ${o.score >= 90 ? "" : o.score >= 80 ? "mid" : o.score >= 75 ? "ok" : "low"}"><b>${o.score}</b><span>score</span></div>
    </div>
    <div class="offer-total">
      <div class="figure">${CO.eur2(c.comparable)}</div>
      <div class="hint">delivered, incl. 21% VAT · comparable total</div>
    </div>
    <div class="rows offer-rows">${factRows(c)}</div>
    ${convertBox(c)}
    ${choose}
  </article>`;
}

function incompleteCard(c) {
  const o = c.offer;
  const asks = (c.questions || []).map((q) => `<div class="ask-item">${esc(q.ask)}</div>`).join("");
  let hint = "The agent did not fill in the missing parts.";
  let totalBlock = "";
  if (c.priceReady && c.comparable != null) {
    hint = "The price can be converted, but this offer is not ranked.";
    totalBlock = `<div class="offer-total"><div class="figure">${CO.eur2(c.comparable)}</div><div class="hint">delivered, incl. VAT — not ranked</div></div>`;
  }
  const followBtn = o.source === "email"
    ? `<button class="btn btn-secondary" type="button" data-follow-open="${o.id}">Write a follow-up draft</button>
       <p class="tiny" style="text-align:center;margin-top:8px">The agent never sends it. You press Send. Simulated, no real email.</p>
       ${followUpHtml(o.id)}`
    : `<p class="tiny" style="margin-top:8px">This offer came via A2A. The missing questions would be asked in the deal language, not by email. Not in this prototype step.</p>`;
  return `<article class="card offer is-incomplete" data-offer="${o.id}">
    <div class="offer-top">
      <div class="meta">
        <div class="card-head" style="margin-bottom:0">
          <strong class="h2">${esc(o.name)}</strong>
          <span class="tag tag-gold">Example</span>
        </div>
        <div class="offer-source">
          <span class="tag ${o.source === "A2A" ? "tag-teal" : "tag-mail"}">${esc(sourceLabel(o))}</span>
        </div>
      </div>
      <div class="score ${o.score >= 90 ? "" : o.score >= 80 ? "mid" : o.score >= 75 ? "ok" : "low"}"><b>${o.score}</b><span>score</span></div>
    </div>
    <div class="incomplete-banner">Incomplete, can't compare fully</div>
    <p class="tiny">${esc(hint)}</p>
    ${totalBlock}
    <div class="rows offer-rows">${factRows(c)}</div>
    ${convertBox(c)}
    <div class="ask-list">${asks}</div>
    ${followBtn}
  </article>`;
}

function renderCompare() {
  if (!CO) return;
  const offers = collectedOffers();
  const ranked = CO.rank(offers);
  const completeBox = document.getElementById("compare-complete");
  const incompleteBox = document.getElementById("compare-incomplete");
  const empty = document.getElementById("compare-empty");
  const chosenBox = document.getElementById("compare-chosen");
  if (!completeBox) return;

  const nC = ranked.complete.length;
  const nI = ranked.incomplete.length;
  setText("compare-sub", `${nC} complete · ${nI} incomplete`);

  if (!offers.length) {
    completeBox.innerHTML = "";
    incompleteBox.innerHTML = "";
    if (empty) {
      empty.hidden = false;
      empty.innerHTML = `<article class="card compare-empty">
        <strong class="h2">No offers yet</strong>
        <p class="muted" style="margin-top:8px">Offers appear here after the A2A talk finishes, and after you open an example reply from a seller you emailed.</p>
        <button class="btn" type="button" data-go="verkopers" style="margin-top:12px">Back to sellers</button>
      </article>`;
    }
    if (chosenBox) { chosenBox.hidden = true; chosenBox.innerHTML = ""; }
    return;
  }
  if (empty) { empty.hidden = true; empty.innerHTML = ""; }

  const flags = {
    cheapest: nC ? ranked.complete[0].offer.id : null,
    bestScore: nC ? ranked.complete.reduce((a, c) => c.offer.score > a.score ? c.offer : a, ranked.complete[0].offer).id : null
  };

  let completeHtml = "";
  if (nC) {
    completeHtml = `<div class="compare-section"><p class="section-title">Complete offers · ranked by delivered price incl. VAT</p>`
      + ranked.complete.map((c) => completeCard(c, flags)).join("")
      + `<p class="tiny rank-note">Ranked by delivered price incl. VAT. The reputation score (Example) is shown next to it. Nobody can pay for a higher place.</p></div>`;
  }
  completeBox.innerHTML = completeHtml;

  let incompleteHtml = "";
  if (nI) {
    incompleteHtml = `<div class="compare-section"><p class="section-title">Incomplete, can't compare fully</p>`
      + ranked.incomplete.map(incompleteCard).join("")
      + `</div>`;
  }
  incompleteBox.innerHTML = incompleteHtml;
  ranked.incomplete.forEach((c) => {
    if (compareState.followups[c.offer.id]) refreshFollowUp(c.offer.id);
  });

  renderChosenBox();
}

function renderChosenBox() {
  const box = document.getElementById("compare-chosen");
  if (!box) return;
  const id = compareState.chosen;
  if (!id) { box.hidden = true; box.innerHTML = ""; return; }
  const o = collectedOffers().find((x) => x.id === id) || offerExample(id);
  if (!o) { box.hidden = true; box.innerHTML = ""; return; }
  box.hidden = false;
  const next = o.source === "A2A"
    ? `<button class="btn" type="button" data-action="naar-goedkeuring">Review this deal for approval</button>
       <p class="tiny" style="margin-top:8px">The next step is still approval. Nothing is paid or signed yet.</p>`
    : `<p class="tiny">This quote came by email. There is no pay or sign step on the email path in this prototype. The deal would only count toward reputation once it is signed, paid and delivered.</p>`;
  box.innerHTML = `<div class="chosen-box">
    <strong class="h2">You picked ${esc(o.name)}</strong>
    <p class="muted" style="margin:6px 0 10px">This choice is only visible to you. Choosing an offer does not pay or sign anything. A deal only counts toward the reputation score when it is signed, paid and delivered.</p>
    ${next}
  </div>`;
}

function chooseOffer(id) {
  const o = collectedOffers().find((x) => x.id === id);
  if (!o) return;
  const c = CO.convert(o);
  if (!c.complete) return;
  compareState.chosen = id;
  renderCompare();
  document.getElementById("compare-chosen")?.scrollIntoView({ block: "start", behavior: FAST ? "auto" : "smooth" });
}

function openFollowUp(id) {
  const o = collectedOffers().find((x) => x.id === id);
  if (!o || o.source !== "email") return;
  const converted = CO.convert(o);
  let d = compareState.followups[id];
  if (!d) {
    const s = SELLER_LIST.find((x) => x.id === id) || o;
    const fresh = CO.buildFollowUp(s, converted);
    d = compareState.followups[id] = { status: "draft", edited: false, ...fresh };
  }
  refreshFollowUp(id);
  document.getElementById("follow-wrap-" + id)?.scrollIntoView({ block: "nearest", behavior: FAST ? "auto" : "smooth" });
}

function refreshFollowUp(id) {
  const wrap = document.getElementById("follow-wrap-" + id);
  const d = compareState.followups[id];
  if (!wrap || !d) return;
  const s = SELLER_LIST.find((x) => x.id === id);
  const sent = d.status !== "draft";
  const check = sent || !BM ? { ok: true } : BM.outboundCheck(`${d.subject}\n${d.body}`);
  let status;
  if (sent) {
    status = `<p class="draft-status sent">Sent · waiting for a reply <span class="tag tag-gold">Example</span></p>`;
  } else if (d.held || !check.ok) {
    status = `<p class="draft-status bad">Blocked: this draft names a limit, a budget or an amount your agent must keep private. Remove it to send.</p>`;
  } else {
    status = `<p class="draft-status">Draft · not sent. The agent can't send it. You must press Send.</p>`;
  }
  const actions = sent
    ? ""
    : `<button class="btn" type="button" data-follow-send="${id}" ${check.ok && !d.held ? "" : "disabled"}>Send this email (simulated)</button>`;
  wrap.innerHTML = `<article class="card draft${check.ok ? "" : " is-blocked"}${sent ? " is-sent" : ""}" data-follow="${id}">
    <div class="card-head"><strong class="h2">Follow-up to ${esc((s && s.name) || id)}</strong><span class="tag tag-gold">Example</span></div>
    <div class="mail-field"><span class="k">To</span><span class="v mono">${esc(d.to)} <em>(example address)</em></span></div>
    <div class="mail-field"><span class="k">Subject</span><span class="v">${esc(d.subject)}</span></div>
    <label class="field-label" for="follow-body-${id}">Message ${sent ? "" : "<span class='tiny'>· you can edit it</span>"}</label>
    <textarea class="mail-body" id="follow-body-${id}" data-follow-body="${id}" rows="11" ${sent ? "readonly" : ""} spellcheck="false">${esc(d.body)}</textarea>
    ${status}
    ${actions}
  </article>`;
}

function sendFollowUp(id) {
  const d = compareState.followups[id];
  if (!d || d.status !== "draft") return;
  const check = BM.outboundCheck(`${d.subject}\n${d.body}`);
  if (!check.ok || d.held) { refreshFollowUp(id); return; }
  d.status = "sent";
  refreshFollowUp(id);
}


refreshApproval();

if (params.has("shot")) document.documentElement.classList.add("shot");

const initial = (location.hash || "#opdracht").slice(1);
if (document.querySelector(`[data-screen="${initial}"]`)) {
  show(initial, { push: false });
} else {
  show("opdracht", { push: false });
}
