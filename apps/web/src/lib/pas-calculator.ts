import type { PasProgramParameters, PasStageParameters } from '#/queries/indicators';

import { fixed } from '#/lib/decimal';

export type PasStageNumber = 1 | 2 | 3;
export type PasStageStatus = 'realizada' | 'nao_realizada' | 'hipotetico';
export type PasStageInputMode = 'argumento' | 'boletim' | 'questoes';
export type PasLanguage = 'ingles' | 'espanhol' | 'frances';

export interface PasEssayHelperInput {
    nc: string;
    ne: string;
    tl: string;
}

export interface PasPartItemsInput {
    naTotal: string;
    naCorrect: string;
    naWrong: string;
    naBlank: string;
    naAnnulled: string;
    nbTotal: string;
    nbCorrect: string;
    nbBlank: string;
    nbAnnulled: string;
    ncTotal: string;
    ncCorrect: string;
    ncWrong: string;
    ncBlank: string;
    ncAnnulled: string;
    ndTotal: string;
    ndScore: string;
    customX: string;
}

export interface PasStageState {
    stage: PasStageNumber;
    status: PasStageStatus;
    mode: PasStageInputMode;
    absent: boolean;
    /** Modo 1: Argumento padronizado direto */
    apInput: string;
    /** Subprograma / idioma usados nos modos Boletim e Questões */
    subprograma: string;
    language: PasLanguage;
    /** Modo 2: Boletim de desempenho */
    ebp1Input: string;
    ebp2Input: string;
    nrInput: string;
    /** Modo 3: Estimativa por questões + auxiliar de redação */
    part1Items: PasPartItemsInput;
    part2Items: PasPartItemsInput;
    essayMode: 'direta' | 'auxiliar';
    essayHelper: PasEssayHelperInput;
}

export interface PasItemCalcResult {
    rawScore: number | null;
    errors: string[];
    totalWeight: number;
}

export interface PasStageCalcResult {
    stage: PasStageNumber;
    weight: 1 | 2 | 3;
    status: PasStageStatus;
    mode: PasStageInputMode;
    absent: boolean;
    apRaw: number | null;
    apEffective: number | null;
    app1: number | null;
    app2: number | null;
    apnr: number | null;
    ebp1: number | null;
    ebp2: number | null;
    nr: number | null;
    /** Parâmetro X da prova inteira, no modo por questões. */
    x: number | null;
    eliminationReasons: string[];
    warnings: string[];
    usedFallbackParams: boolean;
}

export interface PasTotalResult {
    stages: [PasStageCalcResult, PasStageCalcResult, PasStageCalcResult];
    completedWeights: number;
    hasAllStages: boolean;
    partialWeightedSum: number | null;
    af: number | null;
    eliminated: boolean;
    eliminationReasons: string[];
    nrWeightedSum: number | null;
    warnings: string[];
}

export interface TargetScenarioResult {
    id: 'conservador' | 'intermediario' | 'otimista';
    label: string;
    description: string;
    targetApPerRemainingStage: Record<number, number>;
    estimatedRequirements: Record<
        number,
        {
            stage: PasStageNumber;
            neededAp: number;
            assumedEbp1: number;
            assumedNr: number;
            neededEbp2: number;
            netTipoAEquivalent: number | null;
            feasible: boolean;
            note: string;
        }
    >;
}

export const PAS_STAGE_WEIGHTS: Record<PasStageNumber, 1 | 2 | 3> = {
    1: 1,
    2: 2,
    3: 3
};

export const PAS_LANGUAGES: ReadonlyArray<{ id: PasLanguage; label: string }> = [
    { id: 'ingles', label: 'Inglês' },
    { id: 'espanhol', label: 'Espanhol' },
    { id: 'frances', label: 'Francês' }
];

export const DEFAULT_PART1_ITEMS: PasPartItemsInput = {
    naTotal: '10',
    naCorrect: '6',
    naWrong: '2',
    naBlank: '2',
    naAnnulled: '0',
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
};

