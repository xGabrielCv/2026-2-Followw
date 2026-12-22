/** Regras puras da retrospectiva: turmas, aulas e colegas viram os cartões do Wrapped. */

import { lessonHours } from '#/lib/lesson-marks';
import { parseSchedule } from '#/lib/schedule';

import type { WrappedPeriod } from './period';
import type {
    Grade,
    PersonaKey,
    Wrapped,
    WrappedExtras,
    WrappedPerson,
    WrappedSubject
} from './types';

import { previewPersona } from './personas';

export interface LessonInput {
    occurred_on: string;
    start_time: string | null;
    end_time: string | null;
    status: 'presente' | 'falta' | 'nao_registrada' | 'cancelada';
    absences: number;
    marked: boolean;
}

export interface PersonInput {
    key: string;
    name: string;
    photo: string | null;
}

export interface YearClassroom {
    id: string;
    semester: string;
    code: string;
    name: string;
    hours: number | null;
    professors: PersonInput[];
    grade: Grade | null;
    schedule: string | null;
    lessons: LessonInput[];
    students: PersonInput[];
    /** Aprovação de todos os alunos da turma (gráfico público do SIGAA), em %; sem dado, `null`. */
    cohortApproval?: number | null;
}

export interface BuildInput {
    period: WrappedPeriod;
    today: string;
    registration: string;
    classrooms: YearClassroom[];
    entrySemester: string | null;
    integralization: number | null;
    // aulas previstas pelo calendário; sem elas vale a chamada registrada
    planned?: { morning: number; night: number };
    courseProgress?: Wrapped['courseProgress'];
    comparisons?: Wrapped['comparisons'];
    profile: Pick<Wrapped, 'firstName' | 'photo' | 'course' | 'period'>;
}

const SCHOOL_DAYS = [1, 2, 3, 4, 5, 6];
const SATURDAY = 6;
const MORNING_BEFORE = '08:30';
const NIGHT_FROM = '18:00';
const TOUGHEST_WEEKDAYS_MAX = 2;
const TIME_SLOT_ATTENDANCE_MIN = 60;
const TIME_SLOT_LESSONS_MIN = 20;
const LEAST_LOVED_LIMIT = 3;
const LEAST_LOVED_LESSONS_MIN = 20;
const LEAST_LOVED_ATTENDANCE_MAX = 0.9;
const MOST_LOVED_ATTENDANCE_MIN = 0.9;
const PROFESSORS_LIMIT = 3;
const CLASSMATES_LIMIT = 5;
const MULTITASK_SUBJECTS_MIN = 7;
const MARATHON_HOURS_MIN = 600;
const QUASE_LA_INTEGRALIZATION_MIN = 90;
const SOCIAL_CLASSMATES_MIN = 400;
const GRADE_ORDER: Grade[] = ['SS', 'MS', 'MM', 'MI', 'II', 'SR'];

const registered = (lesson: LessonInput) =>
    lesson.status === 'presente' || lesson.status === 'falta';

/** Horas-aula da aula, como a tela de frequência conta. */
const length = (lesson: LessonInput) =>
    Math.max(lessonHours(lesson.start_time, lesson.end_time), lesson.absences);

const presence = (lesson: LessonInput) =>
    lesson.status === 'presente' ? length(lesson) - lesson.absences : 0;

const absence = (lesson: LessonInput) => (registered(lesson) ? lesson.absences : 0);

const minutes = (time: string) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3, 5));

/** 1 é segunda e 7 é domingo, pela data `AAAA-MM-DD`, sem fuso. */
const weekdayCache = new Map<string, number>();
function isoWeekday(date: string) {
    // o mesmo dia aparece em várias turmas e em várias contas: calcula uma vez só
    const known = weekdayCache.get(date);
    if (known !== undefined) return known;
    const year = Number(date.slice(0, 4));
    const month = Number(date.slice(5, 7));
    const day = Number(date.slice(8, 10));
    const weekday = new Date(Date.UTC(year, month - 1, day)).getUTCDay() || 7;
    weekdayCache.set(date, weekday);
    return weekday;
}

const sum = (values: Iterable<number>) => {
    let total = 0;
    for (const value of values) total += value;
    return total;
};

function subjectAttendance(item: YearClassroom, lessons: LessonInput[]): WrappedSubject {
    const presences = sum(lessons.map(presence));
    const absences = sum(lessons.map(absence));
    const total = presences + absences;
    return {
        id: item.id,
        code: item.code,
        name: item.name,
        presences,
        absences,
        absenceRate: total ? absences / total : 0
    };
}

