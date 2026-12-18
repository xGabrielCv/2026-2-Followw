import type { SemesterCalendar } from '#/calendar';

export type SemesterPhaseId = 'matricula' | 'inicio' | 'meio' | 'fim' | 'recesso';

export interface SemesterPhase {
    id: SemesterPhaseId;
    label: string;
    /** chaves de cartões do Mural, do mais para o menos relevante */
    cards: readonly string[];
}

const PHASES: Record<SemesterPhaseId, SemesterPhase> = {
    matricula: {
        id: 'matricula',
        label: 'Período de matrícula',
        cards: [
            'unb_calendario',
            'unb_matricula',
            'unb_sigaa',
            'unb_turmas_publicas',
            'unb_confirmacao_curso',
            'unb_calouros',
            'unb_formas_ingresso',
            'unb_curriculos'
        ]
    },
    inicio: {
        id: 'inicio',
        label: 'Início do semestre',
        cards: [
            'unb_calouros',
            'unb_confirmacao_curso',
            'unb_identidade',
            'unb_matricula',
            'unb_calendario',
            'unb_ru_unidades',
            'unb_passe',
            'unb_auxilios',
            'unb_mapas'
        ]
    },
    meio: {
        id: 'meio',
        label: 'Meio do semestre',
        cards: [
            'unb_trancamento',
            'unb_auxilios',
            'unb_monitoria',
            'unb_proic',
            'unb_estagio',
            'unb_intercambio',
            'unb_biblioteca'
        ]
    },
    fim: {
        id: 'fim',
        label: 'Fim do semestre',
        cards: [
            'unb_calendario',
            'unb_trancamento',
            'unb_tcc',
            'unb_aproveitamento',
            'unb_estagio_documentos',
            'unb_enade',
            'unb_diplomas'
        ]
    },
    recesso: {
        id: 'recesso',
        label: 'Entre semestres',
        cards: [
            'unb_calendario',
            'unb_matricula',
            'unb_proic',
            'unb_intercambio',
            'unb_idiomas',
            'unb_mobilidade_nacional',
            'unb_estagio'
        ]
    }
};

const DAY = 86_400_000;
const days = (from: string, to: string) =>
    Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / DAY);

/** Fase do semestre em `today` (AAAA-MM-DD), a partir do calendário acadêmico; indefinida sem dados. */
export function currentSemesterPhase(
    today: string,
    allSemesters: SemesterCalendar[]
): SemesterPhase | undefined {
    // períodos de verão e afins não mudam o que o Mural deve destacar
    const semesters = allSemesters.filter(({ semester }) => /\.[12]$/.test(semester));
    // a matrícula é uma janela só, do primeiro ao último dia das etapas: os dias entre uma
    // etapa e outra (fim de semana, por exemplo) continuam sendo de matrícula
    const inEnrollment = semesters.some((semester) => {
        const stages = semester.events.filter((event) => event.category === 'enrollment');
        if (stages.length === 0) return false;
        const start = stages.map((event) => event.start_date).toSorted()[0]!;
        const end = stages
            .map((event) => event.end_date)
            .toSorted()
            .at(-1)!;
        return start <= today && today <= end;
    });
    if (inEnrollment) return PHASES.matricula;

    const running = semesters.find(({ classes }) => classes.start <= today && today <= classes.end);
    if (running) {
        const total = Math.max(1, days(running.classes.start, running.classes.end) + 1);
        const elapsed = days(running.classes.start, today) + 1;
        const share = elapsed / total;
        if (share < 0.2) return PHASES.inicio;
        if (share < 0.65) return PHASES.meio;
        return PHASES.fim;
    }
    if (semesters.length === 0) return undefined;
    return PHASES.recesso;
}

/** Coloca primeiro, na ordem da fase, só os cartões que existem; o resto mantém a ordem. */
export function prioritizeByPhase<T extends string>(keys: T[], phase: SemesterPhase): T[] {
    const present = new Set<string>(keys);
    const first = phase.cards.filter((key): key is T => present.has(key));
    const firstSet = new Set<string>(first);
    return [...first, ...keys.filter((key) => !firstSet.has(key))];
}
