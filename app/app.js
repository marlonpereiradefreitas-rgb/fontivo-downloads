import { DESENHOS } from "./desenhos.js";
import { Falha, abrir, b64, bytes, desligar, entrar, lerCodigo, pedir } from "./ligacao.js";

// ---- montagem da tela. Tudo entra como texto: nada que um cliente escreva vira código.
function h(nome, atributos = {}, ...filhos) {
  const e = document.createElement(nome);
  for (const [k, v] of Object.entries(atributos || {})) {
    if (v === undefined || v === null || v === false) continue;
    if (k.startsWith("on")) e.addEventListener(k.slice(2), v);
    else if (k === "value") e.value = v;
    else e.setAttribute(k === "class" ? "class" : k, v === true ? "" : v);
  }
  e.append(...filhos.flat(9).filter((f) => f !== null && f !== undefined && f !== false && f !== ""));
  return e;
}
function icone(nome) {
  const s = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  s.setAttribute("viewBox", "0 0 24 24");
  s.setAttribute("class", "i");
  s.setAttribute("aria-hidden", "true");
  s.innerHTML = DESENHOS[nome];               // só desenhos deste aplicativo
  return s;
}
const $ = (seletor) => document.querySelector(seletor);
const app = $("#app");
const botao = (texto, acao, classe = "", desenho = "") => h("button", { type: "button", class: "botao " + classe, onclick: acao }, desenho && icone(desenho), texto);
const redondo = (desenho, nome, acao, classe = "") => h("button", { type: "button", class: "icone " + classe, "aria-label": nome, title: nome, onclick: acao }, icone(desenho));
const nota = (tom, desenho, ...conteudo) => h("div", { class: "nota " + tom }, icone(desenho), h("div", {}, ...conteudo));
const vazio = (desenho, titulo, texto) => h("div", { class: "vazio" }, icone(desenho), h("h2", {}, titulo), h("p", {}, texto));
const iniciais = (nome) => { const p = nome.split(/\s+/).filter((x) => /^\p{L}/u.test(x)); return p.length ? (p[0][0] + (p.length > 1 ? p.at(-1)[0] : "")).toUpperCase() : "#"; };

let relogioAviso;
function avisar(texto) {
  const a = $("#aviso");
  a.textContent = texto;
  a.hidden = false;
  clearTimeout(relogioAviso);
  relogioAviso = setTimeout(() => (a.hidden = true), 4500);
}

const hora = (d) => d.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" });
function dia(d) {
  const zero = (x) => new Date(x.getFullYear(), x.getMonth(), x.getDate()), faz = Math.round((zero(new Date()) - zero(d)) / 864e5);
  return faz === 0 ? "Hoje" : faz === 1 ? "Ontem" : d.toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit", ...(faz > 300 ? { year: "numeric" } : {}) });
}
const quando = (iso) => { const d = new Date(iso), x = dia(d); return x === "Hoje" ? hora(d) : x; };

// ---- estado
const SITUACAO = { pendente: ["Aguardando", "info"], respondida: ["Respondida", "ok"], humano: ["Precisa de você", "warn"], encerrada: ["Encerrada", ""] };
const FILTROS = [["abertas", "Abertas"], ["humano", "Precisam de você"], ["minhas", "Comigo"], ["todas", "Todas"], ["encerrada", "Encerradas"]];
const eIphone = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
const instalado = () => matchMedia("(display-mode: standalone)").matches || navigator.standalone === true;
let resumo = null, tela = { nome: "inicio" }, filtro = "abertas", busca = "", limite = 40, ultimo = "", convite = null, serial = 0, falhas = 0;
const rascunhos = new Map(), editando = new Map(), ocupadas = new Set();

function tema() {
  const escolhido = localStorage.getItem("tema") || "auto", escuro = escolhido === "escuro" || (escolhido === "auto" && matchMedia("(prefers-color-scheme: dark)").matches);
  document.documentElement.dataset.tema = escuro ? "escuro" : "claro";
  $("meta[name=theme-color]").content = escuro ? "#15181f" : "#f1f3f8";
}
matchMedia("(prefers-color-scheme: dark)").addEventListener("change", tema);

async function tentar(acao, dados, muda = true) {
  try {
    return (await pedir(acao, dados, muda)) || {};
  } catch (e) {
    if (["desconhecido", "fora"].includes(e.codigo)) return saiu(e.message);
    avisar(e instanceof Falha ? e.message : "Algo deu errado neste celular. Feche e abra o aplicativo.");
    if (!(e instanceof Falha)) console.error(e);
    return null;
  }
}
async function saiu(motivo) {
  await desligar().catch(() => {});
  resumo = null;
  $("dialog")?.close();
  conectar("", motivo);
  return null;
}

// ---- folha que sobe da parte de baixo
function folha(titulo, ...conteudo) {
  $("dialog")?.close();
  const d = h("dialog", { "aria-label": titulo, onclose: () => d.remove(), onclick: (e) => e.target === d && d.close() },
    h("div", { class: "folha" }, h("div", { class: "linha" }, h("h2", { class: "cresce" }, titulo), redondo("close", "Fechar", () => d.close())), ...conteudo));
  document.body.append(d);
  d.showModal();
  return d;
}
function confirmar(titulo, texto, sim, perigo = false) {
  return new Promise((r) => {
    let certo = false;
    const d = folha(titulo, h("p", { class: "muted" }, texto), h("div", { class: "botoes" }, botao("Cancelar", () => d.close()), botao(sim, () => { certo = true; d.close(); }, perigo ? "perigo" : "principal")));
    d.addEventListener("close", () => r(certo));
  });
}