export function attendanceOf(lessons: LessonInput[]) {
    const perWeekday = new Map(
        SCHOOL_DAYS.map((weekday) => [weekday, { weekday, presences: 0, absences: 0 }])
    );
    let count = 0;
    let morningLessons = 0;
    let nightLessons = 0;
    let morningPresent = 0;
    let nightPresent = 0;
    let presences = 0;
    let absences = 0;
    let spent = 0;
    for (const lesson of lessons) {
        if (!registered(lesson)) continue;
        count += 1;
        const present = presence(lesson);
        presences += present;
        absences += lesson.absences;
        const day = perWeekday.get(isoWeekday(lesson.occurred_on));
        if (day) {
            day.presences += present;
            day.absences += lesson.absences;
        }
        const start = lesson.start_time;
        if (!start) continue;
        if (start < MORNING_BEFORE) {
            morningLessons += 1;
            if (present > 0) morningPresent += 1;
        } else if (start >= NIGHT_FROM) {
            nightLessons += 1;
            if (present > 0) nightPresent += 1;
        }
        if (present > 0 && lesson.end_time) spent += minutes(lesson.end_time) - minutes(start);
    }
    if (!count) return null;
    const weekdays = [...perWeekday.values()];
    const most = Math.max(0, ...weekdays.map((day) => day.absences));
    const toughest = weekdays.filter((day) => most && day.absences === most).map((d) => d.weekday);
    const total = presences + absences;
    return {
        summary: {
            lessons: count,
            presences,
            absences,
            hours: Math.round(spent / 60),
            percentage: total ? Math.round((100 * presences) / total) : 0,
            morning: morningLessons,
            night: nightLessons,
            weekdays,
            toughestWeekdays: toughest.length <= TOUGHEST_WEEKDAYS_MAX ? toughest : []
        },
        morningPresent,
        morningLessons,
        nightPresent,
        nightLessons
    };
}

const reachesSlot = (present: number, lessons: number) =>
    lessons >= TIME_SLOT_LESSONS_MIN && present * 100 >= lessons * TIME_SLOT_ATTENDANCE_MIN;

function rank(
    entries: { item: YearClassroom; person: PersonInput }[],
    presences: Map<string, number>
): WrappedPerson[] {
    const people = new Map<string, WrappedPerson>();
    for (const { item, person } of entries) {
        const current = people.get(person.key) ?? {
            key: person.key,
            name: person.name,
            photo: null,
            classrooms: 0,
            hours: 0,
            subjects: []
        };
        current.photo = current.photo ?? person.photo;
        current.classrooms += 1;
        current.hours += presences.get(item.id) ?? 0;
        if (!current.subjects.includes(item.name)) current.subjects.push(item.name);
        people.set(person.key, current);
    }
    return [...people.values()];
}

function gradesOf(classrooms: YearClassroom[]): Wrapped['grades'] {
    const graded = classrooms.filter((item) => item.grade !== null);
    if (!graded.length) return null;
    const counts = GRADE_ORDER.map((grade) => ({
        grade,
        count: graded.filter((item) => item.grade === grade).length
    })).filter((entry) => entry.count > 0);
    const top = counts[0]?.grade;
    return {
        counts,
        total: graded.length,
        best: graded.filter((item) => item.grade === top).map((item) => item.name),
        pending: classrooms.length - graded.length
    };
}

function campusYear(year: number, entrySemester: string | null) {
    if (!entrySemester || !/^\d{4}/.test(entrySemester)) return null;
    const value = year - Number(entrySemester.slice(0, 4)) + 1;
    return value >= 1 ? value : null;
}

function maxSubjectsInSemester(classrooms: YearClassroom[]) {
    const bySemester = new Map<string, Set<string>>();
    for (const item of classrooms) {
        bySemester.set(item.semester, (bySemester.get(item.semester) ?? new Set()).add(item.code));
    }
    return Math.max(0, ...[...bySemester.values()].map((codes) => codes.size));
}

