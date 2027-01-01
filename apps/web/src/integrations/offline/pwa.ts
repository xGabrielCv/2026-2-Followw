import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { type Plugin } from 'vite';
import { VitePWA } from 'vite-plugin-pwa';

import { pagesCacheName } from '#/integrations/offline/pages-cache.ts';

// o vite-plugin-pwa não conhece environments: sem isso também roda no build do SSR
const clientOnly = (plugins: Plugin[]): Plugin[] =>
    plugins.map((plugin) => ({
        ...plugin,
        applyToEnvironment: (env: { name: string }) => env.name === 'client'
    }));

// O workbox serializa esta função dentro do sw.js: não pode referenciar nada de fora dela.
// Sem rede, a própria página se estiver guardada; senão a página pai (/turmas/x → /turmas) ou a Início.
export const savedPage = async ({ request }: { request: Request }) => {
    const path = new URL(request.url).pathname;
    const parent = path.replace(/\/[^/]+\/?$/, '') || '/';
    const options = { ignoreSearch: true };
    return (
        (await caches.match(path, options)) ??
        (await caches.match(parent, options)) ??
        (await caches.match('/', options))
    );
};

// Só shells obtidos sem cookies pelo warmPages ficam no Cache Storage.
export const pwaPlugins = (buildId: string) =>
    clientOnly(
        VitePWA({
            // o SW vai para a pasta pública do preset do nitro (.output/public, .vercel/output/static...)
            integration: {
                configureOptions: (viteConfig, options) => {
                    options.outDir = viteConfig.environments.client.build.outDir;
                }
            },
            injectRegister: null,
            registerType: 'autoUpdate',
            manifest: false,
            workbox: {
                globPatterns: ['assets/**/*.{js,css,woff2}'],
                // dependências opcionais do jsPDF que o app não chama, e a prévia de PDF, que sem
                // rede não tem o que abrir: continuam sob demanda, sem pesar na primeira visita
                globIgnores: ['html2canvas', 'index.es', 'purify.es', 'pdf', 'PdfPreview'].map(
                    (name) => `**/${name}-*.js`
                ),
                // public/ só é copiado pelo nitro depois do build do client
                additionalManifestEntries: ['/favicon.svg', '/manifest.json'].map((url) => ({
                    url,
                    revision: createHash('sha256')
                        .update(readFileSync(new URL(`../../../public${url}`, import.meta.url)))
                        .digest('hex')
                })),
                navigateFallback: null,
                cleanupOutdatedCaches: true,
                runtimeCaching: [
                    {
                        urlPattern: ({ request }) => request.mode === 'navigate',
                        handler: 'NetworkOnly',
                        options: {
                            cacheName: pagesCacheName(buildId),
                            matchOptions: { ignoreSearch: true },
                            plugins: [{ handlerDidError: savedPage }]
                        }
                    }
                ]
            }
        })
    );
