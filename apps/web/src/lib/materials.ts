import type { MaterialKind } from '#/queries/community';
import type { components } from '#/queries/schema.gen';

import { currentRegularSemester, nextRegularSemester } from '#/lib/offer';

export type RequestKind = components['schemas']['RequestInput']['kind'];
export type RequestResolved = components['schemas']['RequestInput']['resolved'];
export type RequestNeed = components['schemas']['RequestInput']['need'];

export const REQUEST_KINDS: RequestKind[] = [
    'prova1',
    'prova2',
    'prova3',
    'final',
    'lista',
    'gabarito',
    'resumo',
    'slides',
    'anotacao',
    'trabalho',
    'plano',
    'outro'
];

export const REQUEST_KIND_LABELS: Record<RequestKind, string> = {
    prova1: 'Prova 1',
    prova2: 'Prova 2',
    prova3: 'Prova 3',
    final: 'Prova final ou substitutiva',
    lista: 'Lista de exercícios',
    gabarito: 'Gabarito',
    resumo: 'Resumo',
    slides: 'Slides da aula',
    anotacao: 'Anotações de aula',
    trabalho: 'Trabalho ou projeto',
    plano: 'Plano de ensino',
    outro: 'Outra atividade'
};

export const REQUEST_RESOLVED: RequestResolved[] = ['qualquer', 'resolvido', 'em_branco'];
export const REQUEST_RESOLVED_LABELS: Record<RequestResolved, string> = {
    qualquer: 'Tanto faz',
    resolvido: 'Com resolução',
    em_branco: 'Em branco'
};

export const REQUEST_NEEDS: RequestNeed[] = ['sem_pressa', 'semana', 'prova'];
export const REQUEST_NEED_LABELS: Record<RequestNeed, string> = {
    sem_pressa: 'Sem pressa',
    semana: 'Esta semana',
    prova: 'Antes da próxima prova'
};

/** O tipo de material que atende cada tipo de pedido. */
export const REQUEST_AS_MATERIAL: Record<RequestKind, MaterialKind> = {
    prova1: 'prova',
    prova2: 'prova',
    prova3: 'prova',
    final: 'prova',
    lista: 'lista',
    gabarito: 'prova',
    resumo: 'resumo',
    slides: 'resumo',
    anotacao: 'anotacao',
    trabalho: 'outro',
    plano: 'outro',
    outro: 'outro'
};

const fold = (text: string) => text.normalize('NFD').replaceAll(/\p{M}/gu, '').toLowerCase().trim();

/**
 * Ordena e filtra o resultado da busca de matérias: todas as palavras digitadas precisam aparecer
 * (número só como palavra inteira, "1" não acha "10"), e vêm antes o código exato, o nome que começa
 * pelo texto e o nome mais curto.
 */
export function rankSubjects<T extends { code: string; name: string }>(
    subjects: readonly T[],
    text: string
): T[] {
    const query = fold(normalizeSubjectQuery(text));
    const words = query.split(/\s+/).filter(Boolean);
    if (words.length === 0) return [];
    const scored = subjects.flatMap((subject) => {
        const code = fold(subject.code);
        const name = fold(subject.name);
        const tokens = new Set(name.split(/[^a-z0-9]+/).filter(Boolean));
        const matches = words.every((word) =>
            /^\d+$/.test(word)
                ? tokens.has(word) || code.includes(word)
                : name.includes(word) || code.includes(word)
        );
        if (!matches) return [];
        const score =
            (code === query ? 0 : code.startsWith(query) ? 1 : name.startsWith(query) ? 2 : 3) *
                1000 +
            name.length;
        return [{ subject, score }];
    });
    return scored.toSorted((a, b) => a.score - b.score).map((item) => item.subject);
}

/** Procura por código com espaço ("FGA 0030") sem exigir o formato exato. */
export const normalizeSubjectQuery = (text: string) =>
    /^[A-Za-z]{2,4}\s+\d{3,4}$/.test(text.trim()) ? text.replaceAll(/\s+/g, '') : text.trim();

export const MATERIAL_KINDS: MaterialKind[] = ['prova', 'lista', 'resumo', 'anotacao', 'outro'];

export const MATERIAL_KIND_LABELS: Record<MaterialKind, string> = {
    prova: 'Prova',
    lista: 'Lista',
    resumo: 'Resumo',
    anotacao: 'Anotação',
    outro: 'Outro'
};

const OFFICE_MIME = [
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    'application/vnd.openxmlformats-officedocument.presentationml.presentation'
];
// os tipos que a API aceita; o tipo real ainda é conferido lá pelo conteúdo
export const ACCEPTED_FILES = [
    'application/pdf',
    'image/png',
    'image/jpeg',
    'image/webp',
    ...OFFICE_MIME,
    'text/plain',
    '.docx,.pptx,.xlsx,.txt'
].join(',');
export const ACCEPTED_MIME = new Set(
    ACCEPTED_FILES.split(',').filter((type) => type.includes('/'))
);
/** Só PDF e imagem têm prévia; documentos Office e texto são apenas baixados. */
export const PREVIEW_MIME = new Set(['application/pdf', 'image/png', 'image/jpeg', 'image/webp']);

/** Do semestre seguinte ao mais antigo guardado, do mais novo para o mais velho. */
export function materialSemesters(oldest: string, today: string): string[] {
    const current = currentRegularSemester(today);
    if (!current) return [];
    const semesters: string[] = [];
    let semester = nextRegularSemester(current);
    while (semester >= oldest && semesters.length < 12) {
        semesters.push(semester);
        semester = previousRegularSemester(semester);
    }
    return semesters;
}

export function previousRegularSemester(semester: string) {
    const [year = 0, term = 1] = semester.split('.').map(Number);
    if (term >= 3) return `${year}.2`;
    return term === 2 ? `${year}.1` : `${year - 1}.2`;
}

export function formatBytes(bytes: number): string {
    if (bytes < 1024) return `${bytes} B`;
    if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
    return `${(bytes / 1024 / 1024).toLocaleString('pt-BR', { maximumFractionDigits: 1 })} MB`;
}

/** Por que o arquivo não pode ir, antes de mandar: tipo ou tamanho. */
export function fileProblem(file: File, maxBytes: number): string | null {
    // alguns sistemas não informam o tipo de .docx/.txt; a API confere o conteúdo de qualquer forma
    const type = (file.type.split(';')[0] ?? '').trim().toLowerCase();
    const knownName = !type && /\.(docx|pptx|xlsx|txt)$/i.test(file.name);
    if (!ACCEPTED_MIME.has(type) && !knownName)
        return 'Envie PDF, imagem (PNG, JPEG ou WebP), DOCX, PPTX, XLSX ou texto (.txt).';
    if (file.size > maxBytes) return `O arquivo passa de ${formatBytes(maxBytes)}.`;
    return null;
}
