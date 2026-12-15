import { expect, test } from 'bun:test';

import { cohortSummary, inconsistent, paceVersusFlow, semestersBetween } from '#/lib/cohort';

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

test('anos da fonte que não fecham ficam de fora das somas', () => {
    // Engenharia de Software no DPO: 3 ingressantes, 944 matriculados e 44 formados
    expect(
        inconsistent({
            ano: 2021,
            ingressantes: 3,
            matriculados: 944,
            concluintes: 44,
            taxa_sucesso: null
        })
    ).toBe(true);
    expect(
        inconsistent({
            ano: 2022,
            ingressantes: 80,
            matriculados: 447,
            concluintes: 41,
            taxa_sucesso: 51
        })
    ).toBe(false);
    const resumo = cohortSummary('2021.1', [
        { ano: 2021, ingressantes: 3, matriculados: 944, concluintes: 44, taxa_sucesso: null },
        { ano: 2022, ingressantes: 80, matriculados: 447, concluintes: 41, taxa_sucesso: 51 }
    ]);
    expect(resumo?.entryRow).toBeNull();
    expect(resumo?.entryInconsistent).toBe(true);
    expect(resumo?.graduatesSince).toBe(41);
    expect(resumo?.latest?.ano).toBe(2022);
});
