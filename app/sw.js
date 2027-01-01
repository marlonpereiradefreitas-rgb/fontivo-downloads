// Deixa o aplicativo abrir sem internet e recebe os avisos. Nenhuma conversa é guardada aqui.
const COFRE = "fontivo-paginas";
const INICIO = self.registration.scope;
const PAGINAS = ["", "app.css", "app.js", "desenhos.js", "ligacao.js", "leitor.js", "app.webmanifest", "figtree.woff2", "icone-192.png", "emblema.png"].map((p) => new URL(p, INICIO).pathname);

self.addEventListener("install", (e) => e.waitUntil(caches.open(COFRE).then((c) => c.addAll(PAGINAS)).then(() => self.skipWaiting())));
self.addEventListener("activate", (e) => e.waitUntil(self.clients.claim()));

self.addEventListener("fetch", (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== "GET" || url.origin !== location.origin || !PAGINAS.includes(url.pathname)) return;
  e.respondWith((async () => {
    const cofre = await caches.open(COFRE);
    try {
      const nova = await fetch(e.request, { cache: "no-cache", signal: AbortSignal.timeout(6000) });
      if (nova.ok) await cofre.put(url.pathname, nova.clone());
      return nova.ok ? nova : (await cofre.match(url.pathname)) || nova;
    } catch {
      return (await cofre.match(url.pathname)) || Response.error();
    }
  })());
});

self.addEventListener("push", (e) => {
  let dados = {};
  try { dados = e.data.json(); } catch {}
  e.waitUntil(self.registration.showNotification(dados.titulo || "Um cliente precisa de você", {
    body: dados.texto || "Abra o Fontivo para ver.", icon: "icone-192.png", badge: "emblema.png", lang: "pt-BR",
    tag: dados.conversa || "fontivo", renotify: true, data: { conversa: dados.conversa || "" },
  }));
});

self.addEventListener("notificationclick", (e) => {
  e.notification.close();
  const conversa = e.notification.data?.conversa || "";
  e.waitUntil((async () => {
    // no mesmo endereço mora a página de download, que não é o aplicativo
    const abertas = (await self.clients.matchAll({ type: "window", includeUncontrolled: true })).filter((a) => a.url.startsWith(INICIO));
    if (abertas.length) {
      abertas[0].postMessage({ abrir: conversa });
      return abertas[0].focus();
    }
    return self.clients.openWindow(INICIO + (conversa ? "#/c/" + conversa : ""));
  })());
});