// ---- instalar e conectar este celular
const noCelular = eIphone || /Android|Mobile/i.test(navigator.userAgent);
const noNavegador = () => { sessionStorage.setItem("no-navegador", 1); conectar(); };
const embutido = /Instagram|FBA[NV]|WhatsApp|; wv\)/.test(navigator.userAgent);      // navegador de dentro de outro aplicativo não instala
async function instalar() {
  const c = convite;
  convite = null;
  await c.prompt();
  const { outcome } = await c.userChoice;
  if (outcome === "accepted") avisar("Instalando. O ícone do Fontivo aparece na tela inicial.");
  if (tela.nome === "instalar") telaInstalar();
}
function telaInstalar() {
  tela = { nome: "instalar" };
  const passos = (...itens) => h("ol", { class: "passos" }, itens.map((i) => h("li", {}, i)));
  const comoInstalar = embutido ? [nota("warn", "alert", `Você está dentro de outro aplicativo. Abra esta página no ${eIphone ? "Safari" : "Chrome"} para instalar.`),
      botao("Copiar endereço", () => navigator.clipboard.writeText(location.href).then(() => avisar("Endereço copiado. Cole no navegador.")), "largo", "copy")]
    : eIphone ? [passos(["Abra esta página no Safari e toque em Compartilhar ", icone("share"), "."], "Escolha Adicionar à Tela de Início e toque em Adicionar.", "Abra o Fontivo pelo novo ícone.")]
    : convite ? [botao("Instalar o Fontivo", instalar, "principal largo", "phone"), h("p", { class: "muted small" }, "O celular pergunta se você quer instalar. Confirme.")]
    : noCelular ? [passos("Abra esta página no Chrome.", "Toque no menu de três pontos, no alto da tela.", "Escolha Instalar aplicativo ou Adicionar à tela inicial.")]
    : [h("p", {}, "Abra esta página no seu iPhone ou Android para instalar. Neste computador, use o Fontivo para Windows.")];
  app.replaceChildren(h("header", { class: "topo" }, h("img", { src: "icone-192.png", alt: "" }), h("div", {}, h("h1", {}, "Fontivo no celular"), h("p", { class: "muted small" }, "iPhone, Android e tablets"))),
    h("main", { class: "corpo" }, h("div", { class: "cartao" }, h("h2", {}, "1. Instale"), comoInstalar),
      h("div", { class: "cartao" }, h("h2", {}, "2. Ligue ao seu computador"), passos("No Fontivo do computador, abra Ajustes, Celular e clique em Conectar um celular.", "Aqui, abra o Fontivo pelo ícone e toque em Ler o QR code.", "Entre com o seu e-mail e a sua senha.")),
      nota("info", "lock", "O celular trabalha junto com o Fontivo do computador, que precisa ficar ligado. Ele não funciona sozinho."),
      botao("Continuar sem instalar", noNavegador, "largo")));
}
/** Lê o QR code com a câmera. A imagem é analisada aqui no celular e não sai dele. */
async function lerComCamera(pronto) {
  const video = h("video", { class: "camera", muted: true, playsinline: true, "aria-label": "Imagem da câmera" }), recado = h("p", { class: "muted", role: "status" }, "Abrindo a câmera...");
  video.muted = true;
  let imagem = null, aberta = true;
  const d = folha("Ler o QR code", video, recado);
  d.addEventListener("close", () => { aberta = false; imagem?.getTracks().forEach((t) => t.stop()); });
  try {
    if (!navigator.mediaDevices?.getUserMedia) throw new DOMException("", "NotFoundError");
    const [{ default: ler }, fluxo] = await Promise.all([import("./leitor.js"), navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: "environment", width: { ideal: 1280 } } })]);
    imagem = fluxo;
    if (!aberta) return fluxo.getTracks().forEach((t) => t.stop());
    video.srcObject = fluxo;
    await video.play();
    recado.textContent = "Aponte para o código na tela do computador.";
    const quadro = document.createElement("canvas"), pincel = quadro.getContext("2d", { willReadFrequently: true });
    while (aberta) {
      const maior = Math.max(video.videoWidth, video.videoHeight), escala = Math.min(1, 800 / (maior || 1));
      if (maior) {
        quadro.width = video.videoWidth * escala;
        quadro.height = video.videoHeight * escala;
        pincel.drawImage(video, 0, 0, quadro.width, quadro.height);
        const achado = ler(pincel.getImageData(0, 0, quadro.width, quadro.height).data, quadro.width, quadro.height, { inversionAttempts: "dontInvert" });
        if (achado?.data) {
          if (lerCodigo(achado.data)) { d.close(); return pronto(achado.data); }
          recado.textContent = "Este QR code não é do Fontivo. Use o de Ajustes, Celular, no computador.";
        }
      }
      await new Promise((r) => setTimeout(r, 150));
    }
  } catch (e) {
    if (!aberta) return;
    video.hidden = true;
    recado.textContent = e.name === "NotAllowedError" ? "A câmera está bloqueada para o Fontivo. Libere nos ajustes do celular ou cole o código." : "Não foi possível abrir a câmera. Cole o código que aparece no computador.";
  }
}
/** O código como aparece no computador, sem o endereço em volta. */
function codigoCurto(t) {
  const c = t && lerCodigo(t);
  return c ? (c.empresa ? c.empresa + "/" : "") + c.codigo.match(/.{4}/g).join("-") : t;
}
function conectar(codigo = "", motivo = "") {
  if (!codigo && !motivo && !instalado() && !sessionStorage.getItem("no-navegador")) return telaInstalar();
  codigo = codigoCurto(codigo);
  tela = { nome: "conectar" };
  const guia = eIphone && !instalado() && !sessionStorage.getItem("no-navegador");
  const cabeca = h("header", { class: "topo" }, h("img", { src: "icone-192.png", alt: "" }), h("div", {}, h("h1", {}, "Fontivo"), h("p", { class: "muted small" }, "Atenda pelo celular")));
  if (guia) {
    app.replaceChildren(cabeca, h("main", { class: "corpo" }, motivo && nota("warn", "alert", motivo),
      h("div", { class: "cartao" }, h("h2", {}, "Instale no iPhone"), h("ol", { class: "passos" },
        h("li", {}, "No Safari, toque em Compartilhar ", icone("share"), "."), h("li", {}, "Escolha Adicionar à Tela de Início e confirme."),
        h("li", {}, "Volte aqui e toque em Copiar código."), h("li", {}, "Abra o Fontivo pelo novo ícone e cole o código, ou leia o QR code por lá.")),
        codigo && botao("Copiar código", () => navigator.clipboard.writeText(codigo).then(() => avisar("Código copiado. Abra o Fontivo pelo ícone."), () => avisar("Não deu para copiar. Digite o código que está no computador.")), "principal largo", "copy")),
      h("p", { class: "muted small" }, "Só o aplicativo instalado recebe avisos no iPhone (iOS 16.4 ou mais novo)."),
      botao("Continuar no navegador, sem avisos", () => { sessionStorage.setItem("no-navegador", 1); conectar(codigo); }, "largo")));
    return;
  }
  const erro = h("p", { class: "erro", role: "alert", hidden: true }), nova = h("label", { class: "campo", hidden: true }, "Crie a sua senha", h("small", {}, "A senha atual é provisória. Use pelo menos 10 letras, números ou símbolos."), h("input", { name: "nova", type: "password", autocomplete: "new-password", maxlength: 128 }));
  const enviar = h("button", { class: "botao principal largo" }, "Entrar");
  const formulario = h("form", { class: "cartao", onsubmit: async (e) => {
    e.preventDefault();
    const d = Object.fromEntries(new FormData(formulario));
    if (!d.codigo || !d.email || !d.senha) { erro.textContent = "Preencha o código, o e-mail e a senha."; erro.hidden = false; return; }
    enviar.disabled = true; enviar.textContent = "Entrando..."; erro.hidden = true;
    try {
      await entrar(d.codigo, { email: d.email, senha: d.senha, nova: d.nova, aparelho: nomeDoAparelho() });
      history.replaceState(null, "", location.pathname);
      navigator.storage?.persist?.();
      await iniciar();
      if (instalado() || !eIphone) setTimeout(oferecerAvisos, 600);
    } catch (x) {
      if (x.codigo === "trocar_senha") { nova.hidden = false; nova.querySelector("input").focus(); }
      erro.textContent = x instanceof Falha ? x.message : "Este navegador não conseguiu guardar a chave. Saia do modo anônimo e tente de novo.";
      erro.hidden = false;
      if (!(x instanceof Falha)) console.error(x);
    } finally { enviar.disabled = false; enviar.textContent = "Entrar"; }
  } },
  h("h2", {}, "Ligar este celular"),
  botao("Ler o QR code", () => lerComCamera((lido) => { formulario.elements.codigo.value = codigoCurto(lido); formulario.elements.email.focus(); avisar("Código lido. Agora entre com e-mail e senha."); }), "largo", "camera"),
  h("label", { class: "campo" }, "Código", h("small", {}, "No computador: Ajustes, Celular, Conectar um celular."), h("input", { name: "codigo", class: "codigo", value: codigo, autocomplete: "off", autocapitalize: "off", spellcheck: "false", maxlength: 300 })),
  h("label", { class: "campo" }, "E-mail", h("input", { name: "email", type: "email", autocomplete: "username", inputmode: "email", maxlength: 254 })),
  h("label", { class: "campo" }, "Senha", h("small", {}, "A mesma do Fontivo no computador."), h("input", { name: "senha", type: "password", autocomplete: "current-password", maxlength: 128 })),
  nova, erro, enviar);
  app.replaceChildren(cabeca, h("main", { class: "corpo" }, motivo && nota("warn", "alert", motivo), formulario,
    nota("info", "lock", "O que você vê e escreve aqui vai cifrado direto para o seu computador. Nada fica guardado na internet.")));
}
function nomeDoAparelho() {
  const u = navigator.userAgent;
  const tipo = /iPhone/.test(u) ? "iPhone" : eIphone ? "iPad" : /Android/.test(u) ? (/Mobile/.test(u) ? "Celular Android" : "Tablet Android") : /Windows/.test(u) ? "Windows" : /Mac/.test(u) ? "Mac" : "Aparelho";
  const navegador = /Edg/.test(u) ? "Edge" : /SamsungBrowser/.test(u) ? "Samsung Internet" : /Firefox|FxiOS/.test(u) ? "Firefox" : /Chrome|CriOS/.test(u) ? "Chrome" : /Safari/.test(u) ? "Safari" : "";
  return navegador ? `${tipo}, ${navegador}` : tipo;
}

