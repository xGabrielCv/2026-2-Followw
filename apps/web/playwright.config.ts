import { defineConfig, devices } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import { existsSync } from 'node:fs';
import { delimiter, join } from 'node:path';
import { fileURLToPath } from 'node:url';

// Windows distingue PATH/Path nos subprocessos do Node; evita perder ferramentas instaladas pelo usuário.
const runtimePath = Object.entries(process.env)
    .filter(([name]) => name.toLowerCase() === 'path')
    .map(([, value]) => value)
    .filter(Boolean)
    .join(process.platform === 'win32' ? ';' : ':');

function executable(name: string) {
    const suffix = process.platform === 'win32' ? '.exe' : '';
    const found = runtimePath
        .split(delimiter)
        .map((directory) => join(directory.replace(/^"|"$/g, ''), name + suffix))
        .find((candidate) => existsSync(candidate));
    if (!found || /["\r\n]/.test(found)) throw new Error(`Ferramenta de E2E indisponível: ${name}`);
    return `"${found}"`;
}

if (!process.env.FOLLOWW_E2E_DATABASE) process.env.FOLLOWW_E2E_OWNS_DATABASE = '1';
const database =
    (process.env.FOLLOWW_E2E_DATABASE ??= `followw_e2e_${randomUUID().replaceAll('-', '').slice(0, 12)}`);
// `webkit` usa também a tela e o toque do iPhone; o caminho só é preciso para um navegador já instalado
const engine = process.env.FOLLOWW_E2E_BROWSER;
const enginePath = process.env.FOLLOWW_E2E_BROWSER_PATH;
const root = fileURLToPath(new URL('../../', import.meta.url));

export default defineConfig({
    globalTeardown: './e2e/global-teardown.ts',
    testDir: './e2e',
    testMatch: '**/*.e2e.ts',
    fullyParallel: false,
    workers: 1,
    retries: 0,
    timeout: 90_000,
    outputDir: `${root}/.local/e2e-results`,
    reporter: [['list']],
    use: {
        ...(engine === 'webkit' && {
            ...devices['iPhone 15'],
            // o WebKit recusa print de página inteira na densidade do aparelho
            deviceScaleFactor: 1
        }),
        ...(engine === 'firefox' && { browserName: 'firefox' as const }),
        // fora do Chromium, o que passa pelo service worker foge das respostas simuladas
        ...(engine && {
            serviceWorkers: 'block' as const,
            launchOptions: enginePath ? { executablePath: enginePath } : {}
        }),
        baseURL: 'http://127.0.0.1:3011',
        trace: 'retain-on-failure',
        screenshot: 'only-on-failure'
    },
    webServer: [
        {
            command: `${executable('uv')} run --no-sync python tests/e2e_server.py`,
            cwd: fileURLToPath(new URL('../api/', import.meta.url)),
            url: 'http://127.0.0.1:8011/api/admin/api/session',
            reuseExistingServer: false,
            timeout: 60_000,
            env: {
                PATH: runtimePath,
                Path: runtimePath,
                ENVIRONMENT: 'testing',
                CLOUDBEAVER_ENABLED: process.env.FOLLOWW_E2E_CLOUDBEAVER === '1' ? 'true' : 'false',
                FOLLOWW_E2E_CLOUDBEAVER: process.env.FOLLOWW_E2E_CLOUDBEAVER ?? '0',
                FOLLOWW_E2E_DATABASE: database,
                JWT_SECRET_KEY: 'chave-sintetica-exclusiva-de-e2e-cookies',
                DATA_ENCRYPTION_KEY: 'chave-sintetica-exclusiva-de-e2e-conteudo',
                DATA_ENCRYPTION_KEY_ID: 'e2e',
                DATA_ENCRYPTION_PREVIOUS_KEYS: '{}',
                ADMIN_USERNAME: '',
                ADMIN_PASSWORD_HASH: '',
                UPSTASH_REDIS_REST_URL: '',
                UPSTASH_REDIS_REST_TOKEN: '',
                DEMO_DATA: 'false',
                RATE_LIMIT_REQUESTS: '100000',
                // Os cenários independentes usam a mesma matrícula fictícia neste servidor descartável.
                RATE_LIMIT_REGISTRATION_REQUESTS: '100',
                RATE_LIMIT_LOGIN_REQUESTS: '100',
                CORS_ORIGINS: '["http://127.0.0.1:3011","http://127.0.0.1:8011"]'
            }
        },
        {
            command:
                process.env.FOLLOWW_E2E_PRODUCTION === '1'
                    ? `${executable('bun')} e2e/production-server.ts`
                    : `${executable('bun')} run dev --host 127.0.0.1 --port 3011`,
            url: 'http://127.0.0.1:3011',
            reuseExistingServer: false,
            timeout: 60_000,
            env: {
                API_PORT: '8011',
                API_INTERNAL_URL: 'http://127.0.0.1:8011',
                PATH: runtimePath,
                Path: runtimePath
            }
        }
    ]
});
