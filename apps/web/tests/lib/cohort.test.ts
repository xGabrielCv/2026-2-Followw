import { expect, test } from 'bun:test';

import {
    areaOf,
    cohortSummary,
    entryUnreliable,
    paceVersusFlow,
    semestersBetween
} from '#/lib/cohort';

test('semestres decorridos desde a entrada', () => {
    expect(semestersBetween('2023.1', '2023.1')).toBe(0);
    expect(semestersBetween('2023.1', '2024.2')).toBe(3);
    expect(semestersBetween('2023.2', '2025.1')).toBe(3);
    expect(semestersBetween('x', '2025.1')).toBe(0);
});

test('ritmo contra o fluxo: na frente, no ritmo e atrás', () => {
    // fluxo de 8 semestres e 3.000 horas: 375 por semestre; após 4 semestres, 1.500 esperadas
    expect(paceVersusFlow(1_620, 3_000, 4, 8)).toMatchObject({
        expectedHours: 1_500,
        deltaHours: 120,
        deltaSubjects: 2,
        status: 'na-frente'
    });
    expect(paceVersusFlow(1_500, 3_000, 4, 8)?.status).toBe('no-ritmo');
    expect(paceVersusFlow(1_200, 3_000, 4, 8)).toMatchObject({ deltaHours: -300, status: 'atras' });
    // nunca espera mais do que o total
    expect(paceVersusFlow(0, 3_000, 20, 8)?.expectedHours).toBe(3_000);
    expect(paceVersusFlow(0, 0, 4, 8)).toBeNull();
});

test('números públicos do curso desde o ano de entrada', () => {
    const resumo = cohortSummary('2022.2', [
        { ano: 2021, concluintes: 50 },
        { ano: 2023, concluintes: 40, ingressantes: 70, taxa_sucesso: 57 },
        { ano: 2022, concluintes: 30, ingressantes: 80, taxa_sucesso: 37 }
    ]);
    expect(resumo?.rows.map((row) => row.ano)).toEqual([2022, 2023]);
    expect(resumo?.entryRow?.ingressantes).toBe(80);
    expect(resumo?.graduatesSince).toBe(70);
    expect(resumo?.latest?.ano).toBe(2023);
    expect(cohortSummary(null, [])).toBeNull();
});

test('ingresso conjunto não esconde nenhum número do curso', () => {
    // Engenharia de Software no DPO: 3 ingressantes e 944 matriculados (os ingressantes estão na
    // área básica); formados, ativos e trancados valem e continuam aparecendo
    expect(
        entryUnreliable({
            ano: 2021,
            ingressantes: 3,
            matriculados: 944,
            concluintes: 44,
            taxa_sucesso: null
        })
    ).toBe(true);
    expect(
        entryUnreliable({ ano: 2022, ingressantes: 80, matriculados: 447, concluintes: 41 })
    ).toBe(false);
    // 54 formados para 43 ingressantes é um curso que encolheu, não um erro da fonte
    expect(
        entryUnreliable({ ano: 2021, ingressantes: 43, matriculados: 308, concluintes: 54 })
    ).toBe(false);
    // a conferência da API (confiavel) manda quando existe
    expect(
        entryUnreliable({ ano: 2021, ingressantes: 50, concluintes: 10, confiavel: false })
    ).toBe(true);
    const resumo = cohortSummary('2021.1', [
        {
            ano: 2021,
            ingressantes: 3,
            matriculados: 944,
            concluintes: 44,
            trancados: 71,
            taxa_sucesso: null,
            confiavel: false
        },
        { ano: 2022, ingressantes: 80, matriculados: 447, concluintes: 41, taxa_sucesso: 51 },
        { ano: 2025, ingressantes: 70, concluintes: 5, preliminar: true }
    ]);
    // nenhum ano some: a linha de 2021 continua inteira, só o ingresso fica em branco
    expect(resumo?.rows.map((row) => row.ano)).toEqual([2021, 2022, 2025]);
    expect(resumo?.entryRow?.trancados).toBe(71);
    expect(resumo?.entryInconsistent).toBe(true);
    // formados somam todos os anos fechados; o preliminar fica de fora
    expect(resumo?.graduatesSince).toBe(85);
    expect(resumo?.latest?.ano).toBe(2022);
    expect(resumo?.newest?.ano).toBe(2025);
});

test('ingresso conjunto usa os números da área básica', () => {
    expect(
        areaOf({
            ano: 2024,
            area: 'Engenharia',
            cursos_area: 5,
            ingressantes_area: 466,
            concluintes_area: 179,
            taxa_sucesso_area: 38.41
        })
    ).toEqual({ name: 'Engenharia', courses: 5, entrants: 466, graduates: 179, rate: 38.41 });
    expect(areaOf({ ano: 2024, ingressantes: 80 })).toBeNull();
    expect(areaOf(null)).toBeNull();
});
