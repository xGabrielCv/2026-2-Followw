import { describe, expect, test } from 'bun:test';

import type { PasProgramParameters } from '#/queries/indicators';

import {
    DEFAULT_PART1_ITEMS,
    DEFAULT_PART2_ITEMS,
    calculatePasTotal,
    calculateStage,
    computeEssayNote,
    computeItemsScore,
    fieldIssue,
    roundHalfUp,
    solveTargetScenarios,
    type PasStageState
} from '#/lib/pas-calculator';

const SAMPLE_PROGRAM: PasProgramParameters = {
    ciclo: '2023–2025',
    linguagem_agrupada: true,
    n_candidatos: 8718,
    etapas: {
        '1': {
            parte1_geral: { media: 2.555, desvio_padrao: 2.677 },
            parte2: { media: 25.333, desvio_padrao: 14.686 },
            redacao: { media: 6.076, desvio_padrao: 2.816 }
        },
        '2': {
            parte1_geral: { media: 3.851, desvio_padrao: 3.237 },
            parte2: { media: 29.275, desvio_padrao: 14.604 },
            redacao: { media: 6.877, desvio_padrao: 2.005 }
        },
        '3': {
            parte1_geral: { media: 4.143, desvio_padrao: 2.078 },
            parte2: { media: 30.675, desvio_padrao: 13.752 },
            redacao: { media: 7.13, desvio_padrao: 1.789 }
        }
    }
};

const PARAMS_MAP = new Map<string, PasProgramParameters>([['2023–2025', SAMPLE_PROGRAM]]);

function stage(num: 1 | 2 | 3, overrides?: Partial<PasStageState>): PasStageState {
    return {
        stage: num,
        status: 'realizada',
        mode: 'argumento',
        absent: false,
        apInput: '',
        subprograma: '2023–2025',
        language: 'ingles',
        ebp1Input: '',
        ebp2Input: '',
        nrInput: '',
        part1Items: { ...DEFAULT_PART1_ITEMS },
        part2Items: { ...DEFAULT_PART2_ITEMS },
        essayMode: 'direta',
        essayHelper: { nc: '7.5', ne: '4', tl: '25' },
        ...overrides
    };
}