// ---- avisos
const temAvisos = () => "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;
async function ligarAvisos(testar = true) {
  if (!temAvisos()) { avisar(eIphone && !instalado() ? "No iPhone, os avisos só funcionam no aplicativo instalado na Tela de Início." : "Este navegador não recebe avisos. Use o Chrome atualizado."); return false; }
  if ((await Notification.requestPermission()) !== "granted") { avisar("Os avisos estão bloqueados. Libere o Fontivo em Notificações, nos ajustes do celular."); return false; }
  try {
    const r = await navigator.serviceWorker.ready, chave = bytes(resumo.aviso.chave);
    let s = await r.pushManager.getSubscription();
    if (s && b64(s.options.applicationServerKey || new ArrayBuffer(0)) !== resumo.aviso.chave) { await s.unsubscribe(); s = null; }
    s ||= await r.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: chave });
    const dados = s.toJSON();
    if (!(await tentar("avisos", { assinatura: { endpoint: dados.endpoint, keys: dados.keys }, testar }))) return false;
    localStorage.setItem("endereco", dados.endpoint);
    await atualizarResumo();
    return true;
  } catch (e) {
    console.error(e);
    avisar("O celular não conseguiu ligar os avisos agora. Confira a internet e tente de novo.");
    return false;
  }
}
async function desligarAvisos() {
  await tentar("avisos", { assinatura: null });
  await (await navigator.serviceWorker?.getRegistration())?.pushManager?.getSubscription().then((s) => s?.unsubscribe()).catch(() => {});
  await atualizarResumo();
}
async function conferirAvisos() {       // o celular às vezes troca o endereço dos avisos sozinho
  if (!resumo?.aviso.ligado || !temAvisos() || Notification.permission !== "granted") return;
  const s = await (await navigator.serviceWorker.ready).pushManager.getSubscription();
  if (!s || s.endpoint !== localStorage.getItem("endereco")) ligarAvisos(false);
}
function oferecerAvisos() {
  if (!resumo || resumo.aviso.ligado || !temAvisos() || Notification.permission === "denied") return;
  const d = folha("Quer ser chamado neste celular?", h("p", { class: "muted" }, "O Fontivo avisa quando um cliente precisa de você e diz o que a IA não soube responder."),
    botao("Ligar avisos", () => { d.close(); ligarAvisos().then(() => tela.nome === "mais" && mostrar()); }, "principal largo", "bell"), botao("Agora não", () => d.close(), "largo"));
}

