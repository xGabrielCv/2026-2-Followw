import { describe, expect, test } from 'bun:test';

import type { PasProgramParameters } from '#/queries/indicators';

import {
    DEFAULT_PART1_ITEMS,
    DEFAULT_PART2_ITEMS,
    calculatePasTotal,
    calculateStage,
    computeEssayNote,
    computeItemsScore,
    computeStageX,
    fieldIssue,
    minimumEssay,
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
        expect(computeItemsScore(input, 10)).toMatchObject({ rawScore: null });
        for (const value of ['-1', '2,5', 'abc']) {
            const invalid = computeItemsScore({ ...input, naCorrect: value }, 10);
            expect(invalid.rawScore).toBeNull();
            expect(invalid.errors).toContain('Informe quantidades inteiras e não negativas.');
        }
        expect(computeItemsScore({ ...input, naCorrect: '6' }, 10).rawScore).toBe(40);
    });

    test('arredonda em 3 casas e mantém o sinal do AP1 no argumento final', () => {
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
        expect(total.stages[0].apEffective).toBe(-4.5);
        expect(total.stages[1].apEffective).toBe(-3.25);
        // AF = -4.5 + 2*(-3.25) + 3*(10.5) = 20.500
        expect(total.af).toBe(20.5);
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

        const items = computeItemsScore(
            {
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
            },
            10
        );
        expect(items.errors).toEqual([]);
        // (6 certas + 1 anulada - 2 erradas) * 10 = 50,000
        expect(items.rawScore).toBe(50);
    });

    // Prova de 124 pontos de peso: 10 A na Parte 1; 69 A, 3 B, 15 C e 3 D na Parte 2.
    const PARTE_1 = { ...DEFAULT_PART1_ITEMS };
    const PARTE_2 = {
        ...DEFAULT_PART2_ITEMS,
        naTotal: '69',
        naCorrect: '39',
        naWrong: '15',
        naBlank: '15',
        nbTotal: '3',
        nbCorrect: '1',
        nbBlank: '2',
        ncTotal: '15',
        ncCorrect: '7',
        ncWrong: '4',
        ncBlank: '4',
        ndTotal: '3',
        ndScore: '4'
    };

    test('usa um só X, de três casas, para as duas partes da prova', () => {
        expect(computeStageX(PARTE_1, PARTE_2)).toEqual({ x: 0.806, error: null });
        const res = calculateStage(
            stage(2, {
                mode: 'questoes',
                part1Items: PARTE_1,
                part2Items: PARTE_2,
                nrInput: '7'
            }),
            PARAMS_MAP
        );
        expect(res).toMatchObject({ x: 0.806, ebp1: 3.224, ebp2: 34.09, apEffective: 2.652 });
    });

    test('sem os itens das duas partes, não inventa o X', () => {
        const vazia = { ...DEFAULT_PART1_ITEMS, naTotal: '', naCorrect: '', naWrong: '' };
        const semItens = { ...vazia, naBlank: '', naAnnulled: '' };
        expect(computeStageX(semItens, PARTE_2).x).toBeNull();
        expect(computeStageX(semItens, PARTE_2).error).toContain('duas partes');
        expect(computeStageX(semItens, semItens)).toEqual({ x: null, error: null });
        // o X digitado vale para a prova toda, também no rascunho antigo que o guardava na Parte 1
        expect(computeStageX({ ...PARTE_1, customX: '0,8926' }, PARTE_2).x).toBe(0.893);
        expect(computeStageX(PARTE_1, { ...PARTE_2, customX: '0' }).error).toContain('positivo');
    });

    test('na 1ª etapa o escore bruto negativo vale zero; na 2ª, não', () => {
        const boletim = {
            mode: 'boletim',
            ebp1Input: '-2',
            ebp2Input: '-5',
            nrInput: '6,076'
        } as const;
        const primeira = calculateStage(stage(1, boletim), PARAMS_MAP);
        expect(primeira).toMatchObject({ ebp1: 0, ebp2: 0, app1: -9.544 });
        expect(primeira.warnings.join(' ')).toContain('0,000');
        expect(calculateStage(stage(2, boletim), PARAMS_MAP)).toMatchObject({
            ebp1: -2,
            ebp2: -5
        });
    });

    test('faltar à 1ª etapa dá zero nos escores e na redação, não zero no AP1', () => {
        const falta = calculateStage(stage(1, { absent: true }), PARAMS_MAP);
        expect(falta).toMatchObject({ ebp1: 0, ebp2: 0, nr: 0, apEffective: -17.128 });
        expect(falta.eliminationReasons).toEqual([]);

        const total = calculatePasTotal(
            [
                stage(1, { absent: true, status: 'nao_realizada' }),
                stage(2, { mode: 'boletim', ebp1Input: '5', ebp2Input: '30', nrInput: '3' }),
                stage(3, { mode: 'boletim', ebp1Input: '5', ebp2Input: '30', nrInput: '4' })
            ],
            PARAMS_MAP
        );
        // 0 + 2×3 + 3×4 = 18: abaixo do mínimo de 20
        expect(total.nrWeightedSum).toBe(18);
        expect(total.eliminated).toBe(true);
        expect(total.hasAllStages).toBe(true);

        const semMedias = calculateStage(stage(1, { absent: true }), new Map());
        expect(semMedias).toMatchObject({ nr: 0, apEffective: null });
    });

    test('a meta conta a falta da 1ª etapa e recusa escore acima dos 100 pontos da prova', () => {
        const falta = calculatePasTotal(
            [
                stage(1, { absent: true, status: 'nao_realizada' }),
                stage(2, { apInput: '0' }),
                stage(3, { status: 'nao_realizada' })
            ],
            PARAMS_MAP
        );
        const meta = solveTargetScenarios(falta.stages, 12.872, SAMPLE_PROGRAM, 'ingles');
        expect(meta.remainingStages).toEqual([3]);
        expect(meta.uniformApNeeded).toBe(10);

        const zerado = calculatePasTotal(
            [
                stage(1, { apInput: '0' }),
                stage(2, { apInput: '0' }),
                stage(3, { status: 'nao_realizada' })
            ],
            PARAMS_MAP
        );
        const impossivel = solveTargetScenarios(zerado.stages, 132, SAMPLE_PROGRAM, 'ingles');
        for (const { estimatedRequirements } of impossivel.scenarios) {
            expect(estimatedRequirements[3].feasible).toBe(false);
            expect(estimatedRequirements[3].note).toContain('100 pontos');
        }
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
        // o X muda a cada prova: sem o da pessoa, a tela não estima quantos itens
        expect(cons.estimatedRequirements[3].netTipoAEquivalent).toBeNull();
        const withX = solveTargetScenarios(partial.stages, 55, SAMPLE_PROGRAM, 'ingles', 0.735);
        const required = withX.scenarios[0].estimatedRequirements[3];
        expect(required.netTipoAEquivalent).toBe(Math.ceil(required.neededEbp2 / 0.735));
    });
});

