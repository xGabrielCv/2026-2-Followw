import type { Attendance, ReviewInput } from '#/queries/reviews';
import type { components } from '#/queries/schema.gen';

export const ATTENDANCE_OPTIONS: Attendance[] = ['cobra', 'nao_cobra', 'varia'];

export const ATTENDANCE_LABELS: Record<Attendance, string> = {
    cobra: 'Cobra',
    nao_cobra: 'Não cobra',
    varia: 'Varia'
};

export function ratingLabel(rating: number): string {
    if (rating >= 90) return 'excelente';
    if (rating >= 70) return 'boa';
    if (rating >= 40) return 'regular';
    return 'ruim';
}

/** Cor da nota: verde nas boas, amarelo nas regulares, vermelho nas ruins. */
export function ratingTone(rating: number): string {
    if (rating >= 70) return 'text-primary';
    if (rating >= 40) return 'text-warning';
    return 'text-destructive';
}

export const formatRating = (average: number) =>
    average.toLocaleString('pt-BR', { maximumFractionDigits: 0 });

const MONTHS = new Intl.DateTimeFormat('pt-BR', { month: 'short', year: 'numeric' });

/** `2026-11` → `nov. de 2026`. */
export function reviewMonth(month: string): string {
    const [year, number] = month.split('-').map(Number);
    return MONTHS.format(new Date(year ?? 2000, (number ?? 1) - 1, 1));
}

export type CriterionKey = keyof NonNullable<ReviewInput['criteria']>;
export type Retake = NonNullable<ReviewInput['would_retake']>;
export type Modality = NonNullable<ReviewInput['modality']>;
export type AssessmentKind = components['schemas']['AssessmentKind'];
export type ReviewTag = components['schemas']['ReviewTag'];

/** Em "quanto maior, melhor" a escala vai de fraco a excelente; em "carga", de leve a pesada. */
export const CRITERIA_GROUPS: {
    title: string;
    scale: 'quality' | 'load';
    items: [CriterionKey, string][];
}[] = [
    {
        title: 'Aulas',
        scale: 'quality',
        items: [
            ['clarity', 'Clareza das explicações'],
            ['organization', 'Organização das aulas'],
            ['punctuality', 'Pontualidade e cumprimento do plano']
        ]
    },
    {
        title: 'Avaliações',
        scale: 'quality',
        items: [
            ['assessment', 'Clareza dos critérios de avaliação'],
            ['feedback', 'Retorno de provas e trabalhos']
        ]
    },
    {
        title: 'Convivência',
        scale: 'quality',
        items: [
            ['availability', 'Disponibilidade para tirar dúvidas'],
            ['respect', 'Respeito com os alunos']
        ]
    },
    {
        title: 'Esforço',
        scale: 'load',
        items: [
            ['difficulty', 'Dificuldade da matéria com o docente'],
            ['workload', 'Carga de trabalhos e estudo']
        ]
    }
];

export const CRITERIA_LABELS: Record<string, string> = Object.fromEntries(
    CRITERIA_GROUPS.flatMap((group) => group.items)
);

/** Semestre da experiência: só o formato 2026.2 (ano, ponto e 1 ou 2). */
export const SEMESTER_PATTERN = /^20\d{2}\.[12]$/;

/** Deixa digitar só números e o ponto, no máximo 6 caracteres (2026.2). */
export const maskSemester = (value: string) => {
    const digits = value.replace(/\D/g, '').slice(0, 5);
    if (digits.length > 4) return `${digits.slice(0, 4)}.${digits.slice(4)}`;
    return digits.length === 4 && value.includes('.') ? `${digits}.` : digits;
};

export const SCALE_HINT = {
    quality: '1 = fraco · 5 = excelente',
    load: '1 = leve · 5 = pesada'
};

export const RETAKE_OPTIONS: Retake[] = ['sim', 'talvez', 'nao'];
export const RETAKE_LABELS: Record<Retake, string> = {
    sim: 'Sim',
    talvez: 'Talvez',
    nao: 'Não'
};

export const MODALITY_OPTIONS: Modality[] = ['presencial', 'hibrido', 'remoto'];
export const MODALITY_LABELS: Record<Modality, string> = {
    presencial: 'Presencial',
    hibrido: 'Híbrido',
    remoto: 'Remoto'
};

export const ASSESSMENT_LABELS: Record<AssessmentKind, string> = {
    prova: 'Provas',
    lista: 'Listas de exercícios',
    trabalho: 'Trabalhos',
    projeto: 'Projeto',
    seminario: 'Seminário',
    participacao: 'Participação',
    quiz: 'Quizzes'
};
export const ASSESSMENT_OPTIONS: AssessmentKind[] = [
    'prova',
    'lista',
    'trabalho',
    'projeto',
    'seminario',
    'participacao',
    'quiz'
];

export const TAG_LABELS: Record<ReviewTag, string> = {
    aulas_dinamicas: 'Aulas dinâmicas',
    didatica_excelente: 'Ótima didática',
    explica_com_exemplos: 'Explica com exemplos',
    material_completo: 'Material completo',
    boa_com_duvidas: 'Paciente com dúvidas',
    respeita_os_alunos: 'Respeita os alunos',
    flexivel_com_prazos: 'Flexível com prazos',
    prova_justa: 'Prova justa',
    prova_dificil: 'Prova difícil',
    cobra_muita_leitura: 'Muita leitura',
    muitos_trabalhos: 'Muitos trabalhos',
    exige_presenca: 'Exige presença',
    corrige_rapido: 'Corrige rápido',
    atrasa_conteudo: 'Atrasa o conteúdo',
    aula_cansativa: 'Aula cansativa'
};
export const TAG_OPTIONS: ReviewTag[] = [
    'aulas_dinamicas',
    'didatica_excelente',
    'explica_com_exemplos',
    'material_completo',
    'boa_com_duvidas',
    'respeita_os_alunos',
    'flexivel_com_prazos',
    'prova_justa',
    'prova_dificil',
    'cobra_muita_leitura',
    'muitos_trabalhos',
    'exige_presenca',
    'corrige_rapido',
    'atrasa_conteudo',
    'aula_cansativa'
];
/** Marcas que contam contra o docente ficam em outra cor. */
export const NEGATIVE_TAGS: ReadonlySet<ReviewTag> = new Set([
    'prova_dificil',
    'cobra_muita_leitura',
    'muitos_trabalhos',
    'atrasa_conteudo',
    'aula_cansativa'
]);

export const MAX_TAGS = 8;
export const MAX_TIPS = 600;

/** Cor da barra de um critério de 1 a 5; em "carga", mais alto é pior. */
export function criterionTone(average: number, scale: 'quality' | 'load'): string {
    const good = scale === 'load' ? 6 - average : average;
    if (good >= 3.8) return 'bg-primary';
    if (good >= 2.6) return 'bg-warning';
    return 'bg-destructive';
}

export const criterionScale = (key: string): 'quality' | 'load' =>
    key === 'difficulty' || key === 'workload' ? 'load' : 'quality';
