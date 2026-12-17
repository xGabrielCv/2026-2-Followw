import type { components } from '#/queries/schema.gen';

export type EquivalenceMap = components['schemas']['EquivalenceMap'];
export type EquivalenceSubject = components['schemas']['EquivalenceSubject'];
export type EquivalenceCourse = components['schemas']['EquivalenceCourse'];

export interface Credit {
    code: string;
    /** `igual`: a própria matéria que você fez. `direta`: outra matéria que cita as que você fez.
     * `inversa`: a que você fez cita a outra, mas o cadastro não volta. */
    kind: 'igual' | 'direta' | 'inversa';
    /** as matérias suas que dão origem a este crédito */
    from: string[];
    /** 0 para a própria matéria; 1 para equivalência direta; 2 ou mais passa por outra equivalência */
    depth: number;
    /** vale só na matriz do curso em que aparece */
    onlyHere?: boolean;
}

/**
 * O que o seu histórico vale em outras matérias, só pelo cadastro público de equivalências.
 * Uma equivalência é `(A E B) OU C`: a matéria vale quando você tem um dos grupos inteiros. Com
 * `maxDepth` maior que 1, o que acabou de valer entra na conta (equivalência de equivalência).
 */
export function buildCredits(
    subjects: readonly EquivalenceSubject[],
    completed: Iterable<string>,
    maxDepth = 3
): Map<string, Credit> {
    const have = new Map<string, Credit>();
    for (const code of completed) have.set(code, { code, kind: 'igual', from: [code], depth: 0 });
    const withGroups = subjects.filter((subject) => subject.equivalences.length > 0);

    for (let depth = 1; depth <= maxDepth; depth++) {
        const found: Credit[] = [];
        for (const subject of withGroups) {
            if (have.has(subject.code)) continue;
            const group = subject.equivalences.find((codes) =>
                codes.every((code) => have.has(code))
            );
            if (!group) continue;
            const from = [...new Set(group.flatMap((code) => have.get(code)?.from ?? [code]))];
            found.push({ code: subject.code, kind: 'direta', from, depth });
        }
        if (found.length === 0) break;
        for (const credit of found) have.set(credit.code, credit);
    }

    // O cadastro às vezes só existe num sentido: a que você fez cita a outra, e a outra não cita de volta.
    const byCode = new Map(subjects.map((subject) => [subject.code, subject]));
    for (const code of completed) {
        for (const group of byCode.get(code)?.equivalences ?? []) {
            if (group.length !== 1) continue;
            const [other] = group;
            if (!other || have.has(other)) continue;
            have.set(other, { code: other, kind: 'inversa', from: [code], depth: 1 });
        }
    }
    return have;
}

export interface CourseMatch {
    course: EquivalenceCourse;
    credits: Array<{ subject: EquivalenceSubject; credit: Credit }>;
    hours: number;
    /** obrigatórias da matriz do curso; as optativas somadas não são carga a cumprir */
    total: { subjects: number; hours: number };
    /** fração das horas obrigatórias que o histórico cobre (0 a 1) */
    share: number;
}

/** O crédito que só existe pela equivalência específica da matriz do curso. */
export function courseCredit(
    subject: EquivalenceSubject,
    course: number,
    credits: ReadonlyMap<string, Credit>
): Credit | undefined {
    const group = subject.only_in?.[course]?.find((codes) =>
        codes.every((code) => credits.has(code))
    );
    if (!group) return undefined;
    const sources = group.flatMap((code) => credits.get(code) ?? []);
    return {
        code: subject.code,
        kind: 'direta',
        from: [...new Set(sources.flatMap((source) => source.from))],
        depth: 1 + Math.max(0, ...sources.map((source) => source.depth)),
        onlyHere: true
    };
}

/** Para cada curso, as matérias da matriz que o seu histórico já cobre. */
export function matchCourses(
    graph: EquivalenceMap,
    credits: ReadonlyMap<string, Credit>
): CourseMatch[] {
    const courses = new Map(graph.courses.map((course) => [course.id, course]));
    const totals = new Map<number, { subjects: number; hours: number }>();
    for (const subject of graph.subjects)
        for (const id of subject.required_in ?? []) {
            const total = totals.get(id) ?? { subjects: 0, hours: 0 };
            total.subjects += 1;
            total.hours += subject.hours ?? 0;
            totals.set(id, total);
        }
    const matches = new Map<number, CourseMatch>();
    for (const subject of graph.subjects) {
        const general = credits.get(subject.code);
        for (const id of subject.courses) {
            const course = courses.get(id);
            const credit = general ?? courseCredit(subject, id, credits);
            if (!course || !credit) continue;
            const entry = matches.get(id) ?? {
                course,
                credits: [],
                hours: 0,
                total: totals.get(id) ?? { subjects: 0, hours: 0 },
                share: 0
            };
            entry.credits.push({ subject, credit });
            entry.hours += subject.hours ?? 0;
            matches.set(id, entry);
        }
    }
    for (const entry of matches.values()) {
        const covered = entry.credits
            .filter(({ subject }) => subject.required_in?.includes(entry.course.id))
            .reduce((sum, { subject }) => sum + (subject.hours ?? 0), 0);
        entry.share = entry.total.hours > 0 ? Math.min(1, covered / entry.total.hours) : 0;
    }
    return [...matches.values()].toSorted(
        (a, b) => b.hours - a.hours || a.course.name.localeCompare(b.course.name)
    );
}

/** As suas matérias que valem em outra: o que cada uma que você fez rende. */
export function bySubject(
    graph: EquivalenceMap,
    credits: ReadonlyMap<string, Credit>,
    completed: readonly string[]
) {
    const byCode = new Map(graph.subjects.map((subject) => [subject.code, subject]));
    return completed.flatMap((code) => {
        const mine = byCode.get(code);
        if (!mine) return [];
        const rendered = [...credits.values()]
            .filter((credit) => credit.code !== code && credit.from.includes(code))
            .flatMap((credit) => {
                const subject = byCode.get(credit.code);
                return subject ? [{ subject, credit }] : [];
            })
            .toSorted(
                (a, b) =>
                    a.credit.depth - b.credit.depth || a.subject.code.localeCompare(b.subject.code)
            );
        const courses = new Set(mine.courses);
        for (const item of rendered) for (const id of item.subject.courses) courses.add(id);
        return [{ subject: mine, rendered, courses: [...courses] }];
    });
}
