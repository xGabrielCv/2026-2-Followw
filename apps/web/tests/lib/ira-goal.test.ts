import { expect, test } from 'bun:test';

import { gradeFor, iraGoal, iraWeight } from '#/lib/ira-goal';

const base = {
    target: 4.5,
    points: 4 * 1000,
    weight: 1000,
    currentWeight: 0,
    futureSemesters: 0,
    futureHours: 0,
    period: 4
};

test('peso da disciplina é a carga horária vezes o período, no máximo seis', () => {
    expect(iraWeight(60, 3)).toBe(180);
    expect(iraWeight(60, 9)).toBe(360);
});

test('a menor menção que cobre a média pedida', () => {
    expect(gradeFor(4.2)).toBe('SS');
    expect(gradeFor(4)).toBe('MS');
    expect(gradeFor(3.1)).toBe('MS');
    expect(gradeFor(0)).toBe('SR');
    expect(gradeFor(5.1)).toBeNull();
});

test('meta já atingida não pede nada', () => {
    const result = iraGoal({ ...base, target: 3.9, currentWeight: 360 });
    expect(result.status).toBe('atingida');
});

test('calcula a média necessária no semestre atual', () => {
    // 4.0 -> 4.2 com 1000 de peso e 500 em jogo: precisa de 4.6 de média nas que faltam
    const result = iraGoal({ ...base, target: 4.2, currentWeight: 500 });
    expect(result.status).toBe('possivel');
    expect(result.requiredAverage).toBeCloseTo(4.6, 5);
    expect(result.grade).toBe('SS');
    expect(result.byGrade.find((item) => item.grade === 'SS')?.ira).toBeCloseTo(4.3333, 3);
    expect(result.byGrade.find((item) => item.grade === 'MS')?.reaches).toBe(false);
});

test('meta impossível mostra o teto que ainda dá para alcançar', () => {
    const result = iraGoal({ ...base, target: 4.9, currentWeight: 500 });
    expect(result.status).toBe('impossivel');
    expect(result.ceiling).toBeCloseTo(4.3333, 3);
});

test('semestres futuros diluem a exigência e entram com período maior', () => {
    const result = iraGoal({
        ...base,
        target: 4.5,
        currentWeight: 360,
        futureSemesters: 2,
        futureHours: 360,
        period: 5
    });
    // peso futuro: 360*6 + 360*6 = 4320; livre = 4680
    expect(result.freeWeight).toBe(4680);
    expect(result.status).toBe('possivel');
    expect(result.currentOnly?.status).toBeDefined();
});

test('sem nada a cursar não há como mudar o índice', () => {
    expect(iraGoal({ ...base, target: 4.8 }).status).toBe('sem-disciplinas');
});
