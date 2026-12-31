import { describe, expect, test } from 'bun:test';

import {
    type ScoreItem,
    formatScore,
    mentionFor,
    plannedAssessments,
    scoreSummary,
    setScores,
    validScores
} from '#/lib/classroom-scores';

const item = (weight: number, score: number | null, name = 'Prova'): ScoreItem => ({
    id: crypto.randomUUID(),
    name,
    weight,
    score
});

describe('menção pela média (Regimento Geral da UnB, art. 122)', () => {
    test.each([
        [10, 'SS'],
        [9, 'SS'],
        [8.99, 'MS'],
        [7, 'MS'],
        [6.99, 'MM'],
        [5, 'MM'],
        // sem arredondar para cima: quem arredonda é o professor
        [4.96, 'MI'],
        [3, 'MI'],
        [2.9, 'II'],
        [0.1, 'II'],
        [0, 'SR']
    ])('%p -> %s', (average, mention) => {
        expect(mentionFor(average)).toBe(mention);
    });
});

describe('quanto falta', () => {
    test('com duas de três provas, diz a nota necessária para cada menção', () => {
        const summary = scoreSummary([item(3, 4.5), item(3, 6), item(4, null)]);
        expect(summary.average).toBeCloseTo(5.25);
        expect(summary.complete).toBe(false);
        expect(summary.needs).toEqual([
            { mention: 'SS', status: 'impossivel' },
            { mention: 'MS', status: 'precisa', score: 9.63 },
            // 4,625 vira 4,63: com 4,62 não chegaria a 5
            { mention: 'MM', status: 'precisa', score: 4.63 }
        ]);
        const closing = scoreSummary([item(3, 4.5), item(3, 6), item(4, 4.63)]);
        expect(mentionFor(closing.average ?? 0)).toBe('MM');
    });

    test('menção já garantida mesmo zerando o resto', () => {
        const { needs } = scoreSummary([item(6, 9), item(4, null)]);
        expect(needs.at(-1)).toEqual({ mention: 'MM', status: 'garantida' });
        expect(needs[0]).toEqual({ mention: 'SS', status: 'precisa', score: 9 });
    });

    test('com todas as notas, a média é a final e nada falta', () => {
        const summary = scoreSummary([item(1, 7), item(1, 8)]);
        expect(summary).toEqual({ average: 7.5, complete: true, needs: [] });
    });

    test('nota zero conta como nota, e lista vazia não inventa resultado', () => {
        expect(scoreSummary([item(1, 0), item(1, null)]).average).toBe(0);
        expect(scoreSummary([])).toEqual({ average: null, complete: false, needs: [] });
    });

    test('pesos quebrados fecham sem erro de ponto flutuante', () => {
        const summary = scoreSummary([item(0.1, 5), item(0.2, 5), item(0.7, 5)]);
        expect(mentionFor(summary.average ?? 0)).toBe('MM');
        expect(formatScore(summary.average ?? 0)).toBe('5,00');
    });
});

test('a média mostrada não arredonda para a menção de cima', () => {
    expect(formatScore(4.996)).toBe('4,99');
    expect(formatScore(7)).toBe('7,00');
});

test('guarda por turma e tira a turma que ficou sem avaliações', () => {
    const first = setScores({}, 'A', [item(1, 8)]);
    const both = setScores(first, 'B', [item(1, null)]);
    expect(Object.keys(both)).toEqual(['A', 'B']);
    expect(Object.keys(setScores(both, 'A', []))).toEqual(['B']);
});

test('recusa conteúdo fora do formato, como o de um backup editado à mão', () => {
    expect(validScores({ A: [item(1, 8)] })).toBe(true);
    for (const broken of [
        [],
        { A: 'x' },
        { A: [item(0, 8)] },
        { A: [item(1, 11)] },
        { A: [item(1, -1)] },
        { A: [{ ...item(1, 8), name: 'x'.repeat(61) }] },
        { A: Array.from({ length: 21 }, () => item(1, 8)) }
    ])
        expect(validScores(broken)).toBe(false);
});

test('aproveita os nomes do plano de ensino, sem repetir nem trazer vazio', () => {
    expect(
        plannedAssessments([
            { description: ' Prova 1 ' },
            { description: 'Prova 1' },
            { description: null },
            { description: 'Prova 2' }
        ])
    ).toEqual(['Prova 1', 'Prova 2']);
    expect(plannedAssessments(undefined)).toEqual([]);
});
