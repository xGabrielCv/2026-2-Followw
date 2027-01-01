import { describe, expect, test } from 'bun:test';

import { getCurrentSemester } from '#/calendar';
import { validateFlowSearch } from '#/lib/curriculum/navigation';
import { curriculumQueryOptions } from '#/queries/curriculum';
import { Route } from '#/routes/_app/cursos.$id';
import { Route as StatisticsRoute } from '#/routes/_app/cursos.$id_.estatisticas';

import { callRoute, fakeQueryClient, runLoader, useBrowserEnvironment } from '../helpers/route';

useBrowserEnvironment();

describe('rota de curso (/cursos/$id)', () => {
    test('valida a busca aceitando só a matéria selecionada', () => {
        const { validate } = validateFlowSearch['~standard'];
        expect(
            validate({
                subject: 'FGA0146',
                q: 'dados',
                curso: 99,
                returnTo: 'https://externo.test'
            })
        ).toEqual({ value: { subject: 'FGA0146' } });
        expect(validate({})).toEqual({ value: {} });
        expect(validate({ subject: '../login' })).toHaveProperty('issues');
    });
    test('converte o ID do caminho para número e o serializa para navegação', () => {
        expect(callRoute(Route.options.params?.parse, { id: '152' })).toEqual({ id: 152 });
        expect(callRoute(Route.options.params?.stringify, { id: 152 })).toEqual({ id: '152' });
    });
    test.each(['-1', '0', '1.5', 'abc', '9007199254740992'])(
        'ID inválido no caminho (%s) retorna página não encontrada',
        (id) => {
            let error: unknown;
            try {
                callRoute(Route.options.params?.parse, { id });
            } catch (caught) {
                error = caught;
            }
            expect(error).toMatchObject({ isNotFound: true, routeId: '__root__' });
        }
    );
    test('loader usa o curso do caminho e o histórico do aluno', async () => {
        const keys: unknown[] = [];
        await runLoader(Route, {
            params: { id: 99 },
            context: {
                queryClient: fakeQueryClient((key) => {
                    keys.push(key);
                    return key[1] === '/me' ? { course: { id: 42 }, entry_semester: '2024.2' } : [];
                })
            }
        });
        expect(keys).toContainEqual([
            'get',
            '/public/courses/{course_id}',
            { params: { path: { course_id: 99 } } }
        ]);
        expect(keys.some((key) => Array.isArray(key) && key[1] === '/classrooms')).toBe(true);
        expect(keys).toContainEqual([
            'get',
            '/public/courses/{course_id}/curriculum',
            {
                params: {
                    path: { course_id: 99 },
                    query: {
                        entry_semester: getCurrentSemester()?.semester,
                        latest_active: true
                    }
                }
            }
        ]);
    });
    test('curso do aluno usa seu ingresso e pré-carrega o histórico', async () => {
        const keys: unknown[] = [];
        await runLoader(Route, {
            params: { id: 42 },
            context: {
                queryClient: fakeQueryClient((key) => {
                    keys.push(key);
                    return key[1] === '/me' ? { course: { id: 42 }, entry_semester: '2024.2' } : [];
                })
            }
        });
        expect(keys).toContainEqual([
            'get',
            '/public/courses/{course_id}/curriculum',
            { params: { path: { course_id: 42 }, query: { entry_semester: '2024.2' } } }
        ]);
        expect(keys).toContainEqual([
            'get',
            '/classrooms',
            { params: { query: { semester: 'all' } } }
        ]);
    });
    test('a matriz pré-carregada é a mesma que a página pede, sem baixar duas vezes', async () => {
        const user = {
            course: { id: 42 },
            entry_semester: '2024.2',
            workload: { total: 3480 }
        };
        for (const route of [Route, StatisticsRoute]) {
            const keys: unknown[] = [];
            // oxlint-disable-next-line eslint/no-await-in-loop -- uma página por vez
            await runLoader(route, {
                params: { id: 42 },
                context: {
                    queryClient: fakeQueryClient((key) => {
                        keys.push(key);
                        return key[1] === '/me' ? user : [];
                    })
                }
            });
            expect(keys).toContainEqual(
                curriculumQueryOptions(42, '2024.2', undefined, 3480).queryKey
            );
        }
    });
    test.each([null, { course: null, entry_semester: '2024.2' }])(
        'consulta o curso público do caminho sem exigir matrícula em um curso (%p)',
        async (user) => {
            const keys: unknown[] = [];
            await runLoader(Route, {
                params: { id: 99 },
                context: {
                    queryClient: fakeQueryClient((key) => {
                        keys.push(key);
                        return key[1] === '/me' ? user : [];
                    })
                }
            });
            expect(keys).toContainEqual([
                'get',
                '/public/courses/{course_id}',
                { params: { path: { course_id: 99 } } }
            ]);
            expect(keys).toContainEqual([
                'get',
                '/public/courses/{course_id}/curriculum',
                {
                    params: {
                        path: { course_id: 99 },
                        query: {
                            entry_semester: getCurrentSemester()?.semester,
                            latest_active: true
                        }
                    }
                }
            ]);
        }
    );
    test('sem ingresso do aluno não solicita sua matriz', async () => {
        const keys: unknown[] = [];
        await runLoader(Route, {
            params: { id: 42 },
            context: {
                queryClient: fakeQueryClient((key) => {
                    keys.push(key);
                    return { course: { id: 42 }, entry_semester: null };
                })
            }
        });
        expect(keys).toEqual([['get', '/me']]);
    });
    test('falha do histórico não bloqueia o carregamento da matriz', async () => {
        const keys: unknown[] = [];
        await runLoader(Route, {
            params: { id: 42 },
            context: {
                queryClient: fakeQueryClient((key) => {
                    keys.push(key);
                    if (key[1] === '/classrooms') throw new Error('Sem conexão');
                    return key[1] === '/me' ? { course: { id: 42 }, entry_semester: '2024.2' } : [];
                })
            }
        });
        expect(keys).toHaveLength(3);
    });
});
