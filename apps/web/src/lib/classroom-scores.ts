import { accountStore } from '#/lib/local-storage';

// Notas que o aluno anota para saber quanto falta em cada turma. O SIGAA só entrega a menção final:
// é uma conta dele, que fica neste navegador e nunca vai para o servidor.
export interface ScoreItem {
    id: string;
    name: string;
    weight: number;
    // nota de 0 a 10; nula enquanto a avaliação não saiu
    score: number | null;
}

// turma -> avaliações
export type ClassroomScores = Record<string, ScoreItem[]>;

export const MAX_SCORE = 10;
export const MAX_WEIGHT = 100;
export const MAX_SCORE_ITEMS = 20;
export const MAX_SCORE_NAME = 60;
// bem mais que uma graduação inteira: só para o armazenamento não crescer sem fim
const MAX_CLASSROOMS = 150;

const EMPTY: ClassroomScores = {};

export const scoresStore = (registration: string) =>
    accountStore<ClassroomScores>(`classroom-scores:${registration}`, EMPTY);

const inRange = (value: unknown, min: number, max: number): value is number =>
    typeof value === 'number' && Number.isFinite(value) && value >= min && value <= max;

function validItem(item: unknown): item is ScoreItem {
    if (typeof item !== 'object' || item === null) return false;
    const { id, name, weight, score } = item as Partial<Record<keyof ScoreItem, unknown>>;
    return (
        typeof id === 'string' &&
        id.length <= 64 &&
        typeof name === 'string' &&
        name.length <= MAX_SCORE_NAME &&
        inRange(weight, 0, MAX_WEIGHT) &&
        weight > 0 &&
        (score === null || inRange(score, 0, MAX_SCORE))
    );
}

export function validScores(value: unknown): value is ClassroomScores {
    if (typeof value !== 'object' || value === null || Array.isArray(value)) return false;
    const classrooms = Object.values(value);
    return (
        classrooms.length <= MAX_CLASSROOMS &&
        classrooms.every(
            (items) =>
                Array.isArray(items) && items.length <= MAX_SCORE_ITEMS && items.every(validItem)
        )
    );
}

/** Grava as avaliações de uma turma; sem nenhuma, a turma sai da lista. */
export function setScores(
    all: ClassroomScores,
    classroomId: string,
    items: ScoreItem[]
): ClassroomScores {
    const { [classroomId]: _previous, ...others } = all;
    if (items.length === 0) return others;
    const kept = Object.entries(others).slice(-(MAX_CLASSROOMS - 1));
    return { ...Object.fromEntries(kept), [classroomId]: items.slice(0, MAX_SCORE_ITEMS) };
}

/** Os nomes das avaliações do plano de ensino, sem repetir nem trazer item sem descrição. */
export function plannedAssessments(
    assessments: readonly { description: string | null }[] | undefined
): string[] {
    const names = (assessments ?? []).map(({ description }) =>
        (description ?? '').trim().slice(0, MAX_SCORE_NAME)
    );
    return [...new Set(names.filter(Boolean))].slice(0, MAX_SCORE_ITEMS);
}

/** Equivalência numérica das menções: Regimento Geral da UnB, art. 122. */
const MENTIONS = [
    { mention: 'SS', from: 9 },
    { mention: 'MS', from: 7 },
    { mention: 'MM', from: 5 },
    { mention: 'MI', from: 3 }
] as const;
// a soma de frações não fecha exata em ponto flutuante: 4,999999999 é 5
const TINY = 1e-9;

export function mentionFor(average: number): string {
    const found = MENTIONS.find(({ from }) => average >= from - TINY);
    if (found) return found.mention;
    return average > TINY ? 'II' : 'SR';
}

export type Need =
    | { mention: string; status: 'garantida' | 'impossivel' }
    | { mention: string; status: 'precisa'; score: number };

export interface ScoreSummary {
    /** Média do que já tem nota; nula sem nenhuma. */
    average: number | null;
    /** Todas as avaliações já têm nota: a média é a final. */
    complete: boolean;
    /** O que é preciso tirar, em média, no que falta para cada menção que aprova. */
    needs: Need[];
}

export function scoreSummary(items: ScoreItem[]): ScoreSummary {
    let earned = 0;
    let graded = 0;
    let total = 0;
    for (const { weight, score } of items) {
        total += weight;
        if (score === null) continue;
        earned += weight * score;
        graded += weight;
    }
    const left = total - graded;
    const complete = items.length > 0 && items.every(({ score }) => score !== null);
    const needs = complete
        ? []
        : MENTIONS.filter(({ mention }) => mention !== 'MI').map(({ mention, from }): Need => {
              const score = (from * total - earned) / left;
              if (score <= TINY) return { mention, status: 'garantida' };
              if (score > MAX_SCORE + TINY) return { mention, status: 'impossivel' };
              // para cima: 4,625 arredondado para 4,62 não chegaria lá
              return { mention, status: 'precisa', score: Math.ceil(score * 100 - TINY) / 100 };
          });
    return {
        average: graded > 0 ? earned / graded : null,
        complete,
        needs: items.length > 0 ? needs : []
    };
}

/** Duas casas, sem arredondar para cima: 4,996 não aparece como 5,00 com menção MI. */
export const formatScore = (value: number) =>
    (Math.floor(value * 100 + 1e-6) / 100).toLocaleString('pt-BR', {
        minimumFractionDigits: 2,
        maximumFractionDigits: 2
    });