export const DEFAULT_PART2_ITEMS: PasPartItemsInput = {
    naTotal: '90',
    naCorrect: '45',
    naWrong: '15',
    naBlank: '30',
    naAnnulled: '0',
    nbTotal: '5',
    nbCorrect: '2',
    nbBlank: '3',
    nbAnnulled: '0',
    ncTotal: '10',
    ncCorrect: '4',
    ncWrong: '2',
    ncBlank: '4',
    ncAnnulled: '0',
    ndTotal: '2',
    ndScore: '4',
    customX: ''
};

/** Aviso de preenchimento: só formato e limites que a própria tela já informa (sem regra acadêmica nova). */
export function fieldIssue(
    raw: unknown,
    kind: 'decimal' | 'integer',
    example: string,
    max?: number,
    signed = false
): string | null {
    const text = typeof raw === 'string' ? raw.trim() : typeof raw === 'number' ? String(raw) : '';
    if (!text) return null;
    if (kind === 'integer') {
        if (!/^\d+$/.test(text))
            return `Use só números inteiros, sem vírgula ou sinal (ex.: ${example}).`;
    } else if (!(signed ? /^[+-]?\d+([.,]\d+)?$/ : /^\d+([.,]\d+)?$/).test(text)) {
        return signed
            ? `Formato inválido. Use números com vírgula ou ponto e sinal opcional (ex.: ${example}).`
            : `Formato inválido. Use números com vírgula ou ponto, sem letras ou sinal (ex.: ${example}).`;
    }
    if (max !== undefined && Number(text.replace(',', '.')) > max) {
        return `O valor máximo deste campo é ${String(max).replace('.', ',')}.`;
    }
    return null;
}

export function parseDecimal(raw: string | number | null | undefined): number | null {
    if (raw == null) return null;
    if (typeof raw === 'number') return Number.isFinite(raw) ? raw : null;
    const cleaned = raw.trim();
    if (!/^[+-]?\d+([.,]\d+)?$/.test(cleaned)) return null;
    const parsed = Number(cleaned.replace(',', '.'));
    return Number.isFinite(parsed) ? parsed : null;
}

export function roundHalfUp(value: number, decimals = 3): number {
    if (!Number.isFinite(value)) return value;
    if (value === 0) return 0;
    const factor = 10 ** decimals;
    const sign = value < 0 ? -1 : 1;
    const rounded = Math.round(Math.abs(value) * factor + 1e-11) / factor;
    const out = sign * rounded;
    return Object.is(out, -0) ? 0 : out;
}

export function computeEssayNote(input: PasEssayHelperInput): {
    nr: number | null;
    errors: string[];
} {
    const nc = parseDecimal(input.nc);
    const ne = parseDecimal(input.ne);
    const tl = parseDecimal(input.tl);
    if (nc === null && ne === null && tl === null) return { nr: null, errors: [] };
    const errs: string[] = [];
    if (nc === null || nc < 0 || nc > 10) errs.push('NC deve estar entre 0 e 10.');
    if (ne === null || ne < 0) errs.push('NE deve ser maior ou igual a 0.');
    if (tl === null || tl < 1 || tl > 30) errs.push('TL deve estar entre 1 e 30 linhas.');
    if (errs.length > 0 || nc === null || ne === null || tl === null) {
        return { nr: null, errors: errs };
    }
    const raw = nc - 2 * (ne / Math.min(30, tl));
    const bounded = Math.max(0, Math.min(10, raw));
    return { nr: roundHalfUp(bounded, 3), errors: [] };
}

function intNonNeg(raw: string): number {
    const parsed = parseDecimal(raw);
    if (parsed === null) return 0;
    return Math.max(0, Math.trunc(parsed));
}

/** Peso dos itens de uma parte: 1 para o tipo A, 2 para B e C e 3 para D. */
function partWeight(input: PasPartItemsInput): number {
    return (
        intNonNeg(input.naTotal) +
        2 * intNonNeg(input.nbTotal) +
        2 * intNonNeg(input.ncTotal) +
        3 * intNonNeg(input.ndTotal)
    );
}

