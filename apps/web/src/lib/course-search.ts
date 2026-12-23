import type { PublicCourse } from '#/queries/courses';
import type { CourseIndicatorSummary } from '#/queries/indicators';

export function normalizeSearchText(value: string): string {
    return value
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, ' ')
        .trim();
}

const TOKEN_ALIASES: Record<string, string[]> = {
    adm: ['administracao'],
    arq: ['arquitetura', 'urbanismo'],
    bcc: ['ciencia da computacao'],
    bio: ['biologia', 'ciencias biologicas'],
    biot: ['biotecnologia'],
    cc: ['ciencia da computacao'],
    cic: ['ciencia da computacao', 'computacao'],
    comp: ['computacao'],
    dir: ['direito'],
    ec: ['engenharia de computacao'],
    eco: ['ciencias economicas', 'economia'],
    ed: ['educacao'],
    ef: ['educacao fisica'],
    enf: ['enfermagem'],
    eng: ['engenharia'],
    es: ['engenharia de software'],
    est: ['estatistica'],
    farm: ['farmacia'],
    fce: ['ceilandia'],
    fcte: ['gama', 'fcte'],
    fga: ['gama', 'fcte'],
    fis: ['fisica'],
    fisio: ['fisioterapia'],
    fono: ['fonoaudiologia'],
    fup: ['planaltina'],
    geo: ['geografia', 'geologia'],
    hist: ['historia'],
    ia: ['inteligencia artificial'],
    let: ['letras'],
    lic: ['licenciatura'],
    mat: ['matematica'],
    med: ['medicina'],
    nut: ['nutricao'],
    odont: ['odontologia'],
    ped: ['pedagogia'],
    psi: ['psicologia'],
    quim: ['quimica'],
    ri: ['relacoes internacionais'],
    soft: ['software'],
    ss: ['servico social'],
    to: ['terapia ocupacional'],
    vet: ['medicina veterinaria', 'veterinaria'],
    not: ['noturno'],
    diu: ['diurno'],
    ead: ['distancia']
};

export function editDistanceWithin(a: string, b: string, maxDist: number): number {
    if (Math.abs(a.length - b.length) > maxDist) return maxDist + 1;
    if (a === b) return 0;
    const prev = Array.from({ length: b.length + 1 }, (_, i) => i);
    for (let i = 1; i <= a.length; i++) {
        const curr = [i];
        let rowMin = curr[0];
        for (let j = 1; j <= b.length; j++) {
            const cost = a[i - 1] === b[j - 1] ? 0 : 1;
            const val = Math.min(curr[j - 1] + 1, prev[j] + 1, prev[j - 1] + cost);
            curr.push(val);
            if (val < rowMin) rowMin = val;
        }
        if (rowMin > maxDist) return maxDist + 1;
        for (let j = 0; j < curr.length; j++) prev[j] = curr[j];
    }
    return prev[b.length];
}

export function courseCampusLabel(course: PublicCourse): string {
    const code = normalizeSearchText(course.unit.code || '');
    const uname = normalizeSearchText(course.unit.name || '');
    if (code === 'fcte' || code === 'fga' || uname.includes('gama')) return 'Gama (FCTE)';
    if (code === 'fce' || uname.includes('ceilandia')) return 'Ceilândia (FCE)';
    if (code === 'fup' || uname.includes('planaltina')) return 'Planaltina (FUP)';
    if (uname.includes('distancia') || code === 'cead') return 'A Distância';
    return 'Darcy Ribeiro';
}

/** Campus com a sigla da unidade, sem repetir quando o nome do campus já a traz. */
export function courseCampusAndUnit(course: PublicCourse): string {
    const campus = courseCampusLabel(course);
    const code = course.unit.code;
    return !code || campus.includes(`(${code})`) ? campus : `${campus} (${code})`;
}

export function courseSearchableText(course: PublicCourse): string {
    return normalizeSearchText(
        `${course.name} ${course.degree} ${course.shift ?? ''} ${course.unit.code ?? ''} ${course.unit.name ?? ''} ${courseCampusLabel(course)}`
    );
}

export function scoreCourseMatch(course: PublicCourse, rawQuery: string): number {
    const query = normalizeSearchText(rawQuery);
    if (!query) return 1;

    const normName = normalizeSearchText(course.name);
    const fullText = courseSearchableText(course);
    const nameWords = normName.split(' ').filter(Boolean);
    const fullWords = fullText.split(' ').filter(Boolean);

    if (normName === query) return 1000;
    if (normName.startsWith(query)) return 850;
    if (fullText.includes(query)) {
        return normName.includes(query) ? 720 : 620;
    }

    const queryTokens = query.split(' ').filter(Boolean);
    let score = 0;
    for (const token of queryTokens) {
        if (nameWords.some((w) => w.startsWith(token))) {
            score += 180;
            continue;
        }
        if (fullWords.some((w) => w.startsWith(token))) {
            score += 130;
            continue;
        }
        if (normName.includes(token) || fullText.includes(token)) {
            score += 95;
            continue;
        }
        const aliases = TOKEN_ALIASES[token] ?? [];
        if (aliases.some((alias) => fullText.includes(alias))) {
            score += 110;
            continue;
        }
        const maxDist = token.length >= 7 ? 2 : token.length >= 4 ? 1 : 0;
        if (
            maxDist > 0 &&
            fullWords.some((w) => w.length >= 3 && editDistanceWithin(token, w, maxDist) <= maxDist)
        ) {
            score += 65;
            continue;
        }
        return -1;
    }
    return score;
}

export function searchCourses(
    courses: PublicCourse[],
    query: string,
    indicatorsMap?: Record<string, CourseIndicatorSummary>
): PublicCourse[] {
    const cleaned = normalizeSearchText(query);
    if (!cleaned) {
        return courses.toSorted((a, b) => {
            if (indicatorsMap) {
                const aHas = indicatorsMap[String(a.id)] ? 1 : 0;
                const bHas = indicatorsMap[String(b.id)] ? 1 : 0;
                if (aHas !== bHas) return bHas - aHas;
            }
            return a.name.localeCompare(b.name, 'pt-BR') || a.id - b.id;
        });
    }
    const ranked: Array<{ course: PublicCourse; score: number }> = [];
    for (const course of courses) {
        const s = scoreCourseMatch(course, cleaned);
        if (s > 0) ranked.push({ course, score: s });
    }
    ranked.sort((a, b) => {
        if (b.score !== a.score) return b.score - a.score;
        return a.course.name.localeCompare(b.course.name, 'pt-BR') || a.course.id - b.course.id;
    });
    return ranked.map((entry) => entry.course);
}

export function formatCourseLabel(course: PublicCourse): string {
    const parts = [
        course.degree,
        course.shift,
        course.unit.code || courseCampusLabel(course)
    ].filter(Boolean);
    return `${course.name} (${parts.join(' · ')})`;
}
