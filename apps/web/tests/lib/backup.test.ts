import { afterEach, describe, expect, test } from 'bun:test';

import { setAuthorSecret } from '#/lib/author';
import { backupSummary, exportBackup, importBackup, parseBackup } from '#/lib/backup';
import { scoresStore } from '#/lib/classroom-scores';
import { marksStore } from '#/lib/lesson-marks';
import { schedulePlans } from '#/lib/planned-schedule';
import { badgeFor, badgesStore } from '#/lib/wrapped/badges';
import { entriesStore } from '#/queries/events';
import { ownReviews } from '#/queries/reviews';
import { settingsStore } from '#/queries/settings';

const REG = '251000000';

afterEach(() => {
    settingsStore(REG).clear();
    entriesStore(REG).clear();
    marksStore(REG).clear();
    badgesStore(REG).clear();
    scoresStore(REG).clear();
    schedulePlans.clear();
    ownReviews.clear();
});

describe('backup do que fica só no aparelho', () => {
    test('exportação nova não leva segredos nem campos desconhecidos das configurações', () => {
        setAuthorSecret('a'.repeat(64));
        ownReviews.set({
            p: {
                id: '00000000-0000-4000-8000-000000000001',
                token: 'segredo-de-avaliacao',
                rating: 4
            }
        });
        const settings = {
            displayName: 'Ana',
            password: 'senha-sintetica',
            token: 'token-sintetico'
        };
        settingsStore(REG).set(settings);
        const backup = exportBackup(REG);
        const text = JSON.stringify(backup);
        expect(backup.version).toBe(2);
        for (const secret of [
            'a'.repeat(64),
            'segredo-de-avaliacao',
            'senha-sintetica',
            'token-sintetico'
        ])
            expect(text).not.toContain(secret);
    });
    test('exporta e importa configurações, calendário, marcações, grades e avaliações', () => {
        settingsStore(REG).set({ displayName: 'Ana', completedSubjects: ['FGA0146'] });
        entriesStore(REG).set([
            {
                id: 'e1',
                date: '2026-11-20',
                time: '14:00',
                title: 'Prova 2',
                kind: 'prova',
                subject_code: 'FGA0030',
                notes: null,
                remind_days: 2
            }
        ]);
        marksStore(REG).set({ T1: { aula1: 'falta' } });
        const backup = exportBackup(REG, new Date('2026-11-08T12:00:00Z'));
        const text = JSON.stringify(backup);

        settingsStore(REG).clear();
        entriesStore(REG).clear();
        marksStore(REG).clear();
        const parsed = parseBackup(text);
        if (typeof parsed === 'string') throw new Error(parsed);
        importBackup(REG, parsed);

        expect(settingsStore(REG).getSnapshot().displayName).toBe('Ana');
        expect(entriesStore(REG).getSnapshot()[0]?.title).toBe('Prova 2');
        expect(marksStore(REG).getSnapshot()).toEqual({ T1: { aula1: 'falta' } });
        expect(backupSummary(parsed)[0]).toBe('1 lançamento no calendário');
    });

    test('emblemas do Wrapped vão e voltam no backup; backup antigo não os apaga', () => {
        const emblema = { ...badgeFor('foguete'), claimedAt: '2026-12-01T10:00:00.000Z' };
        badgesStore(REG).set({ 'wrapped-2026': emblema });
        const backup = exportBackup(REG);
        expect(backupSummary(backup)).toContain('1 emblema do Wrapped');

        badgesStore(REG).clear();
        const parsed = parseBackup(JSON.stringify(backup));
        if (typeof parsed === 'string') throw new Error(parsed);
        importBackup(REG, parsed);
        expect(badgesStore(REG).getSnapshot()['wrapped-2026']?.key).toBe('foguete');

        const { wrappedBadges: _removido, ...antigo } = backup;
        const antigoParsed = parseBackup(JSON.stringify(antigo));
        if (typeof antigoParsed === 'string') throw new Error(antigoParsed);
        importBackup(REG, antigoParsed);
        expect(badgesStore(REG).getSnapshot()['wrapped-2026']?.key).toBe('foguete');
        expect(parseBackup(JSON.stringify({ ...backup, wrappedBadges: { x: 1 } }))).toBe(
            'conteudo-invalido'
        );
    });

    test('recusa arquivo que não é do Followw ou foi adulterado, sem gravar nada', () => {
        const valid = exportBackup(REG);
        expect(parseBackup('não é json')).toBe('json-invalido');
        expect(parseBackup('{"app":"outro"}')).toBe('nao-e-do-followw');
        expect(parseBackup(JSON.stringify({ ...valid, version: 9 }))).toBe('versao-desconhecida');
        for (const broken of [
            { ...valid, marks: { T1: { a: 'hack' } } },
            { ...valid, settings: { displayName: 'x'.repeat(200) } },
            { ...valid, settings: { completedSubjects: ['<script>'] } },
            { ...valid, events: [{ id: 'e', title: '', date: 'ontem', kind: 'prova' }] },
            { ...valid, events: [{ id: 'e', date: '2026-11-01', kind: 'prova' }] },
            { ...valid, events: [{ id: 'e', title: 7, date: '2026-11-01', kind: 'prova' }] },
            {
                ...valid,
                events: [{ id: 'e', title: 'P1', date: '2026-11-01', kind: 'prova', notes: {} }]
            },
            { ...valid, plans: { active: 'a', plans: [] } },
            {
                ...valid,
                plans: {
                    active: 'p1',
                    plans: [
                        {
                            id: 'p1',
                            name: 'Grade',
                            items: [
                                {
                                    code: 'FGA0030',
                                    name: 'ED2',
                                    number: '01',
                                    semester: '2026.2',
                                    professors: null
                                }
                            ]
                        }
                    ]
                }
            },
            { ...valid, reviews: { x: { id: 'nao-uuid', token: 't', rating: 1 } } }
        ])
            expect(parseBackup(JSON.stringify(broken))).toBe('conteudo-invalido');
        expect(parseBackup('x'.repeat(3 * 1024 * 1024))).toBe('grande-demais');
    });

    test('importar o próprio backup não apaga o histórico importado nem a matriz escolhida', () => {
        settingsStore(REG).set({
            displayName: 'Ana',
            subjectColors: { FGA0030: 2 },
            transcriptSubjects: ['FGA0030'],
            curriculumMatrixId: 42
        });
        const saved = parseBackup(JSON.stringify(exportBackup(REG)));
        if (typeof saved === 'string') throw new Error(saved);
        // campo que o backup leva e veio vazio continua substituindo o do aparelho
        delete saved.settings.subjectColors;
        importBackup(REG, saved);
        const { displayName, subjectColors, transcriptSubjects, curriculumMatrixId } =
            settingsStore(REG).getSnapshot();
        expect({ displayName, subjectColors, transcriptSubjects, curriculumMatrixId }).toEqual({
            displayName: 'Ana',
            subjectColors: undefined,
            transcriptSubjects: ['FGA0030'],
            curriculumMatrixId: 42
        });
    });

    test('importação preserva foto e bio locais e grava grades na matrícula informada', () => {
        const valid = exportBackup(REG);
        valid.settings = { displayName: 'Novo Nome', completedSubjects: ['FGA0030'] };
        valid.plans = {
            active: 'plano-importado',
            plans: [{ id: 'plano-importado', name: 'Importado', items: [] }]
        };
        settingsStore(REG).set({
            displayName: 'Antigo',
            profile: { bio: 'Bio local', photo: 'data:image/webp;base64,AAA' }
        });

        importBackup(REG, valid);

        expect(settingsStore(REG).getSnapshot()).toMatchObject({
            displayName: 'Novo Nome',
            completedSubjects: ['FGA0030'],
            profile: { bio: 'Bio local', photo: 'data:image/webp;base64,AAA' }
        });
        expect(schedulePlans.atAccount(REG).getSnapshot().active).toBe('plano-importado');
        expect(schedulePlans.getSnapshot().active).not.toBe('plano-importado');
    });

    test('leva as notas por turma, e um backup antigo não apaga as que já existem', () => {
        const scores = { T1: [{ id: 'a', name: 'P1', weight: 2, score: 7.5 }] };
        scoresStore(REG).set(scores);
        const text = JSON.stringify(exportBackup(REG));
        scoresStore(REG).clear();
        const parsed = parseBackup(text);
        if (typeof parsed === 'string') throw new Error(parsed);
        expect(backupSummary(parsed)).toContain('1 turma com notas');
        importBackup(REG, parsed);
        expect(scoresStore(REG).getSnapshot()).toEqual(scores);

        const { scores: _scores, ...old } = parsed;
        importBackup(REG, old);
        expect(scoresStore(REG).getSnapshot()).toEqual(scores);
        expect(parseBackup(JSON.stringify({ ...parsed, scores: { T1: [{ score: 99 }] } }))).toBe(
            'conteudo-invalido'
        );
    });
});
