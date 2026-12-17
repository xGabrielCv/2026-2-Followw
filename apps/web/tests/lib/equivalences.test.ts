import { expect, test } from 'bun:test';

import { buildCredits, courseCredit, matchCourses, type EquivalenceMap } from '#/lib/equivalences';

const subject = (code: string, equivalences: string[][], courses: number[], hours = 60) => ({
    code,
    name: code,
    hours,
    equivalences,
    courses,
    required_in: courses
});

const graph: EquivalenceMap = {
    courses: [
        { id: 1, name: 'Engenharia', shift: 'DIURNO', unit: 'FCTE' },
        { id: 2, name: 'Computação', shift: 'DIURNO', unit: 'CIC' }
    ],
    subjects: [
        subject('CALC1', [], [1, 2], 90),
        subject('FGA1', [['CALC1']], [1], 90),
        subject('CIC1', [['FGA1']], [2]),
        subject('PAR', [['A', 'B']], [2]),
        subject('A', [], [1]),
        subject('B', [], [1]),
        subject('OLD', [], [1]),
        subject('NEW', [['OLD']], [2])
    ]
};

test('a própria matéria, a equivalente direta e a de equivalência em cadeia', () => {
    const credits = buildCredits(graph.subjects, ['CALC1']);
    expect(credits.get('CALC1')?.kind).toBe('igual');
    expect(credits.get('FGA1')).toMatchObject({ kind: 'direta', depth: 1, from: ['CALC1'] });
    // CIC1 cita FGA1, que vale por causa de CALC1
    expect(credits.get('CIC1')).toMatchObject({ kind: 'direta', depth: 2, from: ['CALC1'] });
    expect(buildCredits(graph.subjects, ['CALC1'], 1).has('CIC1')).toBe(false);
});

test('equivalência com E exige todas as matérias do grupo', () => {
    expect(buildCredits(graph.subjects, ['A']).has('PAR')).toBe(false);
    expect(
        buildCredits(graph.subjects, ['A', 'B'])
            .get('PAR')
            ?.from.toSorted((a, b) => a.localeCompare(b))
    ).toEqual(['A', 'B']);
});

test('cadastro só de ida também aparece, marcado como inversa', () => {
    // FGA1 cita CALC1, mas CALC1 não cita FGA1: quem fez FGA1 ganha CALC1 como inversa
    const credits = buildCredits(graph.subjects, ['FGA1']);
    expect(credits.get('CALC1')).toMatchObject({ kind: 'inversa', depth: 1, from: ['FGA1'] });
    expect(buildCredits(graph.subjects, ['OLD']).get('NEW')?.kind).toBe('direta');
});

test('cursos ordenados pelas horas que o histórico cobre', () => {
    const matches = matchCourses(graph, buildCredits(graph.subjects, ['CALC1']));
    expect(matches.map((match) => match.course.id)).toEqual([1, 2]);
    expect(matches[0]?.hours).toBe(180); // CALC1 (90) + FGA1 (90)
    // o aproveitamento nunca passa de 100% e usa as horas da matriz inteira do curso
    for (const match of matches) {
        expect(match.share).toBeGreaterThan(0);
        expect(match.share).toBeLessThanOrEqual(1);
        expect(match.total.hours).toBeGreaterThanOrEqual(match.hours);
    }
    expect(
        matches[1]?.credits.map((item) => item.subject.code).toSorted((a, b) => a.localeCompare(b))
    ).toEqual(['CALC1', 'CIC1']);
});

test('optativas não entram no total nem no percentual do curso', () => {
    const optional: EquivalenceMap = {
        courses: graph.courses,
        subjects: [
            subject('OBR', [], [1], 60),
            subject('OBR2', [], [1], 60),
            { ...subject('OPT', [], [1], 600), required_in: [] }
        ]
    };
    const [match] = matchCourses(optional, buildCredits(optional.subjects, ['OBR', 'OPT']));
    expect(match?.total.hours).toBe(120);
    expect(match?.share).toBe(0.5);
    expect(match?.hours).toBe(660);
});

test('equivalência específica vale só no curso dono da matriz', () => {
    const special: EquivalenceMap = {
        courses: graph.courses,
        subjects: [
            subject('MD2', [], [1], 60),
            { ...subject('DISC', [], [1, 2], 60), only_in: { '2': [['MD2']] } }
        ]
    };
    const matches = matchCourses(special, buildCredits(special.subjects, ['MD2']));
    const only = (id: number) =>
        matches.find((match) => match.course.id === id)?.credits.map((item) => item.subject.code);
    expect(only(1)).toEqual(['MD2']);
    expect(only(2)).toEqual(['DISC']);
    const disc = special.subjects[1];
    expect(disc).toBeDefined();
    if (disc) {
        expect(courseCredit(disc, 2, buildCredits(special.subjects, ['MD2']))).toMatchObject({
            code: 'DISC',
            onlyHere: true,
            from: ['MD2']
        });
        expect(courseCredit(disc, 1, buildCredits(special.subjects, ['MD2']))).toBeUndefined();
    }
});