/** O X digitado à mão vale para a prova inteira; rascunhos antigos o guardavam em cada parte. */
export function manualX(part1: PasPartItemsInput, part2: PasPartItemsInput): string {
    return part2.customX.trim() || part1.customX.trim();
}

/**
 * O parâmetro X é um só por etapa: 100 dividido pelo peso das duas partes juntas, com três casas,
 * como manda o edital. Com uma parte só, ele não pode ser calculado.
 */
export function computeStageX(
    part1: PasPartItemsInput,
    part2: PasPartItemsInput
): { x: number | null; error: string | null } {
    const typed = manualX(part1, part2);
    if (typed) {
        const custom = parseDecimal(typed);
        if (custom === null) return { x: null, error: 'Informe um valor válido para X.' };
        if (custom <= 0) return { x: null, error: 'Parâmetro X manual deve ser positivo.' };
        return { x: roundHalfUp(custom, 3), error: null };
    }
    const [first, second] = [partWeight(part1), partWeight(part2)];
    if (first > 0 && second > 0) return { x: roundHalfUp(100 / (first + second), 3), error: null };
    return {
        x: null,
        error:
            first > 0 || second > 0
                ? 'Informe os itens das duas partes: o X é calculado com a prova inteira.'
                : null
    };
}

export function computeItemsScore(input: PasPartItemsInput, x: number | null): PasItemCalcResult {
    const errors: string[] = [];
    const { ndScore: rawNdScore, customX: _, ...counts } = input;
    if (
        Object.values(counts).some((raw) => {
            if (!raw.trim()) return false;
            const value = parseDecimal(raw);
            return value === null || !Number.isInteger(value) || value < 0;
        })
    ) {
        errors.push('Informe quantidades inteiras e não negativas.');
    }

    const naTotal = intNonNeg(input.naTotal);
    const naC = intNonNeg(input.naCorrect);
    const naW = intNonNeg(input.naWrong);
    const naB = intNonNeg(input.naBlank);
    const naA = intNonNeg(input.naAnnulled);

    const nbTotal = intNonNeg(input.nbTotal);
    const nbC = intNonNeg(input.nbCorrect);
    const nbB = intNonNeg(input.nbBlank);
    const nbA = intNonNeg(input.nbAnnulled);

    const ncTotal = intNonNeg(input.ncTotal);
    const ncC = intNonNeg(input.ncCorrect);
    const ncW = intNonNeg(input.ncWrong);
    const ncB = intNonNeg(input.ncBlank);
    const ncA = intNonNeg(input.ncAnnulled);

    const ndTotal = intNonNeg(input.ndTotal);
    const ndScore = parseDecimal(rawNdScore);

    if (naC + naW + naB + naA > naTotal) {
        errors.push('Itens Tipo A: soma de acertos, erros, branco e anuladas excede o total.');
    }
    if (nbC + nbB + nbA > nbTotal) {
        errors.push('Itens Tipo B: soma de acertos, branco e anuladas excede o total.');
    }
    if (ncC + ncW + ncB + ncA > ncTotal) {
        errors.push('Itens Tipo C: soma de acertos, erros, branco e anuladas excede o total.');
    }
    if (naC + naW + naB + naA < naTotal || ncC + ncW + ncB + ncA < ncTotal) {
        errors.push('Distribua todos os itens dos tipos A e C antes de calcular.');
    }
    if (nbTotal > 0 && parseDecimal(input.nbCorrect) === null) {
        errors.push('Informe os acertos do tipo B, mesmo que sejam zero.');
    }
    if ((ndTotal > 0 || rawNdScore.trim()) && (ndScore === null || ndScore < 0)) {
        errors.push('Informe uma pontuação não negativa para o tipo D.');
    }

    // A nota integral de cada item D é 3 × X: acima disso a pontuação não existe na prova.
    const ndMax = x === null ? null : roundHalfUp(3 * x * ndTotal, 3);
    if (ndScore !== null && ndMax !== null && ndScore > ndMax) {
        errors.push(
            ndTotal === 0
                ? 'Informe quantos itens do tipo D a prova tem para somar a pontuação deles.'
                : `Tipo D vale no máximo 3 × X por item: ${fixed(ndMax)} no total.`
        );
    }

    const totalWeight = partWeight(input);
    if (totalWeight === 0 || x === null || errors.length > 0) {
        return { rawScore: null, errors, totalWeight };
    }

    const rawObjective = (naC + naA - naW + 2 * (nbC + nbA) + 2 * (ncC + ncA) - 0.667 * ncW) * x;
    const rawTotal = roundHalfUp(rawObjective + (ndScore ?? 0), 3);
    return { rawScore: rawTotal, errors: [], totalWeight };
}