// ---- estrutura com as abas
const ABAS = [["inicio", "Início", "home"], ["conversas", "Conversas", "chat"], ["ensinar", "Ensinar", "book"], ["mais", "Mais", "gear"]];
function moldura(titulo, subtitulo, ...conteudo) {
  const corpo = h("main", { class: "corpo" }, ...conteudo), n = resumo?.contagem.humano || 0;
  const rolagem = $(".corpo")?.dataset.tela === tela.nome ? $(".corpo").scrollTop : 0;
  corpo.dataset.tela = tela.nome;
  app.replaceChildren(h("header", { class: "topo" }, h("div", {}, h("h1", {}, titulo), subtitulo && h("p", { class: "muted small" }, subtitulo))), faixa(), corpo,
    h("nav", { class: "abas", "aria-label": "Áreas" }, ABAS.map(([k, nome, d]) => h("button", { type: "button", "aria-current": tela.nome === k && "page", onclick: () => ir(k) }, icone(d), nome,
      k === "conversas" && n > 0 && h("span", { class: "conta", "aria-label": `${n} precisam de você` }, n > 99 ? "99+" : n)))));
  corpo.scrollTop = rolagem;
}
const faixa = () => h("div", { class: "faixa", role: "status", hidden: falhas < 2 }, "Sem ligação com o computador. Tentando de novo...");
function ir(nome, dados = {}, historia = true) {
  if (tela.nome === "conversa") guardarRascunho();
  tela = { nome, ...dados };
  ultimo = "";
  const endereco = nome === "conversa" ? "#/c/" + dados.id : nome === "inicio" ? "#/" : "#/" + nome;
  if (historia && location.hash !== endereco) history.pushState(null, "", endereco);
  $("dialog")?.close();
  mostrar();
}
function peloEndereco() {
  const [, nome, id] = location.hash.split("/");
  if (!resumo) return;
  if (nome === "c" && /^[0-9a-f]{32}$/.test(id || "")) ir("conversa", { id }, false);
  else ir(ABAS.some((a) => a[0] === nome) ? nome : "inicio", {}, false);
}
addEventListener("popstate", peloEndereco);

/** Busca os dados da tela e só redesenha quando algo mudou, para não atrapalhar quem está lendo ou escrevendo. */
async function mostrar() {
  const vez = ++serial, alvo = tela;
  const TELAS = { inicio: [() => atualizarResumo(), telaInicio], conversas: [() => pedir("conversas", { filtro, busca, limite }), telaConversas],
    conversa: [() => pedir("conversa", { id: alvo.id }), telaConversa], ensinar: [async () => ({ perguntas: (await pedir("perguntas")).linhas, saberes: (await pedir("saberes", { busca: alvo.busca || "" })).linhas }), telaEnsinar], mais: [() => atualizarResumo(), telaMais] };
  const [buscar, desenhar] = TELAS[alvo.nome] || [];
  if (!buscar) return;
  if (!ultimo) alvo.nome === "conversa" ? esperandoConversa() : alvo.dados || moldura(ABAS.find((a) => a[0] === alvo.nome)[1], "", h("p", { class: "muted gira", role: "status" }, "Carregando..."));
  try {
    const dados = await buscar();
    if (vez !== serial || tela !== alvo) return;
    const voltou = falhas > 0;
    falhas = 0;
    const agora = JSON.stringify(dados);
    if (agora !== ultimo || voltou) { ultimo = agora; alvo.dados = dados; desenhar(dados); }
  } catch (e) {
    if (["desconhecido", "fora"].includes(e.codigo)) return saiu(e.message);
    if (vez !== serial || tela !== alvo) return;
    if (!(e instanceof Falha)) console.error(e);
    falhas++;
    const f = $(".faixa");
    if (f) f.hidden = falhas < 2;
    if (e.codigo === "nao_encontrado" && alvo.nome === "conversa") { avisar(e.message); return ir("conversas"); }
    if (!alvo.dados) {
      const recado = h("div", { class: "vazio" }, icone("alert"), h("h2", {}, "Não foi possível abrir"), h("p", {}, e instanceof Falha ? e.message : "Algo deu errado neste celular."), botao("Tentar de novo", () => mostrar(), "principal", "refresh"));
      alvo.nome === "conversa" ? $(".papo")?.replaceChildren(recado) : moldura(ABAS.find((a) => a[0] === alvo.nome)[1], "", recado);
    }
  }
}
async function atualizarResumo() {
  resumo = await pedir("resumo");
  const n = resumo.contagem.humano || 0;
  n ? navigator.setAppBadge?.(n).catch(() => {}) : navigator.clearAppBadge?.().catch(() => {});
  return resumo;
}
const RITMO = { conversa: 4000, conversas: 8000, inicio: 15000, ensinar: 30000, mais: 60000 };
let batida = Date.now(), batidaResumo = Date.now();
setInterval(() => {
  if (document.hidden || !resumo || !RITMO[tela.nome]) return;
  if (Date.now() - batida > RITMO[tela.nome] * Math.min(8, falhas + 1)) { batida = Date.now(); mostrar(); }
  if (tela.nome === "conversas" && Date.now() - batidaResumo > 20000) { batidaResumo = Date.now(); atualizarResumo().catch(() => {}); }
}, 1000);
document.addEventListener("visibilitychange", () => { if (!document.hidden && resumo) { batida = Date.now(); mostrar(); } else guardarRascunho(); });
addEventListener("online", () => resumo && mostrar());