describe('validação de campos do simulador', () => {
    test('o item D não passa de 3 × X, a nota integral do edital', () => {
        const { x } = computeStageX(DEFAULT_PART1_ITEMS, DEFAULT_PART2_ITEMS);
        const score = (ndScore: string, ndTotal = '2') =>
            computeItemsScore({ ...DEFAULT_PART2_ITEMS, ndTotal, ndScore }, x);
        expect(x).toBe(0.735);
        expect(score('4,41').errors).toEqual([]);
        expect(score('4,42').rawScore).toBeNull();
        expect(score('4,42').errors).toEqual([
            'Tipo D vale no máximo 3 × X por item: 4,410 no total.'
        ]);
        expect(score('1', '0').rawScore).toBeNull();
        expect(score('0', '0').errors).toEqual([]);
    });

    test('desvio-padrão zero dá argumento zero, não infinito', () => {
        const flat = structuredClone(SAMPLE_PROGRAM);
        flat.etapas['2'].parte1_geral = { media: 3, desvio_padrao: 0 };
        const result = calculateStage(
            stage(2, { mode: 'boletim', ebp1Input: '5', ebp2Input: '29,275', nrInput: '6,877' }),
            new Map([[flat.ciclo, flat]])
        );
        expect([result.app1, result.app2, result.apRaw]).toEqual([0, 0, 0]);
    });

    test('diz a redação que falta para a soma ponderada chegar a 20', () => {
        const floor = (...notes: [string | null, string | null, string | null]) =>
            minimumEssay(
                calculatePasTotal(
                    notes.map((nrInput, i) =>
                        stage((i + 1) as 1 | 2 | 3, {
                            status: nrInput === null ? 'nao_realizada' : 'realizada',
                            mode: 'boletim',
                            ebp1Input: '5',
                            ebp2Input: '30',
                            nrInput: nrInput ?? ''
                        })
                    ) as [PasStageState, PasStageState, PasStageState],
                    PARAMS_MAP
                ).stages
            );
        expect(floor(null, null, null)).toBe(3.334);
        expect(floor('5', '4', null)).toBe(2.334);
        expect(floor('0', '0', null)).toBe(6.667);
        expect(floor('8', '9', null)).toBeNull();
        expect(floor('8', '6', '1')).toBeNull();
        const direct = calculatePasTotal(
            [
                stage(1, { apInput: '5' }),
                stage(2, { status: 'nao_realizada' }),
                stage(3, { status: 'nao_realizada' })
            ],
            PARAMS_MAP
        );
        expect(minimumEssay(direct.stages)).toBeNull();
    });

    test('AP e escores brutos aceitam valor negativo, contagens e redação não', () => {
        expect(fieldIssue('-4,5', 'decimal', '10,5', undefined, true)).toBeNull();
        expect(fieldIssue('-4,5', 'decimal', '7,5', 10, false)).toContain('sem letras ou sinal');
        expect(fieldIssue('12', 'decimal', '7,5', 10)).toContain('máximo');
        expect(fieldIssue('abc', 'integer', '10')).toContain('inteiros');
        expect(fieldIssue('', 'integer', '10')).toBeNull();
    });
});
