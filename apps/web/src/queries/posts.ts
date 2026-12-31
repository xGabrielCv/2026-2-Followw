import { queryOptions } from '@tanstack/react-query';

import type { CalendarEntry } from '#/queries/events';
import type { components } from '#/queries/schema.gen';

import {
    type ClassroomPost,
    classroomPostsQueryOptions,
    classroomsQueryOptions
} from '#/queries/classrooms';
import { ApiError } from '#/queries/errors';

export type ClassroomNews = components['schemas']['ClassroomNews'];

const LATEST = 5;
// com que antecedência a prova e a entrega publicadas no SIGAA entram nos lembretes da Início
const EXAM_REMIND_DAYS = 7;
const TASK_REMIND_DAYS = 3;

const published = (news: ClassroomNews) =>
    news.post.published_at ?? `${news.post.published_on ?? '0000-00-00'}T00:00:00`;

/**
 * As notícias mais recentes das turmas atuais, montadas no aparelho a partir das postagens de cada
 * turma (que o carregamento em segundo plano já deixa salvas): nenhuma ida extra ao SIGAA.
 *
 * Uma turma que não responde não apaga as outras: vem a cópia salva dela, ou nada, com `partial`. Só falha
 * tudo quando nenhuma turma trouxe postagens. Cada turma já repete o próprio pedido; repetir o conjunto por
 * cima multiplicaria os pedidos ao SIGAA justamente quando ele está fora do ar.
 */
export const latestNewsQueryOptions = queryOptions({
    queryKey: ['latest-news'],
    queryFn: async ({ client, signal }) => {
        const classrooms = await client.query(classroomsQueryOptions);
        const items: ClassroomNews[] = [];
        const deadlines = new Map<string, CalendarEntry>();
        let partial = false;
        let answered = 0;
        let failure: unknown;
        // em sequência: a sessão do SIGAA do aluno atende uma turma por vez
        await classrooms.reduce<Promise<void>>(
            (previous, classroom) =>
                previous.then(async () => {
                    signal.throwIfAborted();
                    const options = classroomPostsQueryOptions(classroom.id);
                    const posts = await client.query(options).catch((error: unknown) => {
                        signal.throwIfAborted();
                        if (error instanceof ApiError && error.isUnauthorized) throw error;
                        partial = true;
                        failure ??= error;
                        return client.getQueryData<ClassroomPost[]>(options.queryKey);
                    });
                    signal.throwIfAborted();
                    if (!posts) return undefined;
                    answered += 1;
                    for (const post of posts) {
                        if (post.type === 'news') items.push({ classroom, post });
                        const assessment = post.type === 'assessment';
                        const date = assessment
                            ? post.starts_on
                            : post.type === 'material'
                              ? post.ends_on
                              : null;
                        if (!date) continue;
                        const id = `sigaa:${classroom.id}:${post.type}:${post.sigaa_id ?? post.id}`;
                        deadlines.set(id, {
                            id,
                            date,
                            classroomId: classroom.id,
                            kind: assessment ? 'prova' : 'trabalho',
                            title: post.title,
                            subject_code: classroom.subject.code,
                            time: assessment ? (post.starts_at?.slice(11, 16) ?? null) : null,
                            notes: null,
                            remind_days: assessment ? EXAM_REMIND_DAYS : TASK_REMIND_DAYS
                        });
                    }
                    return undefined;
                }),
            Promise.resolve()
        );
        if (failure && answered === 0) throw failure;
        return {
            partial,
            deadlines: [...deadlines.values()],
            items: items
                .toSorted((a, b) => published(b).localeCompare(published(a)))
                .slice(0, LATEST)
        };
    },
    staleTime: 10 * 60_000,
    retry: false
});
