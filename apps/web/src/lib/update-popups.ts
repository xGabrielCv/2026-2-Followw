import type { components } from '#/queries/schema.gen';

import { STORAGE_KEYS, storedValue } from '#/lib/local-storage';

export type UpdatePopupsConfig = components['schemas']['UpdatePopupsConfig'];
export type PublicUpdates = components['schemas']['PublicUpdates'];
export type PopupKind =
    | 'offer'
    | 'calendar'
    | 'group'
    | 'material'
    | 'internship'
    | 'guide'
    | 'remind_review'
    | 'remind_group'
    | 'remind_material'
    | 'remind_backup'
    | 'remind_share';

/** O que o aparelho lembra: o último aviso visto de cada tipo e os tipos silenciados. */
export interface PopupState {
    seen: Partial<Record<PopupKind, string>>;
    muted: Partial<Record<PopupKind, boolean>>;
    lastReminder?: number;
}

const EMPTY: PopupState = { seen: {}, muted: {} };
export const popupState = storedValue<PopupState>(STORAGE_KEYS.UPDATE_POPUPS, EMPTY);

// o armazenamento devolve um objeto novo a cada leitura; o React precisa do mesmo enquanto o conteúdo não muda
let cached: { raw: string; value: PopupState } = { raw: JSON.stringify(EMPTY), value: EMPTY };
export const readPopupState = (): PopupState => {
    const value = popupState.getSnapshot();
    const raw = JSON.stringify(value);
    if (raw !== cached.raw) cached = { raw, value };
    return cached.value;
};

const ALL_KINDS: PopupKind[] = [
    'offer',
    'calendar',
    'group',
    'material',
    'internship',
    'guide',
    'remind_review',
    'remind_group',
    'remind_material',
    'remind_backup',
    'remind_share'
];

export interface PopupCandidate {
    kind: PopupKind;
    /** Marca do que foi mostrado: depois de ver, só um aviso novo volta a aparecer. */
    marker: string;
    title: string;
    body: string;
    action: string;
    to:
        | '/buscar'
        | '/calendario'
        | '/grupos'
        | '/estagios'
        | '/avaliacoes'
        | '/materiais'
        | '/guias'
        | '/perfil/dados';
    subject?: string;
    /** Modo de teste: aparece sempre e não grava nada. */
    test: boolean;
}

export interface CandidateInput {
    config: UpdatePopupsConfig | undefined;
    updates: PublicUpdates | undefined;
    calendarKeys: string[];
    /** Matérias das turmas do semestre atual do aluno; vazio se não está logado. */
    subjects: string[];
    loggedIn: boolean;
    internshipIds: number[] | undefined;
    state: PopupState;
    now: number;
    roll: number;
    remindersShown: boolean;
    /** Já compartilha os índices das turmas: o lembrete de compartilhar não aparece. */
    sharing?: boolean;
}

const SAMPLE_SUBJECT = 'FGA0163';
const DAY = 86_400_000;

const rule = (config: UpdatePopupsConfig, kind: PopupKind) => config[kind];
const mode = (config: UpdatePopupsConfig, kind: PopupKind) => rule(config, kind)?.mode ?? 'on';
const chanceOf = (config: UpdatePopupsConfig, kind: PopupKind) => {
    const value = rule(config, kind);
    return value && 'chance' in value ? (value.chance ?? 8) : 8;
};
const latest = (values: string[]) => values.reduce((a, b) => (a > b ? a : b), '');

const withText = (config: UpdatePopupsConfig, item: PopupCandidate): PopupCandidate => {
    const custom = rule(config, item.kind);
    return {
        ...item,
        title: custom?.title || item.title,
        body: custom?.message || item.body
    };
};