describe('motor oficial de cálculo do PAS', () => {
    test('não calcula argumento com texto fora do formato decimal', () => {
        for (const apInput of ['1 2', '2e1', '0x10']) {
            expect(calculateStage(stage(1, { apInput }), PARAMS_MAP).apEffective).toBeNull();
        }
    });

    test('deixa escore em aberto com contagens incompletas e rejeita quantidades inválidas', () => {
        const input = { ...DEFAULT_PART1_ITEMS, naCorrect: '', naWrong: '2', naBlank: '2' };
        expect(computeItemsScore(input)).toMatchObject({ rawScore: null });
        for (const value of ['-1', '2,5', 'abc']) {
            const invalid = computeItemsScore({ ...input, naCorrect: value });
            expect(invalid.rawScore).toBeNull();
            expect(invalid.errors).toContain('Informe quantidades inteiras e não negativas.');
        }
        expect(computeItemsScore({ ...input, naCorrect: '6' }).rawScore).toBe(40);
    });

    test('arredonda corretamente em 3 casas e trava apenas AP1 negativo em zero', () => {
        expect(roundHalfUp(10.1235, 3)).toBe(10.124);
        expect(roundHalfUp(-5.6785, 3)).toBe(-5.679);

        const total = calculatePasTotal(
            [
                stage(1, { apInput: '-4,5' }),
                stage(2, { apInput: '-3,25' }),
                stage(3, { apInput: '10,500' })
            ],
            PARAMS_MAP
        );
        expect(total.stages[0].apRaw).toBe(-4.5);
        expect(total.stages[0].apEffective).toBe(0);
        expect(total.stages[0].clampedStage1).toBe(true);
        expect(total.stages[1].apEffective).toBe(-3.25);
        // AF = 0 + 2*(-3.25) + 3*(10.5) = 25.000
        expect(total.af).toBe(25);
    });

    test('calcula boletim oficial com APP1, APP2 e APNR seguindo edital Anexo V', () => {
        const res = calculateStage(
            stage(2, {
                mode: 'boletim',
                ebp1Input: '7,088',
                ebp2Input: '43,879',
                nrInput: '8,882'
            }),
            PARAMS_MAP
        );
        // +1 DP em cada componente -> cada APP = +10 -> AP2 = 10
        expect(res.app1).toBe(10);
        expect(res.app2).toBe(10);
        expect(res.apnr).toBe(10);
        expect(res.apEffective).toBe(10);
    });

    test('mantém o argumento em aberto quando a redação está fora da escala', () => {
        const result = calculateStage(
            stage(2, {
                mode: 'boletim',
                ebp1Input: '3,851',
                ebp2Input: '29,275',
                nrInput: '10,5'
            }),
            PARAMS_MAP
        );
        expect(result.apEffective).toBeNull();
        expect(result.warnings).toContain('A nota de redação deve estar entre 0 e 10.');
    });

    test('permite misturar modos entre etapas e nunca assume zero para etapa não realizada', () => {
        const total = calculatePasTotal(
            [
                stage(1, { mode: 'argumento', apInput: '12,000' }),
                stage(2, {
                    mode: 'boletim',
                    ebp1Input: '3,851',
                    ebp2Input: '29,275',
                    nrInput: '6,877'
                }),
                stage(3, { status: 'nao_realizada' })
            ],
            PARAMS_MAP
        );
        expect(total.hasAllStages).toBe(false);
        expect(total.af).toBeNull();
        expect(total.completedWeights).toBe(3);
        expect(total.partialWeightedSum).toBe(12);
    });

    test('detecta critérios eliminatórios na 3ª etapa, redação insuficiente e falta', () => {
        const elimEbp = calculatePasTotal(
            [
                stage(1, { apInput: '10' }),
                stage(2, { apInput: '10' }),
                stage(3, { mode: 'boletim', ebp1Input: '5', ebp2Input: '0', nrInput: '8' })
            ],
            PARAMS_MAP
        );
        expect(elimEbp.eliminated).toBe(true);
        expect(elimEbp.eliminationReasons.some((r) => r.includes('EBP2 <= 0'))).toBe(true);

        const elimNr = calculatePasTotal(
            [
                stage(1, { mode: 'boletim', ebp1Input: '5', ebp2Input: '30', nrInput: '3' }),
                stage(2, { mode: 'boletim', ebp1Input: '5', ebp2Input: '30', nrInput: '3' }),
                stage(3, { mode: 'boletim', ebp1Input: '5', ebp2Input: '30', nrInput: '3' })
            ],
            PARAMS_MAP
        );
        expect(elimNr.nrWeightedSum).toBe(18);
        expect(elimNr.eliminated).toBe(true);

        const elimFalta = calculatePasTotal(
            [stage(1, { apInput: '10' }), stage(2, { absent: true }), stage(3, { apInput: '10' })],
            PARAMS_MAP
        );
        expect(elimFalta.eliminated).toBe(true);
    });

    test('calcula nota da redação e itens Tipos A, B, C e D com parâmetro X', () => {
        const essay = computeEssayNote({ nc: '8.0', ne: '4', tl: '20' });
        expect(essay.errors).toEqual([]);
        // NR = 8.0 - 2*(4/20) = 7.600
        expect(essay.nr).toBe(7.6);

        const items = computeItemsScore({
            naTotal: '10',
            naCorrect: '6',
            naWrong: '2',
            naBlank: '1',
            naAnnulled: '1',
            nbTotal: '0',
            nbCorrect: '0',
            nbBlank: '0',
            nbAnnulled: '0',
            ncTotal: '0',
            ncCorrect: '0',
            ncWrong: '0',
            ncBlank: '0',
            ncAnnulled: '0',
            ndTotal: '0',
            ndScore: '0',
            customX: ''
        });
        expect(items.errors).toEqual([]);
        expect(items.x).toBe(10);
        // (6 certas + 1 anulada - 2 erradas) * 10 = 50,000
        expect(items.rawScore).toBe(50);
    });

    test('estima metas de argumento e cenários realistas para etapas restantes', () => {
        const partial = calculatePasTotal(
            [
                stage(1, { apInput: '5,000' }),
                stage(2, { status: 'nao_realizada' }),
                stage(3, { status: 'nao_realizada' })
            ],
            PARAMS_MAP
        );
        const solver = solveTargetScenarios(partial.stages, 55, SAMPLE_PROGRAM, 'ingles');
        expect(solver.remainingStages).toEqual([2, 3]);
        // (55 - 5) / (2 + 3) = 10.000
        expect(solver.uniformApNeeded).toBe(10);
        expect(solver.scenarios).toHaveLength(3);
        const cons = solver.scenarios[0];
        expect(cons.targetApPerRemainingStage[2]).toBe(10);
        expect(cons.targetApPerRemainingStage[3]).toBe(10);
        expect(cons.estimatedRequirements[3].neededEbp2).toBeGreaterThan(30);
    });
});

describe('validação de campos do simulador', () => {
    test('AP e escores brutos aceitam valor negativo, contagens e redação não', () => {
        expect(fieldIssue('-4,5', 'decimal', '10,5', undefined, true)).toBeNull();
        expect(fieldIssue('-4,5', 'decimal', '7,5', 10, false)).toContain('sem letras ou sinal');
        expect(fieldIssue('12', 'decimal', '7,5', 10)).toContain('máximo');
        expect(fieldIssue('abc', 'integer', '10')).toContain('inteiros');
        expect(fieldIssue('', 'integer', '10')).toBeNull();
    });
});
