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

// Pix Copia e Cola no padrão do Banco Central: o valor vai preenchido e o dinheiro cai direto na conta da chave.
const campo = (id, v) => id + String(v.length).padStart(2, "0") + v;
const simples = (t, n) => t.normalize("NFD").replace(/[^A-Za-z0-9 ]/g, "").trim().slice(0, n);
function pix(valor, marca) {
  const corpo = campo("00", "01") + campo("26", campo("00", "br.gov.bcb.pix") + campo("01", C.pix)) + campo("52", "0000") + campo("53", "986")
    + campo("54", valor.toFixed(2)) + campo("58", "BR") + campo("59", simples(C.pixNome, 25)) + campo("60", simples(C.cidade, 15)) + campo("62", campo("05", marca)) + "6304";
  let crc = 0xFFFF;
  for (const c of corpo) {
    crc ^= c.charCodeAt(0) << 8;
    for (let i = 0; i < 8; i++) crc = (crc & 0x8000 ? (crc << 1) ^ 0x1021 : crc << 1) & 0xFFFF;
  }
  return corpo + crc.toString(16).toUpperCase().padStart(4, "0");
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
    const comPix = pode && Boolean(C.pix && C.pixNome && C.cidade);
    $("#pagar").hidden = !comPix;
    if (comPix) {
      $("#pix").textContent = pix(pedido.valor, "FTV" + pedido.inst.replace("-", ""));
      $("#titular").textContent = C.pixNome;
      $("#pix-valor").textContent = reais(pedido.valor);
    }
    if (C.whatsapp) $("#zap").href = `https://wa.me/${C.whatsapp}?text=${encodeURIComponent(texto())}`;
    if (C.email) $("#email").href = `mailto:${C.email}?subject=${encodeURIComponent("Pedido Fontivo")}&body=${encodeURIComponent(texto())}`;
    all("[data-p]").forEach((x) => x.setAttribute("aria-pressed", x.dataset.p === pedido.plano));
    all("[data-c]").forEach((x) => x.setAttribute("aria-pressed", x.dataset.c === pedido.ciclo));
  };
  const mudar = (p, c) => { location.hash = `plano=${p}&ciclo=${c}`; ler(); };
  all("[data-p]").forEach((x) => x.addEventListener("click", () => mudar(x.dataset.p, pedido.ciclo)));
  all("[data-c]").forEach((x) => x.addEventListener("click", () => mudar(pedido.plano, x.dataset.c)));
  const copia = (q, valor, feito) => {
    const botao = $(q), nome = botao.textContent;
    botao.addEventListener("click", async () => {
      try { await navigator.clipboard.writeText(valor()); botao.textContent = feito; }
      catch { botao.textContent = "Não foi possível copiar"; }
      setTimeout(() => { botao.textContent = nome; }, 2500);
    });
  };
  copia("#copiar", texto, "Pedido copiado");
  copia("#copiar-pix", () => $("#pix").textContent, "Código Pix copiado");
  addEventListener("hashchange", ler);
  ler();
}