/** Quais avisos têm algo novo (ou estão em teste), na ordem de importância. */
export function eventCandidates(input: CandidateInput): PopupCandidate[] {
    const { config, updates, state } = input;
    if (!config) return [];
    const out: PopupCandidate[] = [];
    const wants = (kind: PopupKind, marker: string) => {
        const current = mode(config, kind);
        if (current === 'test') return 'test' as const;
        if (current === 'off' || state.muted[kind]) return null;
        const seen = state.seen[kind];
        return seen === undefined || seen === marker ? null : ('new' as const);
    };

    // todos os avisos são só para quem está logado
    if (!input.loggedIn) return out;

    const offer = updates?.offer;
    const offerMode = wants('offer', offer ?? '');
    if (offerMode && (offer || offerMode === 'test'))
        out.push({
            kind: 'offer',
            marker: offer ?? '',
            title: `Oferta de ${offer ?? 'um novo semestre'} divulgada`,
            body: 'As turmas do próximo semestre já estão no Followw. Veja horários e vagas e comece a montar a sua grade.',
            action: 'Ver a oferta',
            to: '/buscar',
            test: offerMode === 'test'
        });

    const calendar = latest(input.calendarKeys);
    const calendarMode = wants('calendar', calendar);
    if (calendarMode && (calendar || calendarMode === 'test'))
        out.push({
            kind: 'calendar',
            marker: calendar,
            title: 'Calendário acadêmico novo',
            body: `O calendário${calendar ? ` de ${calendar}` : ''} foi atualizado. Confira as datas de matrícula, aulas e feriados.`,
            action: 'Ver o calendário',
            to: '/calendario',
            test: calendarMode === 'test'
        });

    const mine = new Set(input.subjects);
    const recent = (items: PublicUpdates['groups']) =>
        items.filter((item) => mine.has(item.subject));
    for (const [kind, items, title, text, to] of [
        [
            'group',
            recent(updates?.groups ?? []),
            'Novo grupo de turma',
            'cadastrou o grupo de uma turma em que você está',
            '/grupos'
        ],
        [
            'material',
            recent(updates?.materials ?? []),
            'Material novo na sua matéria',
            'compartilhou um material numa matéria que você cursa',
            '/materiais'
        ]
    ] as const) {
        const marker = latest(items.map((item) => item.at));
        const kindMode = wants(kind, marker);
        if (!input.loggedIn || !kindMode || (!marker && kindMode !== 'test')) continue;
        const subject = items.find((item) => item.at === marker)?.subject;
        out.push({
            kind,
            marker,
            title,
            body: `Alguém ${text}${subject ? ` (${subject})` : ''}.`,
            action: 'Ver agora',
            to,
            subject: subject ?? (kindMode === 'test' ? SAMPLE_SUBJECT : undefined),
            test: kindMode === 'test'
        });
    }

    const guide = updates?.guide ?? '';
    const guideMode = wants('guide', guide);
    if (guideMode && (guide || guideMode === 'test'))
        out.push({
            kind: 'guide',
            marker: guide,
            title: 'Guia novo na comunidade',
            body: 'Um guia novo foi aprovado e já pode ser lido. Pode ajudar com matrícula, aproveitamento e a vida na UnB.',
            action: 'Ver os guias',
            to: '/guias',
            test: guideMode === 'test'
        });

    const ids = input.internshipIds ?? [];
    const topId = ids.length ? String(Math.max(...ids)) : '';
    const internshipMode = wants('internship', topId);
    const seenId = Number(state.seen.internship ?? 0);
    if (
        input.loggedIn &&
        internshipMode &&
        (internshipMode === 'test' || (topId && Number(topId) > seenId))
    )
        out.push({
            kind: 'internship',
            marker: topId,
            title: 'Estágio novo no mural',
            body: 'Apareceu um estágio novo no mural. Dê uma olhada, as vagas costumam durar pouco.',
            action: 'Ver estágios',
            to: '/estagios',
            test: internshipMode === 'test'
        });
    return out.map((item) => withText(config, item));
}

