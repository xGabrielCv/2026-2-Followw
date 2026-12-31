import { expect, test } from 'bun:test';

import type { Classroom } from '#/queries/classrooms';

import { simulationKey } from '#/lib/academic-simulation';
import { groupBySemester } from '#/lib/classroom-details';
import { lockImpact, scenarios } from '#/lib/trancamento';

function turma(code: string, semester: string, grade: Classroom['grade'], hours = 60): Classroom {
    return {
        id: `${code}-${semester}`,
        semester,
        current: false,
        number: '01',
        subject: { code, name: code, hours },
        professors: [],
        grade
    };
}

const passado = turma('A', '2024.1', 'MM'); // período 1 no ingresso 2024.1 → peso 60
const atual = turma('B', '2024.2', null); // período 2 → peso 120
const grupos = groupBySemester([passado, atual]);
const trancadas = new Set([simulationKey(atual)]);

test('trancar tira a matéria do cálculo; cursar põe a menção final', () => {
    const efeito = lockImpact(grupos, '2024.1', '2024.2', null, trancadas);
    // trancada ou sem menção ainda: só vale o semestre anterior (MM = 3)
    expect(efeito.locked.ira).toBeCloseTo(3);
    expect(efeito.today.ira).toBeCloseTo(3);
    const porMencao = Object.fromEntries(efeito.byGrade.map((item) => [item.grade, item.ira]));
    // (3*60 + g*120) / 180
    expect(porMencao.SS).toBeCloseTo((3 * 60 + 5 * 120) / 180);
    expect(porMencao.SR).toBeCloseTo((3 * 60) / 180);
});

test('trancar só compensa quando a menção prevista ficaria abaixo do IRA atual', () => {
    const efeito = lockImpact(grupos, '2024.1', '2024.2', null, trancadas);
    const compensa = efeito.byGrade.filter((item) => item.lockBetterIra).map((item) => item.grade);
    // IRA trancando = 3 (MM); tirar MI, II ou SR deixa o IRA abaixo de 3
    expect(compensa).toEqual(['MI', 'II', 'SR']);
    expect(efeito.iraBreakEven).toBe('MI');
    // MM empata: trancar não melhora
    expect(efeito.byGrade.find((item) => item.grade === 'MM')?.lockBetterIra).toBe(false);
});

test('sem nada trancado, nada muda; sem histórico, o IRA vem vazio', () => {
    const nada = lockImpact(grupos, '2024.1', '2024.2', null, new Set());
    expect(nada.locked.ira).toBeCloseTo(nada.today.ira ?? NaN);
    expect(nada.iraBreakEven).toBeNull();
    const primeiro = lockImpact(groupBySemester([atual]), '2024.2', '2024.2', null, trancadas);
    expect(primeiro.locked.ira).toBeNull();
    expect(primeiro.byGrade[0].lockBetterIra).toBe(false);
});

test('a MP só considera a matriz e também acompanha o trancamento', () => {
    const efeito = lockImpact(grupos, '2024.1', '2024.2', new Set(['A', 'B']), trancadas);
    expect(efeito.locked.mp).toBeCloseTo(3);
    expect(efeito.byGrade.find((item) => item.grade === 'SS')?.mp).toBeCloseTo(4);
});

test('cenários: passar, reprovar e o que o trancamento recomenda', () => {
    const resumo = scenarios(lockImpact(grupos, '2024.1', '2024.2', null, trancadas));
    // IRA anterior 3 (MM); semestre atual vale o dobro: (3*60 + g*120) / 180
    expect(resumo.pass?.max).toBeCloseTo((180 + 5 * 120) / 180); // SS
    expect(resumo.pass?.min).toBeCloseTo((180 + 3 * 120) / 180); // MM
    expect(resumo.fail?.max).toBeCloseTo((180 + 2 * 120) / 180); // MI
    expect(resumo.fail?.min).toBeCloseTo(180 / 180); // SR
    // trancar (IRA 3) empata com MM e supera MI, II e SR: só compensa se for reprovar
    expect(resumo.verdict).toBe('tranca-se-reprovar');
});

test('cenários: com IRA baixo, trancar só protege das piores reprovações', () => {
    const baixo = groupBySemester([turma('A', '2024.1', 'II'), atual]);
    const resumo = scenarios(lockImpact(baixo, '2024.1', '2024.2', null, trancadas));
    // IRA anterior 1: passar sempre sobe, MI sobe, II empata e só SR derruba
    expect(resumo.pass?.min).toBeGreaterThan(1);
    expect(resumo.verdict).toBe('tranca-se-reprovar-feio');

    const zerado = groupBySemester([turma('A', '2024.1', 'SR'), atual]);
    expect(scenarios(lockImpact(zerado, '2024.1', '2024.2', null, trancadas)).verdict).toBe(
        'nunca'
    );
});
