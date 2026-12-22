/** Tipos do Wrapped: a retrospectiva é calculada no navegador, nada daqui vai ao servidor. */

export type Grade = 'SS' | 'MS' | 'MM' | 'MI' | 'II' | 'SR';

export type PersonaKey =
    | 'quase_la'
    | 'majestade_ss'
    | 'foguete'
    | 'multitarefas'
    | 'inabalavel'
    | 'sabado'
    | 'matinal'
    | 'noturna'
    | 'estrategista'
    | 'maratona'
    | 'social'
    | 'constante';

export interface WrappedSubject {
    id: string;
    code: string;
    name: string;
    presences: number;
    absences: number;
    absenceRate: number;
}

export interface WrappedPerson {
    key: string;
    name: string;
    photo: string | null;
    classrooms: number;
    // horas-aula com presença nas turmas em comum
    hours: number;
    subjects: string[];
}

export interface WrappedWeekday {
    weekday: number;
    presences: number;
    absences: number;
}

export interface BadgeView {
    key: string;
    name: string;
    description: string;
    imageUrl: string;
    iconUrl: string;
    color?: string | null;
}

export type WrappedBadge = BadgeView;

/** Emblema resgatado; guardado só neste aparelho. */
export interface OwnedBadge extends BadgeView {
    claimedAt: string;
}

export interface PersonaText {
    title: string;
    description: string;
    criterion: string;
}

export interface Wrapped {
    // resumo das turmas e menções usadas; muda quando um professor lança nota nova
    signature?: string;
    incomplete?: boolean;
    /** Alguma lista de participantes não veio: colegas podem estar faltando. */
    partialMembers?: boolean;
    year: number;
    // identifica o período (ano inteiro ou um semestre) da retrospectiva
    periodKey: string;
    periodLabel: string;
    campusYear: number | null;
    firstName: string;
    photo: string | null;
    course: string | null;
    period: number | null;
    subjects: { count: number; hours: number; semesters: string[] };
    attendance: {
        lessons: number;
        presences: number;
        absences: number;
        hours: number;
        percentage: number;
        morning: number;
        night: number;
        weekdays: WrappedWeekday[];
        toughestWeekdays: number[];
    } | null;
    leastLoved: WrappedSubject[];
    mostLoved: WrappedSubject | null;
    professors: WrappedPerson[];
    classmates: { total: number; top: WrappedPerson[] } | null;
    grades: {
        counts: { grade: Grade; count: number }[];
        total: number;
        best: string[];
        pending: number;
    } | null;
    integralization: number | null;
    courseProgress: { start: number; end: number; hours: number } | null;
    // comparativos só com dado público do curso (nunca com outros alunos)
    comparisons?: {
        pace: { yours: number; standard: number } | null;
        approval: { yours: number; course: number; year: number | null } | null;
        // as mesmas turmas da pessoa: aprovação dela contra a de todos os alunos dessas turmas
        classrooms?: { yours: number; everyone: number; count: number; of: number } | null;
    } | null;
    persona: { key: PersonaKey } & PersonaText;
    unlockedPersonas: Wrapped['persona'][];
    extras: WrappedExtras;
    badges: WrappedBadge[];
    badgeClaimed: boolean;
    claimedBadge?: OwnedBadge;
    // números de entrada, para conferir com o SIGAA (só no aparelho; nada disto vai ao servidor)
    audit?: WrappedAudit;
}

export interface WrappedAuditClassroom {
    code: string;
    name: string;
    semester: string;
    current: boolean;
    status: string | null;
    /** Menção usada nos cartões. */
    grade: Grade | null;
    /** Menção que a lista de turmas trouxe como `grade` (vazia nas turmas ainda atuais). */
    listedGrade: Grade | null;
    /** Menção do relatório de notas, mesmo com a turma ainda atual. */
    reportedGrade: Grade | null;
    lessons: number;
    registered: number;
    notRegistered: number;
    canceled: number;
    students: number;
    /** Aprovação de todos os alunos da turma (estatística pública do SIGAA), em %. */
    cohortApproval: number | null;
    reliableAttendance: boolean;
    incomplete: boolean;
}

export interface WrappedAudit {
    today: string;
    classrooms: WrappedAuditClassroom[];
    publicMetrics: { approvalRate: number | null; year: number | null } | null;
}

/** Dados das cartas extras; calculados sempre, mostrados só com o interruptor ligado no painel. */
export interface WrappedExtras {
    busiestDay: { weekday: number; lessons: number } | null;
    busiestMonth: { month: number; lessons: number } | null;
    streak: { days: number; from: string; to: string } | null;
    campusDays: { days: number } | null;
    hours: { hours: number } | null;
    timeline: { semester: string; subjects: number; hours: number; ss: number }[];
}

export interface WrappedProgress {
    synced: number;
    total: number;
    grades_synced: boolean;
}
