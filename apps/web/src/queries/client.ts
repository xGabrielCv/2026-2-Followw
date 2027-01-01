import { createIsomorphicFn } from '@tanstack/react-start';
import createClient, { type Middleware } from 'openapi-fetch';

import type { paths } from '#/queries/schema.gen.ts';

import {
    type AuthorKind,
    keyFor,
    legacySecret,
    newKey,
    rememberKeyAt,
    usageHeader
} from '#/lib/author';
import { announceDone } from '#/lib/done-notice';
import { announceHeld } from '#/lib/held-submission';
import { flushLocalStorage, localAccount, localStorageRepository } from '#/lib/local-storage';
import { initializeLocalVault } from '#/lib/local-vault';
import { announceBlocked } from '#/lib/personal-block';
import { communityRequest } from '#/queries/community-permissions';
import { ApiError, toApiError } from '#/queries/errors.ts';

// a API fica em /api da mesma origem; no SSR o fetch exige URL absoluta, e a origem provisória é
// trocada pelo destino interno configurado (veja `ssrMiddleware`)
const baseUrl = createIsomorphicFn()
    .client(() => '/api')
    .server(() => 'http://localhost/api')();

const getSsrHeaders = createIsomorphicFn()
    .client((_pathname: string) => new Headers())
    .server(async (pathname: string) => {
        const headers = new Headers();
        try {
            const { getRequest } = await import('@tanstack/react-start/server');
            const incoming = getRequest();
            const isPublic = pathname.startsWith('/api/public/');
            const cookie = incoming.headers.get('cookie');
            if (cookie && !isPublic) headers.set('cookie', cookie);
            const forwardedProto = incoming.headers
                .get('x-forwarded-proto')
                ?.split(',')[0]
                ?.trim()
                .toLowerCase();
            if (forwardedProto === 'https' || new URL(incoming.url).protocol === 'https:') {
                headers.set('x-forwarded-proto', 'https');
            }
            // a assinatura do IP é opcional: falhar aqui não pode derrubar a sessão
            const { clientIpHeaders } = await import('#/queries/client-ip.server');
            clientIpHeaders(incoming).forEach((value, name) => headers.set(name, value));
        } catch {}
        return headers;
    });

const toSsrOrigin = createIsomorphicFn()
    .client((request: Request) => request)
    .server(async (request: Request) => {
        const { serverApiUrl } = await import('#/queries/api-origin.server');
        const { pathname, search } = new URL(request.url);
        return new Request(serverApiUrl(pathname + search), request);
    });

const forwardSsrSetCookie = createIsomorphicFn()
    .client((_cookies: string[]) => {})
    .server(async (cookies: string[]) => {
        const server = await import('@tanstack/react-start/server');
        try {
            const current = server.getResponseHeader?.('set-cookie');
            const prior = Array.isArray(current)
                ? current.map(String)
                : typeof current === 'string' && current
                  ? [current]
                  : [];
            server.setResponseHeader('set-cookie', [...new Set([...prior, ...cookies])]);
        } catch {}
    });

const ssrMiddleware: Middleware = {
    async onRequest({ request: original }) {
        const request = await toSsrOrigin(original);
        const headers = await getSsrHeaders(new URL(request.url).pathname);
        headers.forEach((value, name) => request.headers.set(name, value));
        return request;
    },
    async onResponse({ response }) {
        const cookies = response.headers.getSetCookie();
        if (cookies.length) await forwardSsrSetCookie(cookies);
    }
};

const errorHandlingMiddleware: Middleware = {
    async onResponse({ response }) {
        if (!response.ok) {
            const body = await response
                .clone()
                .json()
                .catch(() => null);
            throw toApiError(response.status, body);
        }
    }
};

export const apiClient = createClient<paths>({
    baseUrl,
    fetch: (request) => globalThis.fetch(request),
    credentials: 'include'
});

// Autoria: cada publicação leva uma chave ALEATÓRIA própria (criada aqui) e o servidor guarda só um
// verificador dela. Nada identifica o aluno ou o aparelho entre publicações, e nunca vem da matrícula.
const route = (request: Request) => {
    const path = new URL(request.url).pathname.replace(/^\/api/, '');
    return { method: request.method, parts: path.split('/').filter(Boolean) };
};

