"use strict";
const C = window.CONTATO || {}, $ = (q) => document.querySelector(q), all = (q) => [...document.querySelectorAll(q)];
const PLANOS = {essencial: ["Essencial", 97], profissional: ["Profissional", 197], empresa: ["Empresa", 397]};
const reais = (v) => "R$ " + v.toLocaleString("pt-BR", Number.isInteger(v) ? {} : {minimumFractionDigits: 2, maximumFractionDigits: 2});
const aberto = Boolean((C.whatsapp || C.email) && C.nome && C.documento);

if (aberto) {
  const quem = [C.nome, C.documento, C.endereco].filter(Boolean).join(", ");
  const meio = [C.whatsapp && "WhatsApp +" + C.whatsapp, C.email].filter(Boolean).join(" ou ");
  all("[data-vendedor]").forEach((x) => { x.textContent = quem + ". Contato: " + meio; x.hidden = false; });
  all("[data-vendedor-texto]").forEach((x) => { x.textContent = quem + ". Contato: " + meio + "."; });
  all("[data-contato-texto]").forEach((x) => { x.textContent = "Fale com " + C.nome + " por " + meio + "."; });
}

all(".periodo [data-ciclo]").forEach((botao) => botao.addEventListener("click", () => {
  const ciclo = botao.dataset.ciclo;
  all(".periodo [data-ciclo]").forEach((x) => x.setAttribute("aria-pressed", x === botao));
  all(".planos [data-m]").forEach((x) => { x.textContent = ciclo === "anual" ? x.dataset.a : x.dataset.m; });
  all("[data-plano]").forEach((x) => { x.href = `comprar.html#plano=${x.dataset.plano}&ciclo=${ciclo}`; });
}));

if ($("#valor")) {
  const pedido = {};
  const ler = () => {
    const q = new URLSearchParams(location.hash.slice(1));
    pedido.plano = Object.hasOwn(PLANOS, q.get("plano")) ? q.get("plano") : "profissional";
    pedido.ciclo = q.get("ciclo") === "mensal" ? "mensal" : "anual";
    pedido.inst = /^[A-Z2-7]{4}-[A-Z2-7]{4}$/.test(q.get("instalacao") || "") ? q.get("instalacao") : "";
    const cheio = PLANOS[pedido.plano][1] * (pedido.ciclo === "anual" ? 10 : 1), valor = Number(q.get("valor")) / 100;
    pedido.valor = pedido.inst && /^\d+$/.test(q.get("valor") || "") && valor > 0 && valor <= cheio ? valor : cheio;   // menor só quando há crédito do plano atual
    mostrar();
  };
  const texto = () => `Pedido Fontivo\nPlano: ${PLANOS[pedido.plano][0]} ${pedido.ciclo}\nValor: ${reais(pedido.valor)}\nInstalação: ${pedido.inst}`;
  const mostrar = () => {
    $("#plano").textContent = `${PLANOS[pedido.plano][0]} ${pedido.ciclo}`;
    $("#valor").textContent = reais(pedido.valor);
    $("#inst").textContent = pedido.inst || "ainda não informada";
    $("[data-escolha]").hidden = Boolean(pedido.inst);              // o pedido veio do aplicativo, que já calculou o valor
    $("#sem-inst").hidden = Boolean(pedido.inst);
    $("#fechado").hidden = aberto;
    const pode = aberto && Boolean(pedido.inst);
    $("#zap").hidden = !(pode && C.whatsapp);
    $("#email").hidden = !(pode && C.email);
    $("#copiar").hidden = !pedido.inst;
    if (C.whatsapp) $("#zap").href = `https://wa.me/${C.whatsapp}?text=${encodeURIComponent(texto())}`;
    if (C.email) $("#email").href = `mailto:${C.email}?subject=${encodeURIComponent("Pedido Fontivo")}&body=${encodeURIComponent(texto())}`;
    all("[data-p]").forEach((x) => x.setAttribute("aria-pressed", x.dataset.p === pedido.plano));
    all("[data-c]").forEach((x) => x.setAttribute("aria-pressed", x.dataset.c === pedido.ciclo));
  };
  const mudar = (p, c) => { location.hash = `plano=${p}&ciclo=${c}`; ler(); };
  all("[data-p]").forEach((x) => x.addEventListener("click", () => mudar(x.dataset.p, pedido.ciclo)));
  all("[data-c]").forEach((x) => x.addEventListener("click", () => mudar(pedido.plano, x.dataset.c)));
  $("#copiar").addEventListener("click", async () => {
    try { await navigator.clipboard.writeText(texto()); $("#copiar").textContent = "Pedido copiado"; }
    catch { $("#copiar").textContent = "Não foi possível copiar"; }
    setTimeout(() => { $("#copiar").textContent = "Copiar pedido"; }, 2500);
  });
  addEventListener("hashchange", ler);
  ler();
}
