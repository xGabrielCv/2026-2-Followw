import tailwindcss from '@tailwindcss/vite';
import { tanstackStart } from '@tanstack/react-start/plugin/vite';
import viteReact from '@vitejs/plugin-react';
import { nitro } from 'nitro/vite';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { defineConfig } from 'vite';

import { pwaPlugins } from '#/integrations/offline/pwa';
import { publicRouteRules } from '#/lib/http-policy';

const BUILD_ID = Date.now().toString(36);
// o cache persistido do TanStack Query só é descartado quando o contrato da API muda
const QUERY_CACHE_BUSTER = createHash('sha256')
    .update(readFileSync('src/queries/schema.gen.ts'))
    .digest('hex')
    .slice(0, 12);

const config = defineConfig({
    server: {
        // acesso pelos próprios aparelhos via `tailscale serve` (scripts/conexao-celular.ps1)
        allowedHosts: ['.ts.net'],
        // nem pela rede própria saem segredos, banco local ou documentos internos
        fs: {
            deny: [
                '.env',
                '.env.*',
                '*.{crt,pem}',
                '**/.git/**',
                '**/.local/**',
                '**/docs-interno/**'
            ]
        },
        proxy: {
            '/api/admin/database/api/ws': {
                target: `http://127.0.0.1:${process.env.API_PORT ?? 8000}`,
                ws: true
            }
        }
    },
    resolve: { tsconfigPaths: true },
    optimizeDeps: { exclude: ['@resvg/resvg-js'] },
    ssr: { external: ['@resvg/resvg-js'] },
    define: {
        'import.meta.env.VITE_BUILD_ID': JSON.stringify(BUILD_ID),
        'import.meta.env.VITE_QUERY_CACHE_BUSTER': JSON.stringify(QUERY_CACHE_BUSTER)
    },
    plugins: [
        nitro({
            rollupConfig: { external: [/^@sentry\//] },
            // o satori (imagem do cardápio) abre este .wasm pela pasta do módulo, que some no pacote único
            traceDeps: ['harfbuzzjs*'],
            // fora da Vercel (ex.: numa VPS), o próprio servidor manda os cabeçalhos de segurança
            routeRules: publicRouteRules,
            // só no dev; na Vercel, o vercel.json faz o mesmo. API_PORT vem do run.ps1 (-ApiPort)
            devProxy: { '/api/**': `http://127.0.0.1:${process.env.API_PORT ?? 8000}` }
        }),
        tailwindcss(),
        tanstackStart(),
        viteReact(),
        pwaPlugins(BUILD_ID)
    ]
});

export default config;