// ---- início
function telaInicio(r) {
  const n = r.contagem.humano || 0, a = r.auto, maior = Math.max(1, ...r.semana.dias.map((d) => d[1]));
  const chave = h("button", { type: "button", class: "chave", role: "switch", "aria-checked": String(a.ligada), "aria-label": "Respostas automáticas", onclick: async () => {
    if (!a.ligada && !a.falta && !(await confirmar("Ligar respostas automáticas", "A IA vai responder sozinha os clientes do WhatsApp, a partir das próximas mensagens. O que ela não souber fica para você.", "Ligar"))) return;
    if (await tentar("auto", { ligar: !a.ligada })) avisar(a.ligada ? "Respostas automáticas desligadas." : "Respostas automáticas ligadas.");
    ultimo = ""; mostrar();
  } });
  moldura(r.eu.nome ? `Olá, ${r.eu.nome.split(" ")[0]}` : "Início", r.empresa,
    r.parada && nota("danger", "alert", h("strong", {}, "A IA está parada. "), r.parada), r.problema && nota("danger", "alert", h("strong", {}, "WhatsApp: "), r.problema),
    h("button", { type: "button", class: "cartao", onclick: () => { filtro = "humano"; ir("conversas"); } }, h("div", { class: "linha" }, h("div", { class: "cresce" }, h("div", { class: "numero" }, n), h("p", {}, n === 1 ? "cliente precisa de você" : "clientes precisam de você")),
      n > 0 ? h("span", { class: "selo warn" }, "Atender") : h("span", { class: "selo ok" }, "Tudo em dia"))),
    h("div", { class: "par" }, h("button", { type: "button", class: "cartao", onclick: () => { filtro = "minhas"; ir("conversas"); } }, h("div", { class: "numero" }, r.comigo), h("p", { class: "muted" }, "Comigo")),
      h("button", { type: "button", class: "cartao", onclick: () => ir("ensinar") }, h("div", { class: "numero" }, r.sem_resposta), h("p", { class: "muted" }, "Para ensinar"))),
    h("div", { class: "cartao" }, h("div", { class: "linha" }, h("div", { class: "cresce" }, h("h2", {}, "Respostas automáticas"), h("p", { class: "muted small" }, a.ativa ? "A IA está atendendo sozinha." : a.ligada && a.falta ? `Ligadas, mas falta: ${a.falta}.` : "Nada sai sem a aprovação de alguém.")),
      r.eu.dono ? chave : h("span", { class: "selo " + (a.ativa ? "ok" : "") }, a.ativa ? "Ligadas" : a.ligada ? "Paradas" : "Desligadas")), a.falta && !a.ligada && r.eu.dono && h("p", { class: "muted small" }, `Para ligar, no computador: ${a.falta}.`)),
    h("div", { class: "cartao" }, h("h2", {}, "Conversas nos últimos 7 dias"), h("div", { class: "barras", role: "img", "aria-label": r.semana.dias.map(([d, v]) => `${new Date(d + "T12:00").toLocaleDateString("pt-BR", { weekday: "long" })}: ${v}`).join("; ") }, r.semana.dias.map(([d, v]) => {
      const barra = h("i"); barra.style.height = `${Math.round((v / maior) * 62)}%`;
      return h("div", {}, h("span", {}, v), barra, h("span", {}, new Date(d + "T12:00").toLocaleDateString("pt-BR", { weekday: "short" }).replace(".", "")));
    })), h("p", { class: "muted small" }, `Respostas da IA sozinha: ${r.semana.ia}. Tempo médio de resposta: ${r.semana.tempo}.`)));
}

// ---- conversas
const pessoa = (id) => (id === resumo.eu.id ? "você" : resumo.pessoas.find((p) => p.id === id)?.nome || "");
let esperaBusca;
function telaConversas(r) {
  const focado = document.activeElement?.name === "busca", ponto = focado ? document.activeElement.selectionStart : 0;
  const campo = h("input", { name: "busca", type: "search", placeholder: "Buscar cliente ou mensagem", "aria-label": "Buscar", value: busca, enterkeyhint: "search", maxlength: 100, oninput: () => {
    busca = campo.value; clearTimeout(esperaBusca); esperaBusca = setTimeout(() => { limite = 40; mostrar(); }, 400); } });
  moldura("Conversas", "", campo, h("div", { class: "filtros" }, FILTROS.map(([k, nome]) => h("button", { type: "button", "aria-pressed": String(filtro === k), onclick: () => { filtro = k; limite = 40; ultimo = ""; mostrar(); } }, nome))),
    r.linhas.length ? h("div", { class: "lista" }, r.linhas.map((c) => {
      const [texto, tom] = SITUACAO[c.situacao], quem = pessoa(c.com);
      return h("button", { type: "button", class: "item", onclick: () => ir("conversa", { id: c.id }) }, h("span", { class: "rosto", "aria-hidden": "true" }, iniciais(c.cliente)),
        h("div", { class: "cresce" }, h("div", { class: "linha" }, h("strong", { class: "cresce corta" }, c.cliente), h("span", { class: "muted small" }, quando(c.quando))),
          h("p", { class: "muted small duas" }, c.motivo || c.texto), h("span", { class: "selo " + tom }, c.situacao === "humano" && quem && quem !== "você" ? `Com ${quem.split(" ")[0]}` : texto)));
    })) : vazio("chat", busca ? "Nada encontrado" : "Nenhuma conversa aqui", busca ? "Tente outro nome ou outra palavra." : "Quando um cliente escrever, a conversa aparece nesta lista."),
    r.mais && botao("Mostrar mais", () => { limite = Math.min(200, limite + 40); mostrar(); }, "largo"));
  if (focado) { const novo = $("input[name=busca]"); novo.focus(); novo.setSelectionRange(ponto, ponto); }
}

function guardarRascunho() {
  const t = $("#mensagem");
  if (t && tela.id) t.value.trim() ? rascunhos.set(tela.id, t.value) : rascunhos.delete(tela.id);
}
const crescer = (t) => { t.style.height = "auto"; t.style.height = Math.min(t.scrollHeight + 2, 150) + "px"; };

function esperandoConversa() {
  const id = tela.id;
  const t = h("textarea", { id: "mensagem", rows: 1, placeholder: "Escreva para o cliente", "aria-label": "Mensagem", maxlength: 4000, oninput: () => crescer(t) }, rascunhos.get(id) || "");
  app.replaceChildren(h("header", { class: "topo" }, redondo("back", "Voltar", () => ir("conversas")), h("div", { id: "quem" }, h("h2", { class: "corta" }, "Conversa")), h("div", { id: "opcoes" })), faixa(),
    h("main", { class: "papo", tabindex: -1 }, h("p", { class: "muted gira", role: "status" }, "Carregando...")),
    h("footer", { class: "fim" }, h("div", { id: "ia" }), h("div", { class: "escrever", hidden: true }, redondo("bolt", "Respostas prontas", () => prontas(id)), t, redondo("send", "Enviar", () => responder(id), "principal"))));
  $(".topo > #opcoes").style.flex = "none";
  crescer(t);
}