/** As personalidades desbloqueadas, das mais raras para as mais comuns. */
function unlockedPersonas(input: {
    attendance: ReturnType<typeof attendanceOf>;
    grades: Wrapped['grades'];
    integralization: number | null;
    progress: Wrapped['courseProgress'];
    semesterSubjects: number;
    hasSaturday: boolean;
    classmates: number;
    hours: number;
}): PersonaKey[] {
    const stats = input.attendance?.summary;
    const ss = input.grades?.counts.find((entry) => entry.grade === 'SS')?.count ?? 0;
    const rules: [PersonaKey, boolean][] = [
        ['majestade_ss', !!input.grades && input.grades.total > 0 && ss / input.grades.total > 0.6],
        [
            'foguete',
            !!input.progress &&
                Math.round((input.progress.end - input.progress.start) * 10) / 10 >= 20
        ],
        ['multitarefas', input.semesterSubjects >= MULTITASK_SUBJECTS_MIN],
        ['inabalavel', !!stats && stats.percentage >= 95],
        ['sabado', input.hasSaturday],
        [
            'quase_la',
            input.integralization !== null && input.integralization >= QUASE_LA_INTEGRALIZATION_MIN
        ],
        [
            'matinal',
            !!input.attendance &&
                reachesSlot(input.attendance.morningPresent, input.attendance.morningLessons)
        ],
        [
            'noturna',
            !!input.attendance &&
                reachesSlot(input.attendance.nightPresent, input.attendance.nightLessons)
        ],
        ['estrategista', !!stats && stats.percentage <= 80],
        ['maratona', input.hours >= MARATHON_HOURS_MIN],
        ['social', input.classmates >= SOCIAL_CLASSMATES_MIN]
    ];
    const unlocked = rules.filter(([, matches]) => matches).map(([key]) => key);
    return unlocked.length ? unlocked : ['constante'];
}

// Professor que não lança a chamada deixa a turma cheia de aulas "não registradas": só entram nas
// cartas extras as turmas em que pelo menos esta parte das aulas já ocorridas tem chamada.
const COVERAGE_MIN = 0.6;
const COVERAGE_LESSONS_MIN = 8;

/** A chamada da turma é completa o bastante para virar número de carta? */
export function hasReliableAttendance(lessons: readonly LessonInput[]) {
    const registeredCount = lessons.filter(registered).length;
    const missing = lessons.filter((lesson) => lesson.status === 'nao_registrada').length;
    const total = registeredCount + missing;
    return registeredCount >= COVERAGE_LESSONS_MIN && registeredCount / total >= COVERAGE_MIN;
}

const MIN_EXTRA_LESSONS = 10;
const MIN_STREAK_DAYS = 5;

function mostFrequent(counts: Map<number, number>) {
    let best: [number, number] | undefined;
    for (const entry of counts) {
        if (!best || entry[1] > best[1] || (entry[1] === best[1] && entry[0] < best[0])) {
            best = entry;
        }
    }
    return best;
}

/** Dados das cartas extras: dia e mês mais cheios, maior sequência sem faltas e semestre a semestre. */
function extrasOf(own: YearClassroom[], counted: LessonInput[]): WrappedExtras {
    const done = counted.filter(registered);
    const byWeekday = new Map<number, number>();
    const byMonth = new Map<number, number>();
    const days = new Map<string, boolean>();
    for (const lesson of done) {
        const weekday = isoWeekday(lesson.occurred_on);
        byWeekday.set(weekday, (byWeekday.get(weekday) ?? 0) + 1);
        const month = Number(lesson.occurred_on.slice(5, 7));
        byMonth.set(month, (byMonth.get(month) ?? 0) + 1);
        // falta parcial numa aula "presente" também quebra a sequência
        days.set(
            lesson.occurred_on,
            (days.get(lesson.occurred_on) ?? false) ||
                lesson.status === 'falta' ||
                absence(lesson) > 0
        );
    }
    const [weekday, weekdayLessons] = mostFrequent(byWeekday) ?? [0, 0];
    const [month, monthLessons] = mostFrequent(byMonth) ?? [0, 0];
    const presentDays = new Set(done.filter((l) => presence(l) > 0).map((l) => l.occurred_on));
    const attendedHours = sum(done.map(presence));
    let best: { days: number; from: string; to: string } | null = null;
    let run: string[] = [];
    const close = () => {
        const first = run[0];
        const last = run.at(-1);
        if (first && last && (!best || run.length > best.days)) {
            best = { days: run.length, from: first, to: last };
        }
        run = [];
    };
    for (const [date, missed] of [...days].toSorted((a, b) => a[0].localeCompare(b[0]))) {
        if (missed) close();
        else run.push(date);
    }
    close();
    const semesters = [...new Set(own.map((item) => item.semester))].toSorted();
    return {
        busiestDay:
            weekdayLessons >= MIN_EXTRA_LESSONS ? { weekday, lessons: weekdayLessons } : null,
        busiestMonth: monthLessons >= MIN_EXTRA_LESSONS ? { month, lessons: monthLessons } : null,
        streak: best && (best as { days: number }).days >= MIN_STREAK_DAYS ? best : null,
        campusDays: presentDays.size >= MIN_STREAK_DAYS ? { days: presentDays.size } : null,
        hours: attendedHours >= MIN_EXTRA_LESSONS ? { hours: attendedHours } : null,
        timeline:
            semesters.length > 1
                ? semesters.map((semester) => {
                      const turmas = own.filter((item) => item.semester === semester);
                      return {
                          semester,
                          subjects: new Set(turmas.map((item) => item.code)).size,
                          hours: sum(turmas.map((item) => item.hours ?? 0)),
                          ss: turmas.filter((item) => item.grade === 'SS').length
                      };
                  })
                : []
    };
}

