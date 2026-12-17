import type { Classroom } from '#/queries/classrooms';
import type { components } from '#/queries/schema.gen';

import {
    creditedHours,
    curriculumProgress,
    freeRoom,
    integralizationPercent
} from '#/lib/integralization';
import { approvedCodes } from '#/queries/subjects';

type UserProfile = components['schemas']['UserProfile'];

export const MAX_PROFILE_BIO_LENGTH = 1024;

export function truncateProfileBio(text: string) {
    if (text.length <= MAX_PROFILE_BIO_LENGTH) return text;
    return Array.from(text).slice(0, MAX_PROFILE_BIO_LENGTH).join('');
}

const indexFormat = new Intl.NumberFormat('pt-BR', {
    minimumFractionDigits: 0,
    maximumFractionDigits: 3
});

const HOURS_PER_CREDIT = 15;
const creditFormat = new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 1 });

export function creditsLabel(hours: number) {
    const credits = hours / HOURS_PER_CREDIT;
    return `${creditFormat.format(credits)} ${credits === 1 ? 'crédito' : 'créditos'}`;
}

const LOWERCASE_WORDS = new Set(['a', 'as', 'da', 'das', 'de', 'do', 'dos', 'e', 'em', 'o', 'os']);
const ROMAN_NUMERAL = /^[ivx]+$/;
const SPECIAL_WORDS: Record<string, string> = { unb: 'UnB' };
// início de palavra, inclusive após hífen, apóstrofo, parêntese ou barra
const WORD_START = /(^|[-'’(/])(\p{L})/gu;

// o SIGAA devolve nomes e cursos em caixa alta
export function titleCase(text: string) {
    return text
        .toLocaleLowerCase('pt-BR')
        .split(/\s+/)
        .filter(Boolean)
        .map((word, index) => {
            if (word in SPECIAL_WORDS) return SPECIAL_WORDS[word];
            if (index === 0) return capitalize(word);
            if (LOWERCASE_WORDS.has(word)) return word;
            if (ROMAN_NUMERAL.test(word)) return word.toLocaleUpperCase('pt-BR');
            return capitalize(word);
        })
        .join(' ');
}

function capitalize(word: string) {
    return word.replace(
        WORD_START,
        (_, start, letter) => start + letter.toLocaleUpperCase('pt-BR')
    );
}

export interface AcademicIndex {
    label: string;
    description: string;
    value: string;
}

export const formatAcademicIndex = (value: number) => indexFormat.format(value);

export function academicIndexes(user: Pick<UserProfile, 'ira' | 'mp'>): AcademicIndex[] {
    const indexes = [
        { label: 'IRA', description: 'Índice de rendimento acadêmico', value: user.ira },
        { label: 'MP', description: 'Média ponderada', value: user.mp }
    ];
    return indexes.flatMap(({ value, ...index }) =>
        value == null ? [] : [{ ...index, value: formatAcademicIndex(value) }]
    );
}

// o SIGAA nomeia como "CAMPUS: FACULDADE - BRASÍLIA"; fica a sigla e o trecho antes de ":"
export function unitLabel(unit: { code?: string | null; name: string }): string {
    const name = titleCase(
        unit.name
            .split(':')[0]
            .replace(/\s*-\s*BRAS[IÍ]LIA/gi, '')
            .trim()
    );
    return unit.code ? `${unit.code} · ${name}` : name;
}

export { curriculumProgress };

// turmas do semestre atual ainda em curso (sem menção consolidada), uma por disciplina e com carga válida
function currentSubjects(classrooms: readonly Classroom[]) {
    const approved = approvedCodes([...classrooms]);
    const subjects = new Map<string, Classroom['subject'] & { hours: number }>();
    for (const classroom of classrooms) {
        const { subject } = classroom;
        const { hours } = subject;
        if (
            !classroom.current ||
            classroom.grade != null ||
            (classroom.status != null && classroom.status !== 'cursando') ||
            hours == null ||
            !Number.isFinite(hours) ||
            hours <= 0 ||
            // já aprovada: o SIGAA é quem abate essas horas, não somamos de novo
            approved.has(subject.code) ||
            subjects.has(subject.code)
        )
            continue;
        subjects.set(subject.code, { ...subject, hours });
    }
    return [...subjects.values()];
}

export function projectedIntegralization(
    user: Pick<UserProfile, 'integralization' | 'workload'>,
    { mandatory, optional }: ReturnType<typeof projectedCategoryHours>
) {
    const { workload, integralization } = user;
    const progress = curriculumProgress(workload);
    if (
        !workload ||
        !progress?.total ||
        integralization == null ||
        !Number.isFinite(integralization)
    )
        return null;

    const credited = creditedHours(
        workload,
        { mandatory, optional, complementary: 0, free: 0 },
        null
    );
    const added = credited.mandatory + credited.optional;
    return added > 0 ? integralizationPercent(progress, added) : null;
}

/**
 * Horas das disciplinas atuais por tipo na matriz. Módulo livre (eletiva) conta como optativa só até
 * o teto de eletivas da matriz, descontadas as eletivas que o aluno já aprovou (como no SIGAA).
 * Sem o teto conhecido, o módulo livre não entra.
 */
export function projectedCategoryHours(
    classrooms: readonly Classroom[],
    electiveLimit: number | null = null
) {
    const hours = { mandatory: 0, optional: 0 };
    let free = 0;
    for (const subject of currentSubjects(classrooms)) {
        if (subject.kind === 'mandatory' || subject.kind === 'optional')
            hours[subject.kind] += subject.hours;
        else if (subject.kind === 'free') free += subject.hours;
    }
    hours.optional += Math.min(free, freeRoom(classrooms, electiveLimit) ?? 0);
    return hours;
}

const SEMESTER = /^(\d{4})\.([124])$/;
const termIndex = (match: RegExpMatchArray) => Number(match[1]) * 2 + Math.min(2, Number(match[2]));

// semestres letivos desde o ingresso; o de verão (.4) conta como o .2 anterior
export function coursePeriod(entrySemester: string | null, currentSemester?: string) {
    const entry = entrySemester?.match(SEMESTER);
    const current = currentSemester?.match(SEMESTER);
    if (!entry || !current || entry[2] === '4') return null;
    const period = termIndex(current) - termIndex(entry) + 1;
    return period >= 1 ? period : null;
}
