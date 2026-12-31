import type { SchedulePlans } from '#/lib/planned-schedule';
import type { CalendarEntry } from '#/queries/events';
import type { OwnReview } from '#/queries/reviews';
import type { UserSettings } from '#/queries/settings';

import { setAuthorSecret, validAuthor } from '#/lib/author';
import { type ClassroomScores, scoresStore, validScores } from '#/lib/classroom-scores';
import { marksStore, validMarks, type LessonMarks } from '#/lib/lesson-marks';
import { MAX_PLANS, schedulePlans } from '#/lib/planned-schedule';
import { badgesStore, type ClaimedBadges, validClaimed } from '#/lib/wrapped/badges';
import { entriesStore, MAX_ENTRIES, validEntry } from '#/queries/events';
import { ownReviews } from '#/queries/reviews';
import { settingsStore } from '#/queries/settings';

/**
 * Cópia do que fica só neste navegador (configurações, calendário, marcações de presença e grades),
 * para levar a outro aparelho sem passar pela nuvem. As chaves das publicações nunca vão no arquivo;
 * `reviews` e `author` só existem para ler backups antigos.
 */
export interface Backup {
    app: 'followw';
    version: 1 | 2;
    exported_at: string;
    settings: UserSettings;
    events: CalendarEntry[];
    marks: LessonMarks;
    plans: SchedulePlans;
    reviews: Record<string, OwnReview>;
    // emblemas do Wrapped resgatados neste aparelho (opcional: backups antigos não os têm)
    wrappedBadges?: ClaimedBadges;
    // notas anotadas por turma (opcional: backups antigos não as têm)
    scores?: ClassroomScores;
    // só em backups antigos: a chave única de quando cada publicação ainda não tinha a sua
    author?: string;
}

export const MAX_BACKUP_BYTES = 2 * 1024 * 1024;
const CODE = /^[A-Z0-9]{1,16}$/;
const UUID = /^[0-9a-f-]{36}$/i;

export function exportBackup(registration: string, now = new Date()): Backup {
    const { displayName, completedSubjects, subjectColors, shareStatistics, sharePromptDismissed } =
        settingsStore(registration).getSnapshot();
    return {
        app: 'followw',
        version: 2,
        exported_at: now.toISOString(),
        settings: {
            displayName,
            completedSubjects,
            subjectColors,
            shareStatistics,
            sharePromptDismissed
        },
        events: entriesStore(registration)
            .getSnapshot()
            .map(({ id, date, title, kind, time, subject_code, notes, remind_days }) => ({
                id,
                date,
                title,
                kind,
                time,
                subject_code,
                notes,
                remind_days
            })),
        marks: marksStore(registration).getSnapshot(),
        plans: {
            active: schedulePlans.atAccount(registration).getSnapshot().active,
            plans: schedulePlans
                .atAccount(registration)
                .getSnapshot()
                .plans.map(({ id, name, items }) => ({
                    id,
                    name,
                    items: items.map(
                        ({
                            code,
                            name: subjectName,
                            hours,
                            number,
                            semester,
                            schedule,
                            room,
                            sigaa_id,
                            vacancies,
                            occupied,
                            professors
                        }) => ({
                            code,
                            name: subjectName,
                            hours,
                            number,
                            semester,
                            schedule,
                            room,
                            sigaa_id,
                            vacancies,
                            occupied,
                            professors: professors.map(
                                ({ siape, name: professorName, photo, email }) => ({
                                    siape,
                                    name: professorName,
                                    photo,
                                    email
                                })
                            )
                        })
                    )
                }))
        },
        reviews: {},
        wrappedBadges: badgesStore(registration).getSnapshot(),
        scores: scoresStore(registration).getSnapshot()
    };
}

const isObject = (value: unknown): value is Record<string, unknown> =>
    typeof value === 'object' && value !== null && !Array.isArray(value);

function validSettings(value: unknown): value is UserSettings {
    if (!isObject(value)) return false;
    const { displayName, completedSubjects, subjectColors, shareStatistics, sharePromptDismissed } =
        value;
    return (
        (displayName == null ||
            (typeof displayName === 'string' && displayName.trim().length <= 24)) &&
        (completedSubjects === undefined ||
            (Array.isArray(completedSubjects) &&
                completedSubjects.length <= 200 &&
                completedSubjects.every((code) => typeof code === 'string' && CODE.test(code)))) &&
        (subjectColors === undefined ||
            (isObject(subjectColors) &&
                Object.entries(subjectColors).every(
                    ([code, index]) =>
                        CODE.test(code) && Number.isInteger(index) && Number(index) >= 0
                ))) &&
        (shareStatistics === undefined || typeof shareStatistics === 'boolean') &&
        (sharePromptDismissed === undefined || typeof sharePromptDismissed === 'boolean')
    );
}

function validPlans(value: unknown): value is SchedulePlans {
    if (!isObject(value) || typeof value.active !== 'string' || !Array.isArray(value.plans))
        return false;
    return (
        value.plans.length >= 1 &&
        value.plans.length <= MAX_PLANS &&
        value.plans.every(
            (plan: unknown) =>
                isObject(plan) &&
                typeof plan.id === 'string' &&
                typeof plan.name === 'string' &&
                plan.name.length <= 40 &&
                Array.isArray(plan.items) &&
                plan.items.length <= 30 &&
                plan.items.every(
                    (item: unknown) =>
                        isObject(item) &&
                        typeof item.code === 'string' &&
                        typeof item.name === 'string' &&
                        typeof item.number === 'string' &&
                        typeof item.semester === 'string' &&
                        Array.isArray(item.professors) &&
                        item.professors.every(
                            (prof: unknown) => isObject(prof) && typeof prof.name === 'string'
                        )
                )
        )
    );
}