function telaConversa(c) {
  const papo = $(".papo"), noFim = papo.scrollHeight - papo.scrollTop - papo.clientHeight < 90 || !papo.dataset.pronto;
  const [texto, tom] = SITUACAO[c.situacao], quem = pessoa(c.com), encerrada = c.situacao === "encerrada";
  $("#quem").replaceChildren(h("h2", { class: "corta" }, c.cliente), h("span", { class: "selo " + tom }, c.situacao === "humano" && quem && quem !== "você" ? `Com ${quem}` : texto), c.canal === "simulado" ? h("span", { class: "muted small" }, " Teste") : "");
  $("#opcoes").replaceChildren(redondo("more", "Opções da conversa", () => opcoes(c)));
  let anterior = "";
  const linhas = [];
  if (c.antigas) linhas.push(h("p", { class: "dia" }, "As mensagens mais antigas estão no computador."));
  for (const m of c.mensagens) {
    const d = new Date(m.quando), nome = dia(d);
    if (nome !== anterior) linhas.push(h("p", { class: "dia" }, (anterior = nome)));
    const autor = m.de === "cliente" ? "" : m.de === "ia" ? (m.sozinha ? "IA, sozinha" : "IA, com aprovação") : "Equipe";
    linhas.push(h("div", { class: "balao" + (m.de === "cliente" ? "" : " nosso") }, m.texto, h("small", {}, [autor, hora(d), m.falhou ? "" : m.entrega].filter(Boolean).join(" · ")),
      m.fontes.length > 0 && h("small", {}, "Fonte: " + m.fontes.join(", ")),
      m.falhou && h("small", { class: "erro" }, `${m.entrega}. ${m.erro}`), m.falhou && !encerrada && botao("Enviar de novo", (e) => acao(c.id, "reenviar", { mensagem: m.id }, e.currentTarget))));
  }
  papo.replaceChildren(...linhas);
  papo.dataset.pronto = 1;
  $(".escrever").hidden = encerrada;
  $("#ia").replaceChildren(...painelDaIa(c, encerrada));
  $("#ia").hidden = !$("#ia").childElementCount;
  if (noFim) papo.scrollTop = papo.scrollHeight;
}

function painelDaIa(c, encerrada) {
  if (encerrada) return [h("div", { class: "linha" }, h("p", { class: "cresce muted" }, "Atendimento encerrado."), botao("Reabrir", (e) => acao(c.id, "reabrir", {}, e.currentTarget)))];
  if (ocupadas.has(c.id)) return [h("p", { class: "muted gira", role: "status" }, "A IA está preparando a resposta...")];
  const s = c.sugestao, partes = [], editar = editando.get(c.id);
  const ensinar = (x) => !x.ensinada && (x.tipo === "sem_evidencia" || x.falta) && botao("Ensinar a IA", () => formularioSaber({ pergunta: x.id, titulo: x.falta || ultimaPergunta(c) }), "", "book");
  if (editar && s?.id !== editar) { editando.delete(c.id); avisar("Chegou algo novo. Confira antes de enviar."); }
  if (editando.has(c.id)) return [h("div", { class: "linha" }, h("p", { class: "cresce small muted" }, "Você está editando a resposta da IA."), botao("Cancelar", () => { editando.delete(c.id); rascunhos.delete(c.id); $("#mensagem").value = ""; crescer($("#mensagem")); redesenhar(); }))];
  if (s?.texto) {
    partes.push(h("section", { class: "sugestao" }, h("h3", {}, icone("spark"), s.titulo), h("div", { class: "texto" }, s.texto), s.falta && h("p", { class: "small" }, h("strong", {}, "Falta responder: "), s.falta),
      s.fontes.length > 0 && h("p", { class: "muted small" }, "Fonte: " + s.fontes.join(", ")),
      h("div", { class: "botoes" }, botao("Enviar", (e) => aprovar(c, s, e.currentTarget), "principal"), botao("Editar", () => { editando.set(c.id, s.id); const t = $("#mensagem"); t.value = s.texto; crescer(t); redesenhar(); t.focus(); }),
        ensinar(s), botao("Descartar", (e) => acao(c.id, "descartar", { sugestao: s.id }, e.currentTarget)))));
  } else if (s || c.motivo) {
    const x = s || c.ultima;
    partes.push(nota("warn", "alert", c.motivo || s.motivo || s.titulo, x && ensinar(x)));
  } else if (c.parada) partes.push(nota("danger", "alert", c.parada));
  else if (c.situacao === "pendente" && !c.ia_fora) partes.push(botao("Preparar resposta com a IA", () => preparar(c.id), "largo", "spark"));
  return partes;
}
const redesenhar = () => tela.nome === "conversa" && tela.dados && telaConversa(tela.dados);
const ultimaPergunta = (c) => c.mensagens.findLast((m) => m.de === "cliente")?.texto.replace(/\s+/g, " ").slice(0, 160) || "";

