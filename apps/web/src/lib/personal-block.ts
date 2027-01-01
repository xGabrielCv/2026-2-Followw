import type { components } from '#/queries/schema.gen';

type Blocked = components['schemas']['BlockedContext'];

/** Envio recusado por conter dado pessoal: o que avisar e o que vai junto num chamado. */
export interface PersonalBlock {
    area:
        | 'forum'
        | 'reply'
        | 'reviews'
        | 'materials'
        | 'lost-items'
        | 'groups'
        | 'tutorials'
        | 'reports'
        | 'support'
        | 'other';
    types: ('cpf' | 'registration' | 'email' | 'phone')[];
    formats: Blocked['formats'];
    // desenho do trecho (###.###.###-##), nunca o dado
    shapes: string[];
}

export const TYPE_LABELS: Record<PersonalBlock['types'][number], string> = {
    cpf: 'CPF',
    registration: 'Matrícula',
    email: 'E-mail',
    phone: 'Celular ou telefone'
};

export const AREA_LABELS: Record<PersonalBlock['area'], string> = {
    forum: 'Dúvidas e posts',
    reply: 'Respostas do fórum',
    reviews: 'Avaliação de docente',
    materials: 'Materiais',
    'lost-items': 'Achados e perdidos',
    groups: 'Grupos da turma',
    tutorials: 'Guias',
    reports: 'Denúncia',
    support: 'Chamado',
    other: 'Outro lugar'
};

const AREAS: PersonalBlock['area'][] = [
    'forum',
    'reply',
    'reviews',
    'materials',
    'lost-items',
    'groups',
    'tutorials',
    'reports',
    'support'
];

/** `parts` é o caminho do pedido, ex.: `['forum', id, 'replies']`. */
export function blockArea(parts: readonly string[]): PersonalBlock['area'] {
    if (parts[0] === 'forum' && parts[2] === 'replies') return 'reply';
    return AREAS.find((area) => area === parts[0]) ?? 'other';
}

function store() {
    let current: PersonalBlock | null = null;
    const listeners = new Set<() => void>();
    return {
        set: (value: PersonalBlock | null) => {
            current = value;
            listeners.forEach((listener) => listener());
        },
        snapshot: () => current,
        serverSnapshot: () => null,
        subscribe: (listener: () => void) => {
            listeners.add(listener);
            return () => {
                listeners.delete(listener);
            };
        }
    };
}

// Só na memória: o aviso aberto e o que o aluno pediu para levar ao suporte.
export const blockedNotice = store();
export const blockedReport = store();

function isFound(value: unknown): value is Omit<PersonalBlock, 'area'> {
    return (
        typeof value === 'object' &&
        value !== null &&
        'types' in value &&
        Array.isArray(value.types) &&
        'formats' in value &&
        Array.isArray(value.formats) &&
        'shapes' in value &&
        Array.isArray(value.shapes)
    );
}

export function announceBlocked(parts: readonly string[], body: unknown) {
    if (typeof body !== 'object' || body === null || !('personal_data' in body)) return;
    if (isFound(body.personal_data))
        blockedNotice.set({ area: blockArea(parts), ...body.personal_data });
}