function validReviews(value: unknown): value is Record<string, OwnReview> {
    return (
        isObject(value) &&
        Object.keys(value).length <= 500 &&
        Object.values(value).every(
            (review) =>
                isObject(review) &&
                typeof review.id === 'string' &&
                UUID.test(review.id) &&
                typeof review.token === 'string' &&
                review.token.length <= 128 &&
                typeof review.rating === 'number'
        )
    );
}

export type BackupError =
    | 'grande-demais'
    | 'json-invalido'
    | 'nao-e-do-followw'
    | 'versao-desconhecida'
    | 'conteudo-invalido';

export const BACKUP_ERRORS: Record<BackupError, string> = {
    'grande-demais': 'O arquivo é grande demais para ser um backup do Followw.',
    'json-invalido': 'O arquivo não é um backup válido (JSON quebrado).',
    'nao-e-do-followw': 'Esse arquivo não é um backup do Followw.',
    'versao-desconhecida': 'Backup de uma versão que este app não conhece.',
    'conteudo-invalido': 'O backup tem dados fora do formato esperado e não foi importado.'
};

const optional = (value: unknown, type: 'string' | 'number') =>
    value === undefined || value === null || typeof value === type;

/** Os tipos de cada campo, antes das regras do formulário (que já contam com eles certos). */
function validEvent(entry: unknown): entry is CalendarEntry {
    return (
        isObject(entry) &&
        typeof entry.id === 'string' &&
        typeof entry.title === 'string' &&
        typeof entry.date === 'string' &&
        optional(entry.time, 'string') &&
        optional(entry.notes, 'string') &&
        optional(entry.subject_code, 'string') &&
        optional(entry.remind_days, 'number') &&
        // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- as regras são de validEntry
        validEntry(entry as unknown as CalendarEntry)
    );
}

/** Confere o arquivo inteiro antes de gravar qualquer coisa: ou entra tudo, ou nada. */
export function parseBackup(text: string): Backup | BackupError {
    if (text.length > MAX_BACKUP_BYTES) return 'grande-demais';
    let data: unknown;
    try {
        data = JSON.parse(text);
    } catch {
        return 'json-invalido';
    }
    if (!isObject(data) || data.app !== 'followw') return 'nao-e-do-followw';
    if (data.version !== 1 && data.version !== 2) return 'versao-desconhecida';
    const ok =
        validSettings(data.settings) &&
        Array.isArray(data.events) &&
        data.events.length <= MAX_ENTRIES &&
        data.events.every(validEvent) &&
        validMarks(data.marks) &&
        validPlans(data.plans) &&
        validReviews(data.reviews) &&
        (data.wrappedBadges === undefined || validClaimed(data.wrappedBadges)) &&
        (data.scores === undefined || validScores(data.scores)) &&
        (data.author === undefined || validAuthor(data.author));
    // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- cada parte foi conferida acima
    return ok ? (data as unknown as Backup) : 'conteudo-invalido';
}

export function importBackup(registration: string, backup: Backup) {
    // só o que o backup leva é trocado: foto, bio, histórico importado e matriz escolhida ficam
    const { displayName, completedSubjects, subjectColors, shareStatistics, sharePromptDismissed } =
        backup.settings;
    settingsStore(registration).set({
        ...settingsStore(registration).getSnapshot(),
        displayName,
        completedSubjects,
        subjectColors,
        shareStatistics,
        sharePromptDismissed
    });
    entriesStore(registration).set(backup.events);
    marksStore(registration).set(backup.marks);
    schedulePlans.atAccount(registration).set(backup.plans);
    // sem o campo (backup antigo), os emblemas e as notas que já estão no aparelho ficam como estão
    if (backup.wrappedBadges) badgesStore(registration).set(backup.wrappedBadges);
    if (backup.scores) scoresStore(registration).set(backup.scores);
    if (backup.version === 1) {
        ownReviews.atAccount(registration).set(backup.reviews);
        if (backup.author) setAuthorSecret(backup.author);
    }
}

const count = (total: number, one: string, many: string) => `${total} ${total === 1 ? one : many}`;

export function backupSummary(backup: Backup) {
    const marks = Object.values(backup.marks).reduce(
        (total, lessons) => total + Object.keys(lessons).length,
        0
    );
    const badges = Object.keys(backup.wrappedBadges ?? {}).length;
    const scores = Object.keys(backup.scores ?? {}).length;
    const reviews = Object.keys(backup.reviews).length;
    return [
        count(backup.events.length, 'lançamento no calendário', 'lançamentos no calendário'),
        count(marks, 'marcação de presença', 'marcações de presença'),
        count(backup.plans.plans.length, 'grade no simulador', 'grades no simulador'),
        // só backups antigos levavam avaliações
        ...(reviews
            ? [count(reviews, 'avaliação que você pode editar', 'avaliações que você pode editar')]
            : []),
        ...(scores ? [count(scores, 'turma com notas', 'turmas com notas')] : []),
        ...(badges ? [count(badges, 'emblema do Wrapped', 'emblemas do Wrapped')] : [])
    ];
}
