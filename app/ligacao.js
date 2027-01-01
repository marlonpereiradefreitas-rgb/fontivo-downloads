// Conversa cifrada com o computador. O celular guarda a própria chave de um jeito que nem esta página consegue ler de volta.
const texto = new TextEncoder(), leitura = new TextDecoder();
const cripto = crypto.subtle;

export const b64 = (dados) => {
  let s = "";
  for (const b of new Uint8Array(dados)) s += String.fromCharCode(b);
  return btoa(s).replaceAll("+", "-").replaceAll("/", "_").replaceAll("=", "");
};
export const bytes = (t) => Uint8Array.from(atob(t.replaceAll("-", "+").replaceAll("_", "/")), (c) => c.charCodeAt(0));

export class Falha extends Error {
  constructor(mensagem, codigo) { super(mensagem); this.codigo = codigo; }
}
/** O aplicativo vem do site do Fontivo ou da própria ponte. No site, o código diz qual é a ponte da empresa. */
const NA_PONTE = location.hostname.startsWith("fontivo-celular.") || location.hostname === "127.0.0.1";
const enderecoDaPonte = (empresa) => `https://fontivo-celular.${empresa}.workers.dev`;

/** Aceita o código digitado, colado ou o endereço inteiro do QR code. Devolve null quando não é um código do Fontivo. */
export function lerCodigo(escrito) {
  const t = escrito.trim(), final = t.match(/(?:^|[/=\s])((?:[a-z2-9][\s-]*){24})$/i);
  if (!final) return null;
  const empresa = (t.match(/^(?:.*ligar=)?([a-z0-9][a-z0-9-]{0,62})\s*\//i) || t.match(/^https:\/\/fontivo-celular\.([a-z0-9-]{1,63})\.workers\.dev\//i))?.[1].toLowerCase() || "";
  return { empresa, codigo: final[1].toUpperCase().replace(/[^A-Z0-9]/g, "") };
}

const MOTIVOS = {
  computador_desligado: "O Fontivo do computador está desligado ou sem internet.",
  demorou: "O computador demorou para responder. Veja se a ação foi feita antes de repetir.",
  ocupado: "O computador está ocupado. Tente de novo em instantes.",
};

function banco(modo, acao) {
  return new Promise((certo, errado) => {
    const pedido = indexedDB.open("fontivo", 1);
    pedido.onupgradeneeded = () => pedido.result.createObjectStore("aparelho");
    pedido.onerror = () => errado(pedido.error);
    pedido.onsuccess = () => {
      const t = pedido.result.transaction("aparelho", modo), r = acao(t.objectStore("aparelho"));
      t.oncomplete = () => { pedido.result.close(); certo(r?.result); };
      t.onerror = t.onabort = () => errado(t.error);
    };
  });
}
export const guardado = () => banco("readonly", (a) => a.get("chave"));
export const esquecer = () => banco("readwrite", (a) => a.delete("chave"));

async function derivar(codigo, info, bits) {
  const base = await cripto.importKey("raw", texto.encode(codigo), "HKDF", false, ["deriveBits"]);
  return cripto.deriveBits({ name: "HKDF", hash: "SHA-256", salt: texto.encode("fontivo-celular"), info: texto.encode(info) }, base, bits);
}
const chave = (dados) => cripto.importKey("raw", dados, "AES-GCM", false, ["encrypt", "decrypt"]);

function numero() {
  const n = Math.max(Date.now() * 1000, Number(localStorage.getItem("ordem") || 0) + 1);
  localStorage.setItem("ordem", n);
  return n;
}

async function enviar(ponte, corpo, prazo) {
  let r;
  try {
    r = await fetch(ponte + "/pedido", { method: "POST", body: corpo, credentials: "omit", signal: AbortSignal.timeout(prazo) });
  } catch (e) {
    throw new Falha(e.name === "TimeoutError" ? MOTIVOS.demorou : navigator.onLine === false ? "Sem internet no celular." : "Não foi possível alcançar o Fontivo. Confira a internet do celular e tente de novo.", e.name === "TimeoutError" ? "demorou" : "sem_internet");
  }
  const volta = await r.json().catch(() => ({}));
  if (r.ok) return volta;
  const motivo = r.status === 401 ? "desconhecido" : volta.erro || "ponte";
  throw new Falha(MOTIVOS[motivo] || (motivo === "desconhecido" ? "Este celular não está mais ligado ao Fontivo." : "Não foi possível falar com o computador."), motivo);
}

async function trocar(aparelho, acao, dados, repetir) {
  const ponte = aparelho.ponte || location.origin;
  const n = numero(), lado = (nome) => texto.encode(`${nome}|${aparelho.id}|${n}`), nonce = crypto.getRandomValues(new Uint8Array(12));
  const lacrado = new Uint8Array(await cripto.encrypt({ name: "AES-GCM", iv: nonce, additionalData: lado("pedido") }, aparelho.chave, texto.encode(JSON.stringify({ ...dados, acao }))));
  const tudo = new Uint8Array(12 + lacrado.length);
  tudo.set(nonce);
  tudo.set(lacrado, 12);
  const corpo = JSON.stringify({ id: aparelho.id, n, d: b64(tudo) });
  let volta;
  try {
    volta = await enviar(ponte, corpo, 100000);
  } catch (e) {
    if (!repetir || e.codigo !== "sem_internet") throw e;
    await new Promise((r) => setTimeout(r, 1200));
    volta = await enviar(ponte, corpo, 100000);        // o mesmo pacote: o computador não faz a ação duas vezes
  }
  let resposta;
  try {
    const d = bytes(volta.d);
    resposta = JSON.parse(leitura.decode(await cripto.decrypt({ name: "AES-GCM", iv: d.slice(0, 12), additionalData: lado("resposta") }, aparelho.chave, d.slice(12))));
  } catch {
    throw new Falha("A resposta não veio do seu computador e foi recusada.", "lacre");
  }
  if (resposta.erro) throw new Falha(resposta.erro, resposta.codigo);
  return resposta.ok;
}

let aparelho = null, vez = Promise.resolve();
export async function abrir() {
  aparelho = (await guardado()) || null;
  return Boolean(aparelho);
}
export function desligar() { aparelho = null; return esquecer(); }

/** Ações que mudam algo saem uma por vez, na ordem em que foram tocadas. */
export function pedir(acao, dados = {}, muda = false) {
  if (!aparelho) return Promise.reject(new Falha("Este celular não está ligado.", "desconhecido"));
  if (!muda) return trocar(aparelho, acao, dados, true);
  const atual = vez.then(() => trocar(aparelho, acao, dados, true));
  vez = atual.catch(() => {});
  return atual;
}

export async function entrar(codigo, dados) {
  const lido = lerCodigo(codigo);
  if (!lido) throw new Falha("Este código está incompleto. Copie inteiro, como aparece no computador.", "codigo");
  if (!lido.empresa && !NA_PONTE) throw new Falha("Falta a primeira parte do código, antes da barra. Se ela não aparece no computador, atualize o Fontivo de lá.", "codigo");
  const limpo = lido.codigo, ponte = lido.empresa ? enderecoDaPonte(lido.empresa) : location.origin;
  const id = [...new Uint8Array(await derivar(limpo, "id", 128))].map((b) => b.toString(16).padStart(2, "0")).join("");
  let recebido;
  try {
    recebido = await trocar({ id, ponte, chave: await chave(await derivar(limpo, "chave", 256)) }, "entrar", dados, false);
  } catch (e) {
    throw e.codigo === "desconhecido" ? new Falha("Este código não vale mais. Gere outro no computador.", "codigo")
      : e.codigo === "sem_internet" && navigator.onLine !== false ? new Falha("Não encontrei o Fontivo da sua empresa. Confira o começo do código, antes da barra. Se o acesso foi ligado agora, espere alguns minutos.", "ponte") : e;
  }
  aparelho = { id: recebido.id, ponte, chave: await chave(bytes(recebido.chave)) };
  await banco("readwrite", (a) => a.put(aparelho, "chave"));
}