const REMINDERS = [
    [
        'remind_review',
        'Avalie seus professores, inclusive os do semestre passado',
        'Dá para avaliar também os professores de semestres anteriores, e é recomendado: a sua avaliação, anônima, ajuda quem vai escolher turmas no próximo semestre.',
        'Avaliar agora',
        '/avaliacoes'
    ],
    [
        'remind_group',
        'Sua turma tem grupo de conversa?',
        'Se as turmas que você cursa neste semestre têm grupo, cadastre o link e ajude os próximos alunos a se encontrarem.',
        'Cadastrar grupo',
        '/grupos'
    ],
    [
        'remind_material',
        'Tem material importante para dividir?',
        'Provas antigas, listas e resumos do semestre passado ou deste ajudam muito quem vem depois.',
        'Compartilhar material',
        '/materiais'
    ],
    [
        'remind_share',
        'Compartilhar índices das minhas turmas',
        'As aprovações e reprovações das suas turmas ajudam os outros. Nenhum dado pessoal vai junto (nome, matrícula ou frequência): só as estatísticas gerais das turmas que você cursou.',
        'Compartilhar',
        '/perfil/dados'
    ],
    [
        'remind_backup',
        'Já fez o backup dos seus dados?',
        'Seus planos, presenças marcadas e configurações ficam só neste aparelho. O backup, em Uso de dados, leva tudo isso para outro celular ou navegador. As chaves das suas publicações não vão no arquivo.',
        'Fazer backup',
        '/perfil/dados'
    ]
] as const;

/** Lembrete aleatório e raro: no máximo um por intervalo, sorteado a cada abertura do app. */
export function reminderCandidate(input: CandidateInput): PopupCandidate | null {
    const { config, state } = input;
    if (!config || !input.loggedIn || input.remindersShown) return null;
    // quem já compartilha os índices nunca recebe o lembrete de compartilhar
    const active = REMINDERS.filter(
        ([kind]) =>
            mode(config, kind) !== 'off' &&
            !state.muted[kind] &&
            !(kind === 'remind_share' && input.sharing)
    );
    const testing = active.filter(([kind]) => mode(config, kind) === 'test');
    if (!testing.length) {
        const interval = (config.reminder_interval_days ?? 7) * DAY;
        if (state.lastReminder && input.now - state.lastReminder < interval) return null;
    }
    // cada lembrete tem a própria chance: só entram no sorteio os que passaram nela
    const pool = testing.length
        ? testing
        : active.filter(([kind]) => input.roll < chanceOf(config, kind) / 100);
    if (!pool.length) return null;
    const pick = pool[Math.floor(input.roll * 997) % pool.length];
    if (!pick) return null;
    const [kind, title, body, action, to] = pick;
    return withText(config, {
        kind,
        marker: String(input.now),
        title,
        body,
        action,
        to,
        test: testing.length > 0
    });
}

/** O que gravar depois de o aluno ver ou dispensar um aviso (nada, no modo de teste). */
export function afterSeen(
    state: PopupState,
    candidate: PopupCandidate,
    options: { mute?: boolean; now: number }
): PopupState {
    if (candidate.test) return state;
    const next: PopupState = {
        ...state,
        seen: { ...state.seen, [candidate.kind]: candidate.marker },
        muted: options.mute ? { ...state.muted, [candidate.kind]: true } : state.muted
    };
    if (candidate.kind.startsWith('remind_')) next.lastReminder = options.now;
    return next;
}

/** Na primeira vez que o aparelho vê o app, anota o que já existe para só avisar do que vier depois. */
export function baseline(input: CandidateInput): PopupState {
    const { updates, state } = input;
    if (!input.loggedIn) return state;
    const seen = { ...state.seen };
    const mine = new Set(input.subjects);
    const set = (kind: PopupKind, value: string | undefined | null) => {
        if (seen[kind] === undefined && value !== undefined && value !== null) seen[kind] = value;
    };
    if (updates) set('offer', updates.offer ?? '');
    if (input.calendarKeys.length || updates) set('calendar', latest(input.calendarKeys));
    if (updates && input.loggedIn) {
        set('group', latest(updates.groups.filter((i) => mine.has(i.subject)).map((i) => i.at)));
        set(
            'material',
            latest(updates.materials.filter((i) => mine.has(i.subject)).map((i) => i.at))
        );
    }
    if (updates && input.loggedIn) set('guide', updates.guide ?? '');
    if (input.internshipIds)
        set(
            'internship',
            input.internshipIds.length ? String(Math.max(...input.internshipIds)) : '0'
        );
    const changed = ALL_KINDS.some((kind) => seen[kind] !== state.seen[kind]);
    return changed ? { ...state, seen } : state;
}