export function buildWrapped(input: BuildInput): Wrapped {
    const { period, today, registration } = input;
    const own = input.classrooms
        .filter((item) => period.semesters.includes(item.semester))
        .toSorted(
            (a, b) =>
                a.semester.localeCompare(b.semester) ||
                a.name.localeCompare(b.name) ||
                a.code.localeCompare(b.code) ||
                a.id.localeCompare(b.id)
        );
    // só vale a chamada do SIGAA até hoje: as marcações do aluno ficam de fora
    const lessons = new Map(
        own.map((item) => [
            item.id,
            item.lessons.filter((lesson) => lesson.occurred_on <= today && !lesson.marked)
        ])
    );
    const perSubject = own
        .filter((item) => item.lessons.length)
        .map((item) => subjectAttendance(item, lessons.get(item.id) ?? []));
    const presences = new Map(perSubject.map((entry) => [entry.id, entry.presences]));
    const registeredCount = new Map(
        own.map((item) => [item.id, (lessons.get(item.id) ?? []).filter(registered).length])
    );

    const leastLoved = perSubject
        .filter(
            (entry) =>
                (registeredCount.get(entry.id) ?? 0) >= LEAST_LOVED_LESSONS_MIN &&
                1 - entry.absenceRate < LEAST_LOVED_ATTENDANCE_MAX
        )
        .toSorted((a, b) => b.absenceRate - a.absenceRate || b.absences - a.absences)
        .slice(0, LEAST_LOVED_LIMIT);
    const mostLoved =
        perSubject
            .filter(
                (entry) => entry.presences && 1 - entry.absenceRate >= MOST_LOVED_ATTENDANCE_MIN
            )
            .toSorted((a, b) => a.absenceRate - b.absenceRate || b.presences - a.presences)[0] ??
        null;

    const attendance = attendanceOf(own.flatMap((item) => lessons.get(item.id) ?? []));
    const subjects = {
        count: new Set(own.map((item) => item.code)).size,
        hours: sum(own.map((item) => item.hours ?? 0)),
        semesters: [...new Set(own.map((item) => item.semester))].toSorted()
    };
    const people = rank(
        own.flatMap((item) => {
            const entries: { item: YearClassroom; person: PersonInput }[] = [];
            for (const person of item.students) {
                if (person.key !== registration) entries.push({ item, person });
            }
            return entries;
        }),
        presences
    ).toSorted((a, b) => b.classrooms - a.classrooms || a.name.localeCompare(b.name));
    const classmates = people.length
        ? { total: people.length, top: people.slice(0, CLASSMATES_LIMIT) }
        : null;
    const professors = rank(
        own.flatMap((item) => item.professors.map((person) => ({ item, person }))),
        presences
    )
        .toSorted(
            (a, b) =>
                b.classrooms - a.classrooms || b.hours - a.hours || a.name.localeCompare(b.name)
        )
        .slice(0, PROFESSORS_LIMIT);
    const grades = gradesOf(own);
    const keys = unlockedPersonas({
        attendance,
        grades,
        integralization: own.length ? input.integralization : null,
        progress: input.courseProgress ?? null,
        semesterSubjects: maxSubjectsInSemester(own),
        hasSaturday: own.some((item) =>
            parseSchedule(item.schedule).some((time) => time.weekday === SATURDAY)
        ),
        classmates: classmates?.total ?? 0,
        hours: subjects.hours
    });
    const unlocked = keys.map(previewPersona);
    return {
        year: period.year,
        periodKey: period.key,
        periodLabel: period.label,
        campusYear: campusYear(period.year, input.entrySemester),
        ...input.profile,
        subjects,
        attendance: attendance
            ? {
                  ...attendance.summary,
                  morning: input.planned?.morning ?? attendance.summary.morning,
                  night: input.planned?.night ?? attendance.summary.night
              }
            : null,
        leastLoved,
        mostLoved,
        professors,
        classmates,
        grades,
        integralization: input.integralization,
        courseProgress: input.courseProgress ?? null,
        comparisons: input.comparisons ?? null,
        persona: unlocked[0] ?? previewPersona('constante'),
        unlockedPersonas: unlocked,
        extras: extrasOf(
            own,
            own.flatMap((item) => {
                const list = lessons.get(item.id) ?? [];
                return hasReliableAttendance(list) ? list : [];
            })
        ),
        badges: [],
        badgeClaimed: false
    };
}