/** Afastamento padronizado; com desvio-padrão zero o edital manda valer zero. */
function standardized(value: number, stats: { media: number; desvio_padrao: number }): number {
    return stats.desvio_padrao === 0 ? 0 : (10 * (value - stats.media)) / stats.desvio_padrao;
}

export function resolvePart1Stats(
    stageParams: PasStageParameters | undefined,
    language: PasLanguage
) {
    if (!stageParams) return null;
    return stageParams[language] ?? stageParams.parte1_geral ?? null;
}

export function calculateStage(
    stageState: PasStageState,
    paramsByCycle: Map<string, PasProgramParameters>
): PasStageCalcResult {
    const weight = PAS_STAGE_WEIGHTS[stageState.stage];
    const base: PasStageCalcResult = {
        stage: stageState.stage,
        weight,
        status: stageState.status,
        mode: stageState.mode,
        absent: stageState.absent,
        apRaw: null,
        apEffective: null,
        app1: null,
        app2: null,
        apnr: null,
        ebp1: null,
        ebp2: null,
        nr: null,
        x: null,
        eliminationReasons: [],
        warnings: [],
        usedFallbackParams: false
    };

    if (stageState.absent && stageState.stage >= 2) {
        base.eliminationReasons.push(
            `Falta na ${stageState.stage}ª etapa elimina o candidato no PAS.`
        );
        return base;
    }

    if (!stageState.absent && stageState.status === 'nao_realizada') {
        return base;
    }

    if (!stageState.absent && stageState.mode === 'argumento') {
        const apVal = parseDecimal(stageState.apInput);
        if (apVal === null) return base;
        base.apRaw = roundHalfUp(apVal, 3);
        base.apEffective = base.apRaw;
        return base;
    }

    let ebp1: number | null = null;
    let ebp2: number | null = null;
    let nr: number | null = null;

    if (stageState.absent) {
        // Quem entra na 2ª etapa sem ter feito a 1ª recebe zero nos escores e na redação.
        base.warnings.push(
            'Falta na 1ª etapa não elimina: EBP1, EBP2 e redação valem 0,000 e o AP1 costuma ficar negativo.'
        );
        ebp1 = 0;
        ebp2 = 0;
        nr = 0;
    } else if (stageState.mode === 'boletim') {
        ebp1 = parseDecimal(stageState.ebp1Input);
        ebp2 = parseDecimal(stageState.ebp2Input);
        nr = parseDecimal(stageState.nrInput);
    } else {
        const { x, error } = computeStageX(stageState.part1Items, stageState.part2Items);
        const p1Res = computeItemsScore(stageState.part1Items, x);
        const p2Res = computeItemsScore(stageState.part2Items, x);
        base.x = x;
        base.warnings.push(...(error ? [error] : []), ...p1Res.errors, ...p2Res.errors);
        ebp1 = p1Res.rawScore;
        ebp2 = p2Res.rawScore;
        if (stageState.essayMode === 'auxiliar') {
            const essayRes = computeEssayNote(stageState.essayHelper);
            nr = essayRes.nr;
            base.warnings.push(...essayRes.errors);
        } else {
            nr = parseDecimal(stageState.nrInput);
        }
    }

    if (nr !== null && (nr < 0 || nr > 10)) {
        base.warnings.push('A nota de redação deve estar entre 0 e 10.');
        nr = null;
    }

    base.ebp1 = ebp1 !== null ? roundHalfUp(ebp1, 3) : null;
    base.ebp2 = ebp2 !== null ? roundHalfUp(ebp2, 3) : null;
    base.nr = nr !== null ? roundHalfUp(nr, 3) : null;

    // Só na 1ª etapa o edital troca o escore bruto negativo por zero. O AP1 pode ser negativo.
    if (stageState.stage === 1 && ((base.ebp1 ?? 0) < 0 || (base.ebp2 ?? 0) < 0)) {
        if (base.ebp1 !== null) base.ebp1 = Math.max(0, base.ebp1);
        if (base.ebp2 !== null) base.ebp2 = Math.max(0, base.ebp2);
        base.warnings.push('Na 1ª etapa, EBP1 ou EBP2 negativo vale 0,000 pelo edital.');
    }

    if (stageState.stage === 3) {
        if (base.ebp1 !== null && base.ebp1 <= 0) {
            base.eliminationReasons.push(
                'Na 3ª etapa, EBP1 <= 0,000 provoca eliminação pelo edital.'
            );
        }
        if (base.ebp2 !== null && base.ebp2 <= 0) {
            base.eliminationReasons.push(
                'Na 3ª etapa, EBP2 <= 0,000 provoca eliminação pelo edital.'
            );
        }
    }

    const program = paramsByCycle.get(stageState.subprograma);
    const stageParams = program?.etapas?.[String(stageState.stage)];
    const p1Stats = resolvePart1Stats(stageParams, stageState.language);
    const p2Stats = stageParams?.parte2;
    const nrStats = stageParams?.redacao;

    if (!p1Stats || !p2Stats || !nrStats) {
        base.usedFallbackParams = true;
        base.warnings.push(
            'Subprograma sem Média/DP carregados para esta etapa; informe AP diretamente ou selecione um subprograma oficial.'
        );
        return base;
    }

    if (base.ebp1 === null || base.ebp2 === null || base.nr === null) {
        return base;
    }

    const app1 = roundHalfUp(standardized(base.ebp1, p1Stats), 3);
    const app2 = roundHalfUp(standardized(base.ebp2, p2Stats), 3);
    const apnr = roundHalfUp(standardized(base.nr, nrStats), 3);
    const apRaw = roundHalfUp(0.072 * app1 + 0.828 * app2 + 0.1 * apnr, 3);

    base.app1 = app1;
    base.app2 = app2;
    base.apnr = apnr;
    base.apRaw = apRaw;
    base.apEffective = apRaw;
    return base;
}

