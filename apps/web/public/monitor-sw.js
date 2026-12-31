/* Service worker do monitor de vagas: mostra o aviso, trata o toque e anota o histórico só neste
   aparelho (sai com "Apagar meus dados" e no fim da extraordinária). */
const HISTORY = 'followw-monitor-avisos';
const HISTORY_URL = '/monitor-de-vagas/historico';

async function remember(entry) {
    const cache = await caches.open(HISTORY);
    const saved = await cache.match(HISTORY_URL);
    const list = saved ? await saved.json() : [];
    await cache.put(HISTORY_URL, Response.json([entry, ...list].slice(0, 30)));
}
// cada turma tem o seu service worker: a trava é o que impede dois avisos juntos de se sobrescreverem
const serialized = (task) =>
    self.navigator.locks ? self.navigator.locks.request('followw-monitor-avisos', task) : task();
self.addEventListener('install', () => self.skipWaiting());

self.addEventListener('push', (event) => {
    let data = {};
    try {
        data = event.data.json();
    } catch {
        /* aviso sem conteúdo legível ainda precisa aparecer */
    }
    // só vagas de verdade entram no histórico; testes, não
    const log =
        data.tag && data.tag.startsWith('vaga-')
            ? serialized(() =>
                  remember({ title: data.title, body: data.body, at: Date.now() })
              ).catch(() => {})
            : Promise.resolve();
    event.waitUntil(log);
    event.waitUntil(
        self.registration.showNotification(data.title || 'Followw: monitor de vagas', {
            body: data.body || 'Abra o monitor para ver.',
            tag: data.tag,
            renotify: Boolean(data.tag),
            // vaga fica na tela até a pessoa ver
            requireInteraction: Boolean(data.tag && data.tag.startsWith('vaga-')),
            icon: '/app-icon-192.png',
            badge: '/app-icon-192.png',
            lang: 'pt-BR',
            vibrate: [300, 100, 300, 100, 300],
            data: { url: data.url || '/monitor-de-vagas', stop: data.stop },
            actions: data.stop
                ? [
                      // o Android mostra só duas ações; tocar no aviso já abre o monitor
                      { action: 'sigaa', title: 'Abrir SIGAA' },
                      { action: 'stop', title: 'Parar esta turma' }
                  ]
                : []
        })
    );
});

self.addEventListener('notificationclick', (event) => {
    event.notification.close();
    const { url, stop } = event.notification.data || {};
    if (event.action === 'stop') {
        // Primeiro sai a inscrição: é o sinal para a tela não recadastrar esta turma.
        event.waitUntil(
            self.registration.pushManager
                .getSubscription()
                .then((subscription) => subscription?.unsubscribe())
                .then(() => self.registration.unregister())
                .then(() =>
                    // oxlint-disable-next-line no-restricted-globals -- service worker não usa o cliente do app
                    fetch('/api/seat-monitor/stop', {
                        method: 'POST',
                        credentials: 'omit',
                        headers: { 'Content-Type': 'application/json' },
                        body: JSON.stringify({ token: stop })
                    })
                )
        );
        return;
    }
    if (event.action === 'sigaa') {
        // endereço fixo, nunca vindo do conteúdo do aviso
        event.waitUntil(self.clients.openWindow('https://sigaa.unb.br/sigaa/'));
        return;
    }
    // Sempre um endereço do próprio app.
    const target = new URL(url || '/monitor-de-vagas', self.location.origin);
    if (target.origin !== self.location.origin) return;
    event.waitUntil(
        self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((windows) => {
            const open = windows.find((client) => new URL(client.url).pathname === target.pathname);
            return open ? open.focus() : self.clients.openWindow(target.href);
        })
    );
});
