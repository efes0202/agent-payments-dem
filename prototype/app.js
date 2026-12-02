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
    product: "Eikenhout, gezaagd, kwaliteit A, KD 10–12 %, FSC Mix Credit, EUDR-verklaring",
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
  termsHash: "sha256:voorbeeld_c4f91e0b7a2d88e1a0c3b6d5e4f1029384756abcdeff0011223344556677",
  signatures: {
    buyer: "voorbeeld.ed25519.buyer.signature",
    seller: "voorbeeld.ed25519.seller.signature"
  },
  status: "betaald",
  delivery: { confirmedAt: null }
};

const MESSAGES = [
  {
    who: "seller",
    from: "Houthandel De Eik · offerte",
    bid: { eik: "Bod €4.650" },
    rows: [
      ["product", "Eikenhout, gezaagd, kwaliteit A"],
      ["droogtegraad", "KD 10–12 %"],
      ["certificaat", "FSC Mix Credit"],
      ["herkomstbewijs", "EUDR-verklaring aanwezig"],
      ["quantity", "2000 kg"],
      ["unitPrice", "2,325 EUR"],
      ["totaal", "€4.650"],
      ["deliveryBy", "2026-12-15"],
      ["paymentTermDays", "30"]
    ]
  },
  {
    who: "seller",
    from: "Vlaams Hout & Zaag · offerte",
    bid: { vlaams: "Tegen €4.390" },
    rows: [
      ["product", "Eikenhout, gezaagd, kwaliteit A"],
      ["totaal", "€4.390"],
      ["deliveryBy", "2026-12-18"],
      ["paymentTermDays", "30"]
    ]
  },
  {
    who: "buyer whatif",
    from: "Inkoop-agent · wat als",
    rows: [
      ["aan", "Houthandel De Eik"],
      ["voorstel", "Wat als: één levering en direct betalen?"],
      ["tegenbod", "€4.180"]
    ]
  },
  {
    who: "seller",
    from: "Houthandel De Eik · akkoord",
    bid: { eik: "Bod €4.180", eiken: "Bod €4.520" },
    rows: [
      ["antwoord", "Ja: €470 korting bij direct betalen en één levering"],
      ["unitPrice", "2,09 EUR"],
      ["volumeDiscountPct", "5"],
      ["totaal", "€4.180"],
      ["deliveryBy", "2026-12-15"],
      ["paymentTermDays", "0"]
    ]
  }
];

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
  if (push) {
    try {
      const url = new URL(location.href);
      url.hash = name;
      history.pushState({ screen: name }, "", url);
    } catch (err) {
      /* file://-browsers weigeren pushState soms */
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

let negotiationStarted = false;
function playNegotiation() {
  const thread = document.getElementById("deal-thread");
  const typing = document.getElementById("typing");
  const btn = document.getElementById("btn-naar-goedkeuring");
  if (!thread) return;
  if (negotiationStarted && thread.childElementCount) {
    btn.hidden = false;
    return;
  }
  negotiationStarted = true;
  thread.innerHTML = "";
  btn.hidden = true;
  let i = 0;
  const step = () => {
    if (i >= MESSAGES.length) {
      typing.hidden = true;
      btn.hidden = false;
      return;
    }
    const msg = MESSAGES[i];
    typing.hidden = false;
    typing.textContent = msg.who.includes("buyer") ? "Inkoop-agent stelt een ‘wat als’…" : "Antwoord in de dealtaal…";
    window.setTimeout(() => {
      const el = document.createElement("article");
      el.className = "deal-msg" + (msg.who.includes("buyer") ? " buyer" : "") + (msg.who.includes("whatif") ? " whatif" : "");
      const kv = msg.rows.map(([k, v]) => `<span>${k}</span><span>${v}</span>`).join("");
      el.innerHTML = `<div class="from">${msg.from}<span class="tag tag-gold">Voorbeeld</span></div><div class="kv">${kv}</div>`;
      thread.appendChild(el);
      if (msg.bid) {
        if (msg.bid.eik) document.getElementById("bid-eik").textContent = msg.bid.eik;
        if (msg.bid.vlaams) document.getElementById("bid-vlaams").textContent = msg.bid.vlaams;
        if (msg.bid.eiken) {
          document.getElementById("bid-eiken").textContent = msg.bid.eiken;
          document.getElementById("bid-eiken").classList.add("bid");
        }
      }
      i += 1;
      step();
    }, DELAY);
  };
  step();
}

let paymentStarted = false;
function playPayment() {
  const btn = document.getElementById("btn-naar-bewijs");
  const title = document.getElementById("pay-title");
  const sub = document.getElementById("pay-sub");
  const stage = document.getElementById("pay-stage");
  const steps = [...document.querySelectorAll(".pay-step")];
  if (paymentStarted && !btn.hidden) return;
  paymentStarted = true;
  btn.hidden = true;
  stage.classList.remove("done");
  steps.forEach((s, idx) => {
    s.classList.toggle("is-on", idx === 0);
    s.classList.remove("is-done");
  });
  title.textContent = "Betaling starten";
  sub.textContent = "Netwerk Base · €4.180,00";
  const labels = [
    { t: "Voorwaarden ophalen", s: "x402 Payment Required" },
    { t: "Betaling settlen op Base", s: "€4.180,00 · voorbeeld" },
    { t: "Betaalbewijs ontvangen", s: "txHash 0xEXAMPLE…0184" },
    { t: "Dealbewijs tekenen", s: "Beide agents ondertekenen nu" }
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
      title.textContent = "Betaald, daarna getekend";
      sub.textContent = "x402 op Base is afgerond. Het dealbewijs is door beide partijen ondertekend.";
      btn.hidden = false;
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

function onAction(action, el) {
  switch (action) {
    case "start-opdracht":
      show("zoeken");
      break;
    case "start-onderhandeling":
      negotiationStarted = false;
      show("onderhandeling");
      break;
    case "naar-goedkeuring":
      show("goedkeuring");
      break;
    case "goedkeuren":
      paymentStarted = false;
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
      if (action === "pay-kaart") {
        note.querySelector("span").textContent =
          "In deze demo blijft de betaling op x402, zoals in de arena. Een kaart zou hier als alternatief staan. Eerst betalen, daarna het dealbewijs tekenen.";
      } else {
        note.querySelector("span").textContent =
          "Eerst betalen via x402. Daarna tekenen beide agents het dealbewijs; het betaalbewijs (txHash) wordt eraan gekoppeld en in het grootboek bewaard.";
      }
      break;
    }
    case "afwijzen":
      window.alert("In dit prototype kun je afwijzen en terugkeren naar de verkopers. De onderhandeling stopt dan zonder betaling.");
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
      negotiationStarted = false;
      paymentStarted = false;
      show("opdracht");
      break;
    default:
      break;
  }
}

document.addEventListener("click", (e) => {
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

window.addEventListener("popstate", () => {
  const name = (location.hash || "#opdracht").slice(1);
  if (document.querySelector(`[data-screen="${name}"]`)) show(name, { push: false });
});

const json = document.getElementById("deal-json");
if (json) json.textContent = JSON.stringify(DEAL, null, 2);

if (params.has("shot")) document.documentElement.classList.add("shot");

const initial = (location.hash || "#opdracht").slice(1);
if (document.querySelector(`[data-screen="${initial}"]`)) {
  show(initial, { push: false });
} else {
  show("opdracht", { push: false });
}