export function calculatePasTotal(
    stages: [PasStageState, PasStageState, PasStageState],
    paramsByCycle: Map<string, PasProgramParameters>
): PasTotalResult {
    const res1 = calculateStage(stages[0], paramsByCycle);
    const res2 = calculateStage(stages[1], paramsByCycle);
    const res3 = calculateStage(stages[2], paramsByCycle);
    const all = [res1, res2, res3] as [PasStageCalcResult, PasStageCalcResult, PasStageCalcResult];

    const eliminationReasons: string[] = [];
    const warnings: string[] = [];
    let completedWeights = 0;
    let partialWeightedSum = 0;
    let hasAnyScore = false;

    for (const s of all) {
        eliminationReasons.push(...s.eliminationReasons);
        warnings.push(...s.warnings);
        if (s.apEffective !== null) {
            hasAnyScore = true;
            completedWeights += s.weight;
            partialWeightedSum += s.weight * s.apEffective;
        }
    }

    let nrWeightedSum: number | null = null;
    if (res1.nr !== null && res2.nr !== null && res3.nr !== null) {
        nrWeightedSum = roundHalfUp(res1.nr + 2 * res2.nr + 3 * res3.nr, 3);
        if (nrWeightedSum < 20) {
            eliminationReasons.push(
                `Soma ponderada das redações (${fixed(nrWeightedSum)}) é inferior ao mínimo de 20,000 pontos.`
            );
        }
    }

    const hasAllStages =
        res1.apEffective !== null && res2.apEffective !== null && res3.apEffective !== null;
    const af = hasAllStages ? roundHalfUp(partialWeightedSum, 3) : null;

    return {
        stages: all,
        completedWeights,
        hasAllStages,
        partialWeightedSum: hasAnyScore ? roundHalfUp(partialWeightedSum, 3) : null,
        af,
        eliminated: eliminationReasons.length > 0,
        eliminationReasons,
        nrWeightedSum,
        warnings: [...new Set(warnings)]
    };
}