async function acao(id, nome, dados = {}, alvo = null, certo = "") {
  if (alvo) alvo.disabled = true;
  const r = await tentar(nome, { conversa: id, ...dados });
  if (alvo) alvo.disabled = false;
  if (r && certo) avisar(certo);
  if (r?.abrir) concluirNoWhats(r);
  if (tela.nome === "conversa") mostrar();
  return r;
}
function concluirNoWhats(r) {
  const d = folha("Falta um toque", h("p", { class: "muted" }, r.copiar ? "O texto é longo: copie, abra a conversa e cole." : "O texto já vai pronto. No WhatsApp, é só tocar em enviar."),
    r.copiar && botao("Copiar texto", () => navigator.clipboard.writeText(r.copiar).then(() => avisar("Texto copiado.")), "largo", "copy"),
    h("a", { class: "botao principal largo", href: r.abrir, target: "_blank", rel: "noopener", onclick: () => setTimeout(() => d.close(), 300) }, icone("open"), "Abrir no WhatsApp"));
}
async function aprovar(c, s, alvo) { await acao(c.id, "aprovar", { sugestao: s.id, texto: s.texto }, alvo); }
async function responder(id) {
  const t = $("#mensagem"), escrito = t.value.trim(), sugestao = editando.get(id);
  if (!escrito || t.disabled) return;
  t.disabled = true;
  const r = await acao(id, sugestao ? "aprovar" : "responder", { texto: escrito, ...(sugestao ? { sugestao } : {}) });
  t.disabled = false;
  if (!r) return;
  editando.delete(id);
  rascunhos.delete(id);
  const campo = $("#mensagem");
  if (tela.id === id && campo && campo.value.trim() === escrito) campo.value = "";      // quem saiu e voltou durante o envio
  t.value = "";
  if (t.isConnected) { crescer(t); const p = $(".papo"); p.scrollTop = p.scrollHeight; }
}
async function preparar(id) {
  ocupadas.add(id);
  redesenhar();
  await tentar("preparar", { conversa: id });
  ocupadas.delete(id);
  if (tela.nome === "conversa") { ultimo = " "; mostrar(); }
}
async function prontas(id) {
  const r = await tentar("prontas", { conversa: id }, false);
  if (!r) return;
  const d = folha("Respostas prontas", r.linhas.length ? h("div", { class: "lista" }, r.linhas.map((x) => h("button", { type: "button", class: "item", onclick: () => {
    const t = $("#mensagem"); t.value = t.value.trim() ? t.value.trimEnd() + "\n" + x.texto : x.texto; d.close(); crescer(t); t.focus(); } }, h("div", { class: "cresce" }, h("strong", {}, x.titulo), h("p", { class: "muted small duas" }, x.texto)))))
    : vazio("bolt", "Nenhuma resposta pronta", "Crie no computador, no raio ao lado do campo de mensagem."));
}
function opcoes(c) {
  const encerrada = c.situacao === "encerrada", fazer = (nome, dados, certo) => () => { d.close(); acao(c.id, nome, dados, null, certo); };
  const devolver = c.ia_fora || c.situacao === "humano";
  const d = folha(c.cliente, !encerrada && h("div", { class: "botoes" },
    devolver ? botao("Devolver à IA", fazer("devolver", {}, "A IA volta a cuidar desta conversa."), "", "spark") : botao("Assumir a conversa", fazer("assumir", {}, "A conversa está com você. A IA parou nela."), "", "person"),
    !c.parada && botao("Nova resposta da IA", () => { d.close(); preparar(c.id); }, "", "refresh")),
    !encerrada && h("label", { class: "campo" }, "Responsável", h("select", { onchange: (e) => { const p = e.target.value; d.close(); acao(c.id, "atribuir", { pessoa: p }, null, p ? `Agora está com ${pessoa(p)}.` : "Agora está com toda a equipe."); } },
      h("option", { value: "" }, "Toda a equipe"), resumo.pessoas.map((p) => h("option", { value: p.id, selected: p.id === c.com }, p.id === resumo.eu.id ? `${p.nome} (você)` : p.nome)))),
    encerrada ? botao("Reabrir", fazer("reabrir"), "largo") : botao("Encerrar atendimento", async () => { if (await confirmar("Encerrar atendimento", "Se o cliente escrever de novo, uma nova conversa começa.", "Encerrar")) acao(c.id, "encerrar", {}, null, "Atendimento encerrado."); }, "largo"));
}

// ---- ensinar
function telaEnsinar(r) {
  const focado = document.activeElement?.name === "saber", ponto = focado ? document.activeElement.selectionStart : 0;
  const campo = h("input", { name: "saber", type: "search", placeholder: "Buscar no que a IA sabe", "aria-label": "Buscar no que a IA sabe", value: tela.busca || "", maxlength: 100, oninput: () => { tela.busca = campo.value; clearTimeout(esperaBusca); esperaBusca = setTimeout(mostrar, 400); } });
  moldura("Ensinar a IA", "Ela só responde com o que está aqui.",
    r.perguntas.length > 0 && h("h2", {}, "Perguntas sem resposta"),
    r.perguntas.length > 0 && h("div", { class: "lista" }, r.perguntas.map((p) => h("div", { class: "item" }, h("div", { class: "cresce" }, h("p", { class: "duas" }, p.pergunta), h("p", { class: "muted small" }, `${p.cliente} · ${quando(p.quando)}`),
      h("div", { class: "botoes" }, botao("Ensinar", () => formularioSaber({ pergunta: p.id, titulo: p.pergunta.replace(/\s+/g, " ").slice(0, 160) }), "principal"), botao("Dispensar", async () => { await tentar("dispensar", { pergunta: p.id }); mostrar(); })))))),
    h("div", { class: "linha" }, h("h2", { class: "cresce" }, "O que a IA sabe"), botao("Adicionar", () => formularioSaber({}), "", "plus")), campo,
    r.saberes.length ? h("div", { class: "lista" }, r.saberes.map((s) => h("button", { type: "button", class: "item", onclick: async () => { const x = await tentar("saber", { id: s.id }, false); if (x) formularioSaber(x); } },
      h("div", { class: "cresce" }, h("strong", {}, s.titulo), h("p", { class: "muted small duas" }, s.texto)), !s.ativo && h("span", { class: "selo" }, "Desativado"))))
      : vazio("book", tela.busca ? "Nada encontrado" : "A IA ainda não sabe nada", tela.busca ? "Tente outra palavra." : "Adicione horários, preços e entregas para ela responder."));
  if (focado) { const novo = $("input[name=saber]"); novo.focus(); novo.setSelectionRange(ponto, ponto); }
}
function formularioSaber(x) {
  const titulo = h("input", { value: x.titulo || "", maxlength: 160 }), texto = h("textarea", { rows: 6, maxlength: 20000, value: x.texto || "" });
  const categoria = h("select", {}, resumo.categorias.map((c) => h("option", { selected: c === (x.categoria || "Geral") }, c)));
  const longo = (x.texto || "").length > 20000;
  const d = folha(x.id ? "Editar informação" : "Ensinar a IA", longo && nota("info", "alert", "Este texto é longo demais para editar no celular. Use o computador."), h("label", { class: "campo" }, "Pergunta ou assunto", titulo),
    h("label", { class: "campo" }, "O que a IA deve responder", h("small", {}, "Escreva só o que a empresa confirma."), texto), h("label", { class: "campo" }, "Categoria", categoria),
    !longo && botao("Salvar", async (e) => {
      const alvo = e.currentTarget;
      alvo.disabled = true;
      const r = await tentar("salvar", { id: x.id || "", titulo: titulo.value, texto: texto.value, categoria: categoria.value, pergunta: x.pergunta || "" });
      alvo.disabled = false;
      if (r) { d.close(); avisar(x.pergunta ? "Pronto. A IA aprendeu e está preparando a resposta." : "Pronto. A IA já pode usar esta informação."); mostrar(); }
    }, "principal largo"));
}

