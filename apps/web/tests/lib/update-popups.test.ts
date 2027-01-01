import { expect, test } from 'bun:test';

import type { CandidateInput } from '#/lib/update-popups';

import { afterSeen, baseline, eventCandidates, reminderCandidate } from '#/lib/update-popups';

const rule = { mode: 'on' as const, title: '', message: '' };
const reminder = { ...rule, chance: 10 };
const config = {
    offer: rule,
    calendar: rule,
    group: rule,
    material: rule,
    internship: rule,
    remind_review: reminder,
    remind_group: reminder,
    remind_material: reminder,
    remind_backup: reminder,
    remind_share: { ...reminder, chance: 60 },
    guide: rule,
    reminder_interval_days: 7,
    novelty_days: 14
};
const DAY = 86_400_000;

const input = (extra: Partial<CandidateInput> = {}): CandidateInput => ({
    config,
    updates: { offer: '2027.1', groups: [], materials: [], guide: null },
    calendarKeys: ['2027.1'],
    subjects: ['FGA0163'],
    loggedIn: true,
    internshipIds: undefined,
    state: { seen: { offer: '2026.2', calendar: '2027.1' }, muted: {} },
    now: 100 * DAY,
    roll: 0.01,
    remindersShown: false,
    ...extra
});

test('oferta nova aparece uma vez e some depois de vista', () => {
    const [offer] = eventCandidates(input());
    expect(offer?.kind).toBe('offer');
    expect(offer?.title).toContain('2027.1');
    const state = afterSeen(input().state, offer, { now: 1 });
    expect(eventCandidates(input({ state }))).toEqual([]);
});

test('primeira vez no aparelho só anota o que já existe', () => {
    const empty = input({ state: { seen: {}, muted: {} } });
    expect(eventCandidates(empty)).toEqual([]);
    const next = baseline(empty);
    expect(next.seen.offer).toBe('2027.1');
    expect(eventCandidates({ ...empty, state: next })).toEqual([]);
});

test('grupo e material só avisam para matérias do aluno', () => {
    const updates = {
        offer: '2027.1',
        groups: [
            { subject: 'FGA0163', semester: '2027.1', at: '2027-02-02T10:00:00Z' },
            { subject: 'MAT0025', semester: '2027.1', at: '2027-02-03T10:00:00Z' }
        ],
        materials: [{ subject: 'MAT0025', semester: '2027.1', at: '2027-02-03T10:00:00Z' }]
    };
    const state = {
        seen: { offer: '2027.1', calendar: '2027.1', group: '2027-01-01', material: '2027-01-01' },
        muted: {}
    };
    const kinds = eventCandidates(input({ updates, state })).map((item) => item.kind);
    expect(kinds).toEqual(['group']);
    expect(eventCandidates(input({ updates, state, loggedIn: false }))).toEqual([]);
});

test('"nunca mais deste tipo" silencia, e o modo desligado também', () => {
    const [offer] = eventCandidates(input());
    const muted = afterSeen({ seen: {}, muted: {} }, offer, { mute: true, now: 1 });
    const state = { ...muted, seen: { offer: '2026.2' } };
    expect(eventCandidates(input({ state }))).toEqual([]);
    const off = { ...config, offer: { ...rule, mode: 'off' as const } };
    expect(eventCandidates(input({ config: off }))).toEqual([]);
});

test('modo teste aparece sempre, mesmo já visto, e não grava nada', () => {
    const testing = { ...config, calendar: { ...rule, mode: 'test' as const } };
    const state = { seen: { offer: '2027.1', calendar: '2027.1' }, muted: { calendar: true } };
    const [item] = eventCandidates(input({ config: testing, state }));
    expect(item?.kind).toBe('calendar');
    expect(item?.test).toBe(true);
    expect(afterSeen(state, item, { mute: true, now: 5 })).toBe(state);
});

