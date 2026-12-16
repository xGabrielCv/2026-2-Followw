/* Service worker do monitor de vagas: só mostra o aviso e trata o toque. Não guarda nada. */
self.addEventListener('install', () => self.skipWaiting());

self.addEventListener('push', (event) => {
    let data = {};
    try {
        data = event.data.json();
    } catch {
        /* aviso sem conteúdo legível ainda precisa aparecer */
    }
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
                      { action: 'open', title: 'Ver monitor' },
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