// ---- mais
function telaMais(r) {
  const escolhido = localStorage.getItem("tema") || "auto";
  const chave = (nome, ligado, mudar) => h("button", { type: "button", class: "chave", role: "switch", "aria-label": nome, "aria-checked": String(ligado), onclick: async (e) => { e.currentTarget.disabled = true; await mudar(); ultimo = ""; mostrar(); } });
  moldura("Mais", r.eu.nome,
    !instalado() && h("div", { class: "cartao" }, h("h2", {}, "Instalar o aplicativo"), convite ? h("p", { class: "muted" }, "Ele ganha um ícone e abre em tela cheia.") : h("p", { class: "muted" }, eIphone ? "No Safari, toque em Compartilhar e em Adicionar à Tela de Início." : "No menu do navegador, toque em Instalar aplicativo ou Adicionar à tela inicial."),
      convite && botao("Instalar", async () => { await instalar(); telaMais(r); }, "principal", "phone")),
    h("div", { class: "cartao" }, h("div", { class: "linha" }, h("div", { class: "cresce" }, h("h2", {}, "Avisos neste celular"), h("p", { class: "muted small" }, "Quando um cliente precisa de você.")), chave("Avisos neste celular", r.aviso.ligado, () => (r.aviso.ligado ? desligarAvisos() : ligarAvisos()))),
      r.aviso.ligado && h("div", { class: "linha" }, h("div", { class: "cresce" }, h("h2", {}, "Esconder o texto"), h("p", { class: "muted small" }, "O aviso não mostra o nome nem a pergunta do cliente.")), chave("Esconder o texto", r.aviso.esconder, () => tentar("avisos", { esconder: !r.aviso.esconder }))),
      r.aviso.ligado && botao("Enviar um aviso de teste", async () => (await tentar("avisos", { testar: true })) && avisar("Aviso enviado. Ele deve chegar em instantes."), "", "bell")),
    h("div", { class: "cartao" }, h("h2", {}, "Aparência"), h("div", { class: "escolha" }, [["auto", "Automática"], ["claro", "Clara"], ["escuro", "Escura"]].map(([k, nome]) => { const b = botao(nome, () => { localStorage.setItem("tema", k); tema(); telaMais(r); }); b.setAttribute("aria-pressed", String(escolhido === k)); return b; }))),
    h("div", { class: "cartao" }, h("h2", {}, "Conta"), h("p", { class: "muted" }, `${r.eu.nome} · ${r.eu.dono ? "Dono" : "Atendente"} · ${r.empresa}`), h("p", { class: "muted small" }, "Plano, IA, WhatsApp e equipe são ajustados no computador, que precisa ficar ligado com o Fontivo aberto."),
      botao("Sair deste celular", async () => {
        if (!(await confirmar("Sair deste celular", "Para usar de novo, será preciso outro código do computador.", "Sair", true))) return;
        if (await tentar("sair")) { await (await navigator.serviceWorker?.getRegistration())?.pushManager?.getSubscription().then((s) => s?.unsubscribe()).catch(() => {}); saiu("Você saiu deste celular."); }
      }, "perigo")),
    h("p", { class: "muted small" }, `Fontivo ${r.versao}`));
}

// ---- começo
addEventListener("beforeinstallprompt", (e) => { e.preventDefault(); convite = e; if (tela.nome === "mais" && tela.dados) telaMais(tela.dados); if (tela.nome === "instalar") telaInstalar(); });
navigator.serviceWorker?.addEventListener("message", (e) => {
  if (e.data?.abrir === undefined) return;
  if (!resumo) return history.replaceState(null, "", e.data.abrir ? "#/c/" + e.data.abrir : "#/");      // abre assim que a ligação voltar
  e.data.abrir ? ir("conversa", { id: e.data.abrir }) : ir("inicio");
});
async function iniciar() {
  app.replaceChildren(h("main", { class: "corpo" }, h("div", { class: "vazio" }, h("p", { class: "gira", role: "status" }, "Abrindo o Fontivo..."))));
  try {
    await atualizarResumo();
    falhas = 0;
    peloEndereco();
    conferirAvisos().catch(() => {});
  } catch (e) {
    if (["desconhecido", "fora"].includes(e.codigo)) return saiu(e.message);
    if (!(e instanceof Falha)) console.error(e);
    app.replaceChildren(h("main", { class: "corpo" }, h("div", { class: "vazio" }, icone("alert"), h("h1", {}, e.codigo !== "sem_internet" ? "Computador desligado" : navigator.onLine === false ? "Celular sem internet" : "Sem ligação"), h("p", {}, e.message), e.codigo !== "sem_internet" && h("p", {}, "Ligue o computador e deixe o Fontivo aberto."), botao("Tentar de novo", iniciar, "principal", "refresh"))));
    clearTimeout(iniciar.volta);
    iniciar.volta = setTimeout(() => !resumo && !["conectar", "instalar"].includes(tela.nome) && iniciar(), 15000);
  }
}
tema();
navigator.serviceWorker?.register("sw.js").catch(() => {});
const codigoDoEndereco = () => { const t = decodeURIComponent(location.hash.match(/^#(?:codigo|ligar)=([\w/%-]+)$/)?.[1] || ""); return lerCodigo(t) ? t : ""; };
const codigo = codigoDoEndereco();
if (codigo) history.replaceState(null, "", location.pathname);       // o código não fica no histórico do navegador
(await abrir().catch(() => false)) && !codigo ? iniciar() : conectar(codigo);
addEventListener("hashchange", () => { const c = codigoDoEndereco(); if (c) { history.replaceState(null, "", location.pathname); conectar(c); } });