test('lembrete respeita sorteio, intervalo, login e uma vez por abertura', () => {
    expect(reminderCandidate(input())?.kind).toMatch(/^remind_/);
    expect(reminderCandidate(input({ roll: 0.9 }))).toBeNull();
    expect(reminderCandidate(input({ loggedIn: false }))).toBeNull();
    expect(reminderCandidate(input({ remindersShown: true }))).toBeNull();
    const recent = { seen: {}, muted: {}, lastReminder: 100 * DAY - 2 * DAY };
    expect(reminderCandidate(input({ state: recent }))).toBeNull();
    const old = { seen: {}, muted: {}, lastReminder: 100 * DAY - 8 * DAY };
    expect(reminderCandidate(input({ state: old }))).not.toBeNull();
});

test('lembrete em teste ignora sorteio e intervalo', () => {
    const testing = { ...config, remind_group: { ...reminder, mode: 'test' as const, chance: 0 } };
    const state = { seen: {}, muted: {}, lastReminder: 100 * DAY };
    const item = reminderCandidate(input({ config: testing, state, roll: 0.99 }));
    expect(item?.kind).toBe('remind_group');
    expect(item?.test).toBe(true);
});

test('todos os avisos são só para quem está logado', () => {
    const state = { seen: { offer: '2026.2' }, muted: {} };
    expect(eventCandidates(input({ loggedIn: false, state }))).toEqual([]);
    const testing = { ...config, offer: { ...rule, mode: 'test' as const } };
    expect(eventCandidates(input({ loggedIn: false, config: testing }))).toEqual([]);
    expect(baseline(input({ loggedIn: false, state: { seen: {}, muted: {} } })).seen).toEqual({});
});

test('guia novo avisa e o texto do painel substitui o padrão', () => {
    const custom = {
        ...config,
        guide: { mode: 'on' as const, title: 'Saiu guia', message: 'Leia!' }
    };
    const updates = { offer: '2027.1', groups: [], materials: [], guide: '2027-02-01T00:00:00Z' };
    const state = {
        seen: { offer: '2027.1', calendar: '2027.1', guide: '2027-01-01T00:00:00Z' },
        muted: {}
    };
    const [item] = eventCandidates(input({ config: custom, updates, state }));
    expect(item?.kind).toBe('guide');
    expect(item?.title).toBe('Saiu guia');
    expect(item?.body).toBe('Leia!');
});

test('lembrete de avaliação cita os semestres passados', () => {
    const only = {
        ...config,
        remind_group: { ...reminder, mode: 'off' as const, chance: 0 },
        remind_material: { ...reminder, mode: 'off' as const, chance: 0 },
        remind_backup: { ...reminder, mode: 'off' as const, chance: 0 },
        remind_share: { ...reminder, mode: 'off' as const, chance: 0 }
    };
    const item = reminderCandidate(input({ config: only }));
    expect(item?.kind).toBe('remind_review');
    expect(item?.body).toContain('semestres anteriores');
});

test('lembrete de compartilhar usa a própria chance e nunca aparece para quem já compartilha', () => {
    const only = {
        ...config,
        remind_review: { ...reminder, mode: 'off' as const, chance: 0 },
        remind_group: { ...reminder, mode: 'off' as const, chance: 0 },
        remind_material: { ...reminder, mode: 'off' as const, chance: 0 },
        remind_backup: { ...reminder, mode: 'off' as const, chance: 0 }
    };
    const item = reminderCandidate(input({ config: only, roll: 0.5 }));
    expect(item?.kind).toBe('remind_share');
    expect(item?.body).toContain('Nenhum dado pessoal vai junto');
    expect(reminderCandidate(input({ config: only, roll: 0.5, sharing: true }))).toBeNull();
    expect(reminderCandidate(input({ config: only, roll: 0.7 }))).toBeNull();
});

test('o lembrete de backup não promete as chaves das publicações, que nunca vão no arquivo', () => {
    const off = { ...reminder, mode: 'off' as const, chance: 0 };
    const only = { ...config, remind_review: off, remind_group: off, remind_material: off };
    const message = reminderCandidate(input({ config: { ...only, remind_share: off } }))?.body;
    expect(message).toContain('backup');
    expect(message).toContain('chaves das suas publicações não vão no arquivo');
});