/** Que credencial este pedido usa: uma nova (criação) ou a guardada da publicação (apagar). */
function authorKey({ method, parts }: ReturnType<typeof route>): string | undefined {
    const [root, id, child, childId] = parts;
    if (root === 'lost-items') {
        if (method === 'POST') return newKey();
        if ((method === 'DELETE' || method === 'PATCH') && id) return keyFor('notice', id);
    }
    if (method === 'POST' && (root === 'tutorials' || root === 'materials') && parts.length <= 2)
        return newKey();
    // pedido de material: chave própria, só para o autor fechar o pedido
    if (root === 'materials' && child === 'requests') {
        if (method === 'POST' && childId === undefined) return newKey();
        if (method === 'DELETE' && childId) return keyFor('request', childId);
    }
    if (method === 'POST' && root === 'forum') {
        if (parts.length === 1 || (parts.length === 3 && child === 'replies')) return newKey();
    }
    if (
        (method === 'DELETE' || (method === 'PATCH' && child === 'resolved')) &&
        root === 'forum' &&
        id
    ) {
        const stored =
            child === 'replies' && childId ? keyFor('reply', childId) : keyFor('post', id);
        return stored ?? legacySecret();
    }
    if (
        (method === 'DELETE' || method === 'PATCH') &&
        root === 'materials' &&
        childId === undefined &&
        child
    )
        return keyFor('material', child) ?? legacySecret();
    return undefined;
}

const KIND_BY_ROOT: Record<string, AuthorKind | undefined> = {
    'lost-items': 'notice',
    forum: 'post',
    materials: 'material',
    tutorials: 'tutorial'
};

const pendingAuthors = new Map<string, string>();

const authorMiddleware: Middleware = {
    async onRequest({ request, id }) {
        const account = localAccount();
        // o cofre fechado não impede ler o site, só publicar
        const closed = await initializeLocalVault().then(
            () => false,
            () => true
        );
        const where = route(request);
        const key = authorKey(where);
        // a chave da publicação se perderia, e ninguém conseguiria editar nem apagar depois
        if (closed && key && where.method === 'POST')
            throw new ApiError(
                0,
                'Este navegador não conseguiu guardar a chave da publicação, e sem ela você não poderia editar nem apagar depois. Nada foi enviado.'
            );
        if (key && where.method === 'POST') pendingAuthors.set(id, account);
        if (key) request.headers.set('X-Followw-Author', key);
        // quem abriu a conversa prova isso ao responder (a chave do post nunca sai de outro jeito)
        if (where.method === 'POST' && where.parts[0] === 'forum' && where.parts[2] === 'replies') {
            const op = keyFor('post', where.parts[1]);
            if (op) request.headers.set('X-Followw-Op-Key', op);
        }
        // métricas opcionais: três chaves aleatórias de período, só no login/renovação e com consentimento
        if (
            localStorageRepository.get('analytics-consent') === true &&
            where.parts[0] === 'auth' &&
            where.parts[1] === 'sigaa'
        ) {
            request.headers.set('X-Followw-Metrics', '1');
            request.headers.set('X-Followw-Usage', usageHeader());
        }
        return request;
    },
    async onResponse({ request, response, id }) {
        const account = pendingAuthors.get(id);
        pendingAuthors.delete(id);
        if (response.status === 422)
            announceBlocked(
                route(request).parts,
                await response
                    .clone()
                    .json()
                    .catch(() => null)
            );
        const reviewTime = response.headers.get('X-Followw-Review-Time');
        if (response.ok && reviewTime) announceHeld(route(request).parts, reviewTime);
        else if (response.ok) announceDone(request.method, route(request).parts);
        const created = response.headers.get('X-Created-Id');
        const key = request.headers.get('X-Followw-Author');
        if (!response.ok || !created || !key || account === undefined) return;
        const { method, parts } = route(request);
        if (method !== 'POST') return;
        // o id novo vem do servidor; a chave só existe aqui
        const kind =
            parts[0] === 'forum' && parts[2] === 'replies'
                ? 'reply'
                : parts[0] === 'materials' && parts[2] === 'requests'
                  ? 'request'
                  : KIND_BY_ROOT[parts[0]];
        if (kind) {
            rememberKeyAt(account, kind, created, key);
            await flushLocalStorage();
        }
    },
    onError({ id }) {
        pendingAuthors.delete(id);
    }
};

apiClient.use(errorHandlingMiddleware);
apiClient.use(authorMiddleware);
apiClient.use(ssrMiddleware);
apiClient.use({
    async onRequest({ request, options, id }) {
        try {
            return await communityRequest(request, options.fetch);
        } catch (error) {
            pendingAuthors.delete(id);
            throw error;
        }
    }
});
