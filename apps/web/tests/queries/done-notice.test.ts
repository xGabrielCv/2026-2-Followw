import { afterEach, describe, expect, test } from 'bun:test';

import { type DoneNotice, doneNotice, onDone } from '#/lib/done-notice';
import { clearHeld, heldSnapshot } from '#/lib/held-submission';
import { localStorageRepository, selectLocalAccount } from '#/lib/local-storage';
import { apiClient } from '#/queries/client';

import { useDom } from '../helpers/dom';

useDom();

const ID = '11111111-1111-4111-8111-111111111111';

describe('confirmação do que foi enviado', () => {
    afterEach(() => {
        clearHeld();
        localStorageRepository.clear();
        selectLocalAccount();
    });

    test('cada envio, edição e exclusão tem a sua frase', () => {
        const said = (method: string, path: string) => doneNotice(method, path.split('/'))?.title;
        expect(said('POST', 'reviews')).toBe('Avaliação publicada');
        expect(said('PUT', `reviews/${ID}`)).toBe('Avaliação atualizada');
        expect(said('DELETE', `reviews/${ID}`)).toBe('Avaliação apagada');
        expect(said('POST', 'forum')).toBe('Publicado na Comunidade');
        expect(said('POST', `forum/${ID}/replies`)).toBe('Resposta publicada');
        expect(said('DELETE', `forum/${ID}/replies/${ID}`)).toBe('Resposta apagada');
        expect(said('DELETE', `forum/${ID}`)).toBe('Publicação apagada');
        expect(said('POST', 'materials/MAT0025')).toBe('Material publicado');
        expect(said('PATCH', `materials/MAT0025/${ID}`)).toBe('Material atualizado');
        expect(said('DELETE', `materials/MAT0025/${ID}`)).toBe('Material apagado');
        expect(said('POST', 'materials/MAT0025/requests')).toBe('Pedido publicado');
        expect(said('DELETE', `materials/MAT0025/requests/${ID}`)).toBe('Pedido retirado da lista');
        expect(said('PUT', 'groups/MAT0025/2026.2/01')).toBe('Grupos salvos');
        expect(said('POST', 'tutorials')).toBe('Guia publicado');
        expect(said('POST', 'lost-items')).toBe('Aviso publicado');
        expect(said('POST', 'lost-items/photos')).toBe('Aviso publicado');
    });

    test('leitura, entrada e o que a própria tela já confirma não avisam de novo', () => {
        const said = (method: string, path: string) => doneNotice(method, path.split('/'));
        expect(said('GET', 'reviews')).toBeUndefined();
        expect(said('POST', 'auth/sigaa')).toBeUndefined();
        expect(said('POST', 'auth/community-permits')).toBeUndefined();
        expect(said('POST', 'reports')).toBeUndefined();
        expect(said('PATCH', `forum/${ID}/resolved`)).toBeUndefined();
        expect(said('PATCH', `lost-items/${ID}`)).toBeUndefined();
        expect(said('DELETE', `lost-items/${ID}`)).toBeUndefined();
    });

    test('só confirma o que valeu: em análise, recusado ou com falha não diz que publicou', async () => {
        const said: DoneNotice[] = [];
        const stop = onDone((notice) => said.push(notice));
        const send = async (status: number, headers: Record<string, string> = {}) => {
            await apiClient
                .POST('/tutorials', {
                    body: {} as never,
                    fetch: async (request: Request) =>
                        new URL(request.url).pathname.endsWith('/auth/community-permits')
                            ? Response.json({ token: crypto.randomUUID(), expires_in: 120 })
                            : Response.json({ id: ID }, { status, headers })
                })
                .catch(() => {});
        };
        await send(202, { 'X-Followw-Review-Time': '1 dia' });
        expect(heldSnapshot()?.subject).toBe('Seu guia');
        expect(said).toEqual([]);
        await send(422);
        await send(500);
        expect(said).toEqual([]);
        await send(201);
        expect(said.map(({ title }) => title)).toEqual(['Guia publicado']);
        stop();
        await send(201);
        expect(said).toHaveLength(1);
    });
});
