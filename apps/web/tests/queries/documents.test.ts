import type { Middleware } from 'openapi-fetch';

import { afterEach, beforeEach, describe, expect, test } from 'bun:test';

import { apiClient } from '#/queries/client';
import { documentRefusal, getDocumentDownload } from '#/queries/documents';
import { ApiError } from '#/queries/errors';

import { sealFor } from './sealed-server';

describe('download de documentos', () => {
    let middleware: Middleware;
    let requests: Request[];
    let content: string;

    beforeEach(() => {
        requests = [];
        content = '%PDF-1.7\nDocumento de teste';
        middleware = {
            onRequest: async ({ request }) => {
                requests.push(request);
                const kind = new URL(request.url).pathname.split('/').pop()!;
                const sealed = await sealFor(request.headers.get('X-Document-Key')!, kind, content);
                return new Response(sealed, {
                    headers: { 'content-type': 'application/octet-stream' }
                });
            }
        };
        apiClient.use(middleware);
    });

    afterEach(() => apiClient.eject(middleware));

    test.each([
        ['student-card', 'carteirinha.pdf', 'application/pdf'],
        ['transcript', 'historico.pdf', 'application/pdf'],
        ['enrollment-certificate', undefined, 'text/html'],
        ['grades', undefined, 'text/html']
    ] as const)('abre %s por POST com sessão e chave nova', async (document, filename, type) => {
        const file = await getDocumentDownload(document);
        expect(file.filename).toBe(filename);
        expect(file.blob.type.startsWith(type)).toBe(true);
        expect(await file.blob.text()).toBe(content);
        expect(requests).toHaveLength(1);
        expect(requests[0].method).toBe('POST');
        expect(requests[0].credentials).toBe('include');
        expect(new URL(requests[0].url).pathname).toBe(`/api/me/${document}`);
        expect(await requests[0].text()).toBe('');
    });

    test('não aceita um documento vazio', async () => {
        content = '';
        const error = await getDocumentDownload('student-card').catch((cause: unknown) => cause);
        expect(error).toBeInstanceOf(Error);
    });

    test('cada download busca o documento de novo, com outra chave', async () => {
        await getDocumentDownload('student-card');
        await getDocumentDownload('student-card');
        expect(requests).toHaveLength(2);
        expect(requests[0].headers.get('X-Document-Key')).not.toBe(
            requests[1].headers.get('X-Document-Key')
        );
    });

    test('repassa a mensagem da API quando o SIGAA recusa emitir a carteirinha', () => {
        const detail = 'Não foi possível emitir a carteirinha pois você não possui foto de perfil.';
        expect(documentRefusal(new ApiError(422, detail))).toBe(detail);
    });

    test.each([
        new ApiError(502, 'SIGAA is unavailable'),
        new ApiError(422, [{ msg: 'campo inválido' }]),
        new Error('falha de rede')
    ])('não trata outras falhas como recusa do SIGAA: %p', (error) => {
        expect(documentRefusal(error)).toBeNull();
    });
});