/** Uma etapa conta como feita quando já tem argumento e não é só hipótese. */
const isKnown = (stage: PasStageCalcResult) =>
    stage.apEffective !== null && (stage.absent || stage.status === 'realizada');

/**
 * A média de redação que falta para a soma NR1 + 2·NR2 + 3·NR3 chegar a 20 e não eliminar.
 * Sem a redação de uma etapa já feita, não dá para saber.
 */
export function minimumEssay(
    stages: [PasStageCalcResult, PasStageCalcResult, PasStageCalcResult]
): number | null {
    const known = stages.filter(isKnown);
    const weight = stages.reduce((sum, s) => sum + (isKnown(s) ? 0 : s.weight), 0);
    if (weight === 0 || known.some((s) => s.nr === null)) return null;
    const missing = 20 - known.reduce((sum, s) => sum + s.weight * (s.nr ?? 0), 0);
    return missing <= 0 ? null : Math.ceil(roundHalfUp((missing / weight) * 1000, 6)) / 1000;
}

export function solveTargetScenarios(
    knownStages: [PasStageCalcResult, PasStageCalcResult, PasStageCalcResult],
    targetAf: number,
    referenceProgram: PasProgramParameters | undefined,
    language: PasLanguage,
    /** O X de uma prova que a pessoa preencheu. Ele muda a cada prova: sem ele, não se estimam acertos. */
    itemX: number | null = null
): {
    remainingStages: PasStageNumber[];
    uniformApNeeded: number | null;
    alreadyReached: boolean;
    scenarios: TargetScenarioResult[];
} {
    const remaining: PasStageNumber[] = [];
    let knownWeighted = 0;
    let remainingWeights = 0;

    for (const st of knownStages) {
        if (isKnown(st)) {
            knownWeighted += st.weight * (st.apEffective ?? 0);
        } else {
            remaining.push(st.stage);
            remainingWeights += st.weight;
        }
    }

    if (remaining.length === 0 || remainingWeights === 0) {
        return {
            remainingStages: [],
            uniformApNeeded: null,
            alreadyReached: knownWeighted >= targetAf,
            scenarios: []
        };
    }

    const neededWeighted = targetAf - knownWeighted;
    const uniformApNeeded = roundHalfUp(neededWeighted / remainingWeights, 3);
    const alreadyReached = neededWeighted <= 0 && !remaining.includes(3);

    const buildRequirement = (
        stage: PasStageNumber,
        neededAp: number,
        nrOffsetStd: number,
        ebp1OffsetStd: number
    ) => {
        const stParams = referenceProgram?.etapas?.[String(stage)];
        const p1Stats = resolvePart1Stats(stParams, language);
        const p2Stats = stParams?.parte2;
        const nrStats = stParams?.redacao;

        if (!p1Stats || !p2Stats || !nrStats) {
            return {
                stage,
                neededAp,
                assumedEbp1: 0,
                assumedNr: 0,
                neededEbp2: 0,
                netTipoAEquivalent: null,
                feasible: true,
                note: 'Subprograma de referência indisponível para converter AP em escore bruto.'
            };
        }

        const assumedNr = roundHalfUp(
            Math.max(0, Math.min(10, nrStats.media + nrOffsetStd * nrStats.desvio_padrao)),
            2
        );
        const assumedEbp1 = roundHalfUp(
            Math.max(0, Math.min(10, p1Stats.media + ebp1OffsetStd * p1Stats.desvio_padrao)),
            2
        );

        const app1 = standardized(assumedEbp1, p1Stats);
        const apnr = standardized(assumedNr, nrStats);
        const neededApp2 = (neededAp - 0.072 * app1 - 0.1 * apnr) / 0.828;
        const exactEbp2 = roundHalfUp(p2Stats.media + (neededApp2 / 10) * p2Stats.desvio_padrao, 2);
        // O escore da 1ª etapa nunca fica abaixo de zero.
        const neededEbp2 = stage === 1 ? Math.max(0, exactEbp2) : exactEbp2;
        const netTipoAEquivalent = itemX ? Math.ceil(neededEbp2 / itemX) : null;

        let feasible = true;
        let note = 'Meta compatível com a escala oficial da etapa.';
        if (stage === 3 && neededEbp2 <= 0) {
            feasible = false;
            note = 'Atenção: embora o AF aceitasse escore menor, EBP2 <= 0 na 3ª etapa elimina.';
        } else if (assumedEbp1 + neededEbp2 > 100) {
            feasible = false;
            note = 'O escore exigido passa dos 100 pontos da prova.';
        } else if (stage === 1 && exactEbp2 <= 0) {
            note = 'Qualquer escore na Parte 2 já alcança esta divisão da meta.';
        }

        return {
            stage,
            neededAp,
            assumedEbp1,
            assumedNr,
            neededEbp2,
            netTipoAEquivalent,
            feasible,
            note
        };
    };

    const makeSplit = (multipliers: Record<PasStageNumber, number>) => {
        if (remaining.length === 1) {
            return { [remaining[0]]: uniformApNeeded };
        }
        const out: Record<number, number> = {};
        let weightedRatio = 0;
        for (const st of remaining) weightedRatio += PAS_STAGE_WEIGHTS[st] * multipliers[st];
        const scale = weightedRatio !== 0 ? neededWeighted / weightedRatio : 0;
        for (const st of remaining) {
            out[st] = roundHalfUp(scale * multipliers[st], 3);
        }
        return out;
    };

    const conservadorSplit = makeSplit({ 1: 1, 2: 1, 3: 1 });
    const intermediarioSplit = makeSplit({ 1: 0.85, 2: 0.95, 3: 1.05 });
    const otimistaSplit = makeSplit({ 1: 0.7, 2: 0.85, 3: 1.2 });

    const scenarioConfigs: Array<{
        id: TargetScenarioResult['id'];
        label: string;
        description: string;
        split: Record<number, number>;
        nrStd: number;
        p1Std: number;
    }> = [
        {
            id: 'conservador',
            label: 'Conservador (equilibrado)',
            description:
                'Divide a meta de AP de forma uniforme pelas etapas restantes com Parte 1 e Redação na média histórica.',
            split: conservadorSplit,
            nrStd: 0,
            p1Std: 0
        },
        {
            id: 'intermediario',
            label: 'Intermediário',
            description:
                'Concentra um pouco mais de ganho na 3ª etapa (peso 3) considerando Redação e Parte 1 acima da média (+0,5 DP).',
            split: intermediarioSplit,
            nrStd: 0.5,
            p1Std: 0.3
        },
        {
            id: 'otimista',
            label: 'Otimista (foco na 3ª etapa)',
            description:
                'Aproveita peso 3 da 3ª etapa com Redação forte (+1,0 DP) e Parte 1 sólida (+0,6 DP), aliviando a carga de Parte 2.',
            split: otimistaSplit,
            nrStd: 1.0,
            p1Std: 0.6
        }
    ];

    const scenarios: TargetScenarioResult[] = scenarioConfigs.map((cfg) => {
        const reqs: TargetScenarioResult['estimatedRequirements'] = {};
        for (const st of remaining) {
            reqs[st] = buildRequirement(st, cfg.split[st], cfg.nrStd, cfg.p1Std);
        }
        return {
            id: cfg.id,
            label: cfg.label,
            description: cfg.description,
            targetApPerRemainingStage: cfg.split,
            estimatedRequirements: reqs
        };
    });

    return { remainingStages: remaining, uniformApNeeded, alreadyReached, scenarios };
}
