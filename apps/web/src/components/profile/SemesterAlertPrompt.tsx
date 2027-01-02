import { useIsFetching, useQuery } from '@tanstack/react-query';
import { Bell, Check, ChevronRight, Circle, X } from 'lucide-react';
import { useEffect, useState, useSyncExternalStore } from 'react';

import type { SemesterCalendar } from '#/calendar';
import type { SemesterAlertConfig } from '#/queries/app-config';
import type { Classroom } from '#/queries/classrooms';

import { listSemesters, semesterProgress } from '#/calendar';
import { ReviewDialog } from '#/components/community/ReviewDialog';
import { SharePrompt } from '#/components/profile/SharePrompt';
import { ShareStatisticsExplanation } from '#/components/profile/ShareStatisticsDialog';
import { ShareStatisticsSetting } from '#/components/profile/ShareStatisticsSetting';
import { Button } from '#/components/ui/button';
import {
    Dialog,
    DialogContent,
    DialogDescription,
    DialogFooter,
    DialogHeader,
    DialogTitle
} from '#/components/ui/dialog';
import { PersonPhoto } from '#/components/ui/person-photo';
import { STORAGE_KEYS, storedValue } from '#/lib/local-storage';
import { previousRegularSemester } from '#/lib/materials';
import { blocked, popupSlot } from '#/lib/popup-slot';
import { cn } from '#/lib/shadcn';
import { appConfigQueryOptions, useAppConfig, useFeaturePaused } from '#/queries/app-config';
import { allClassroomsQueryOptions, classroomsQueryOptions } from '#/queries/classrooms';
import { meQueryOptions } from '#/queries/me';
import { findOwnReview, ownReviews } from '#/queries/reviews';

export interface AlertDismissedRecord {
    triggerId?: string;
    midDismissedSemester?: string;
    lastDayDismissedSemester?: string;
    postSemesterDismissed?: string;
    firstDayDismissedSemester?: string;
    midOpenCount?: number;
    midOpenSemester?: string;
    midSessionId?: string;
    visits?: Record<string, number>;
    closedTokens?: string[];
    closedSession?: string;
}

export function visitCount(record: AlertDismissedRecord, semester: string, session: string) {
    if (record.midOpenSemester !== semester) return undefined;
    return (
        record.visits?.[session] ??
        (record.midSessionId === session ? record.midOpenCount : undefined)
    );
}

export function registerVisit(record: AlertDismissedRecord, semester: string, session: string) {
    if (visitCount(record, semester, session) !== undefined) return record;
    const same = record.midOpenSemester === semester;
    const count = (same ? (record.midOpenCount ?? 0) : 0) + 1;
    const visits = same ? { ...record.visits } : {};
    visits[session] = count;
    return {
        ...record,
        midOpenSemester: semester,
        midOpenCount: count,
        midSessionId: session,
        visits
    };
}

const NO_DISMISSED: AlertDismissedRecord = {};
const dismissedStore = storedValue<AlertDismissedRecord>(
    STORAGE_KEYS.ALERT_DISMISSED,
    NO_DISMISSED
);

export interface AlertProfessorSubject {
    code: string;
    name: string;
    evaluated: boolean;
}

export interface AlertProfessorItem {
    siape: number;
    name: string;
    photo: string | null;
    subjects: AlertProfessorSubject[];
    evaluatedCount: number;
    pendingCount: number;
    evaluated: boolean;
}

export type AlertMode = 'manual' | 'mid' | 'last_day' | 'post_semester' | 'first_day';

export interface AlertEvaluationResult {
    show: boolean;
    mode: AlertMode | null;
    title: string;
    message: string;
    periodLabel: 'atuais' | 'do semestre anterior';
    semesterLabel?: string;
    professors: AlertProfessorItem[];
    totalSubjects: number;
    evaluatedSubjects: number;
    pendingCount: number;
}

const isRegularSemester = (semester: string) => /\.[12]$/.test(semester);

/** O convite do primeiro dia é só de semestre regular: o verão não abre um semestre novo. */
function startsRegularSemester({ semester, classes }: SemesterCalendar, today: string) {
    return today === classes.start && isRegularSemester(semester);
}

/** Último semestre regular (.1/.2) cujas aulas já terminaram antes de `today`. */
export function lastEndedRegularSemester(
    today: string,
    custom?: Record<string, SemesterCalendar>
): string | undefined {
    if (!today) return undefined;
    return listSemesters(custom)
        .filter((item) => isRegularSemester(item.semester) && item.classes.end < today)
        .toSorted((a, b) => b.classes.end.localeCompare(a.classes.end))[0]?.semester;
}

/** Verdadeiro entre o fim das aulas de um semestre regular e o início do próximo regular. */
export function isPostSemesterWindow(
    today: string,
    custom?: Record<string, SemesterCalendar>
): boolean {
    if (!today) return false;
    const regulars = listSemesters(custom).filter((item) => isRegularSemester(item.semester));
    const ended = regulars
        .filter((item) => item.classes.end < today)
        .toSorted((a, b) => b.classes.end.localeCompare(a.classes.end))[0];
    if (!ended) return false;
    const activeRegular = regulars.some(
        (item) => item.classes.start <= today && today <= item.classes.end
    );
    return !activeRegular;
}

const EXCLUDED_STATUSES = new Set(['trancado', 'denied', 'pending_enrollment']);
const filterValidClassrooms = (list: Classroom[]) =>
    list.filter((item) => !item.status || !EXCLUDED_STATUSES.has(item.status));

const subscribeNothing = () => () => {};
const isClient = () => true;
const isServer = () => false;

let memorySessionId: string | undefined;
function browserSessionId(): string {
    if (typeof window === 'undefined') return '';
    const key = 'followw:semester-alert-session';
    try {
        const existing = sessionStorage.getItem(key);
        if (existing) return existing;
        const id = crypto.randomUUID();
        sessionStorage.setItem(key, id);
        return id;
    } catch {}
    return (memorySessionId ??= crypto.randomUUID());
}

const brasiliaToday = () =>
    new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(new Date());

function currentCalendarForDate(
    today: string,
    custom?: Record<string, SemesterCalendar>
): SemesterCalendar | undefined {
    const semesters = listSemesters(custom);
    return semesters.find((item) => item.period.start <= today && today <= item.period.end);
}

/** Agrupa docentes por SIAPE reunindo todas as matérias ministradas no conjunto de turmas. */
export function collectCurrentProfessors(
    classrooms: Classroom[],
    reviews: Record<string, { subject?: string | null }>
): AlertProfessorItem[] {
    const bySiape = new Map<number, AlertProfessorItem>();
    for (const classroom of classrooms) {
        const subjectCode = classroom.subject.code;
        for (const prof of classroom.professors) {
            if (prof.siape == null) continue;
            let entry = bySiape.get(prof.siape);
            if (!entry) {
                entry = {
                    siape: prof.siape,
                    name: prof.name,
                    photo: prof.photo ?? null,
                    subjects: [],
                    evaluatedCount: 0,
                    pendingCount: 0,
                    evaluated: true
                };
                bySiape.set(prof.siape, entry);
            }
            if (!entry.subjects.some((item) => item.code === subjectCode)) {
                const evaluated = Boolean(findOwnReview(reviews, prof.siape, subjectCode));
                entry.subjects.push({
                    code: subjectCode,
                    name: classroom.subject.name,
                    evaluated
                });
                if (evaluated) entry.evaluatedCount++;
                else entry.pendingCount++;
                entry.evaluated = entry.pendingCount === 0;
            }
        }
    }
    return [...bySiape.values()];
}

/** Tempo de espera, após abrir o app, antes de buscar o histórico completo de turmas. */
const ALL_CLASSROOMS_DELAY_MS = 4000;

/** Junta as turmas abertas com as já encerradas do mesmo semestre, sem repetir nem pegar trancadas. */
export function mergeSemesterClassrooms(
    open: Classroom[],
    all: Classroom[],
    semester: string
): Classroom[] {
    if (!semester) return open;
    const seen = new Set(open.map((item) => item.id));
    const finished = filterValidClassrooms(all).filter(
        (item) => item.semester === semester && !seen.has(item.id)
    );
    return [...open, ...finished];
}

function summarize(professors: AlertProfessorItem[]) {
    const totalSubjects = professors.reduce((sum, item) => sum + item.subjects.length, 0);
    const evaluatedSubjects = professors.reduce((sum, item) => sum + item.evaluatedCount, 0);
    return {
        totalSubjects,
        evaluatedSubjects,
        pendingCount: totalSubjects - evaluatedSubjects
    };
}

const emptyResult = (professors: AlertProfessorItem[]): AlertEvaluationResult => ({
    show: false,
    mode: null,
    title: '',
    message: '',
    periodLabel: 'atuais',
    professors,
    ...summarize(professors)
});

function pickTargetProfessors({
    target,
    currentProfessors,
    currentSemester,
    previousProfessors,
    previousSemester
}: {
    target: 'auto' | 'current' | 'previous';
    currentProfessors: AlertProfessorItem[];
    currentSemester?: string;
    previousProfessors: AlertProfessorItem[];
    previousSemester?: string;
}) {
    if (target === 'previous') {
        return {
            periodLabel: 'do semestre anterior' as const,
            semesterLabel: previousSemester,
            professors: previousProfessors
        };
    }
    if (target === 'current') {
        return {
            periodLabel: 'atuais' as const,
            semesterLabel: currentSemester,
            professors: currentProfessors
        };
    }
    if (currentProfessors.length > 0) {
        return {
            periodLabel: 'atuais' as const,
            semesterLabel: currentSemester,
            professors: currentProfessors
        };
    }
    if (previousProfessors.length > 0) {
        return {
            periodLabel: 'do semestre anterior' as const,
            semesterLabel: previousSemester,
            professors: previousProfessors
        };
    }
    return {
        periodLabel: 'atuais' as const,
        semesterLabel: currentSemester,
        professors: currentProfessors
    };
}

/** Decide se e qual das versões do alerta deve abrir neste acesso. */
export function evaluateSemesterAlert({
    alert,
    progress,
    currentCalendar,
    today = '',
    classrooms,
    previousClassrooms = [],
    previousSemester,
    isPostSemester = false,
    reviews,
    dismissed,
    closedInSession,
    midOpenCount = 1
}: {
    alert: SemesterAlertConfig;
    progress: { semester: string; percent: number } | undefined;
    currentCalendar?: SemesterCalendar;
    today?: string;
    classrooms: Classroom[];
    previousClassrooms?: Classroom[];
    previousSemester?: string;
    isPostSemester?: boolean;
    reviews: Record<string, { subject?: string | null }>;
    dismissed: AlertDismissedRecord;
    closedInSession: boolean;
    midOpenCount?: number;
}): AlertEvaluationResult {
    const currentProfessors = collectCurrentProfessors(classrooms, reviews);
    const previousProfessors = collectCurrentProfessors(previousClassrooms, reviews);
    const currentStats = summarize(currentProfessors);
    const previousStats = summarize(previousProfessors);
    const currentSemester = currentCalendar?.semester ?? progress?.semester;
    const targetMode = alert.target_semester ?? 'auto';

    if (!alert.enabled || closedInSession) {
        return emptyResult(currentProfessors);
    }

    if (alert.always_on) {
        const picked = pickTargetProfessors({
            target: targetMode,
            currentProfessors,
            currentSemester,
            previousProfessors,
            previousSemester
        });
        return {
            show: true,
            mode: 'manual',
            title: alert.title,
            message: alert.message,
            periodLabel: picked.periodLabel,
            semesterLabel: picked.semesterLabel,
            professors: picked.professors,
            ...summarize(picked.professors)
        };
    }

    const isFirstDay = Boolean(currentCalendar && startsRegularSemester(currentCalendar, today));
    const isLastDay = Boolean(currentCalendar && today && today === currentCalendar.classes.end);

    // 1) Primeiro dia letivo do próximo semestre -> avalia professores do semestre anterior.
    if (
        isFirstDay &&
        currentCalendar &&
        alert.first_day_enabled &&
        dismissed.firstDayDismissedSemester !== currentCalendar.semester &&
        previousProfessors.length > 0 &&
        previousStats.pendingCount > 0
    ) {
        return {
            show: true,
            mode: 'first_day',
            title: alert.first_day_title,
            message: alert.first_day_message,
            periodLabel: 'do semestre anterior',
            semesterLabel: previousSemester,
            professors: previousProfessors,
            ...previousStats
        };
    }

    // 2) Último dia letivo do semestre atual -> avalia professores do semestre atual.
    if (
        isLastDay &&
        currentCalendar &&
        alert.last_day_enabled &&
        dismissed.lastDayDismissedSemester !== currentCalendar.semester &&
        currentProfessors.length > 0 &&
        currentStats.pendingCount > 0
    ) {
        return {
            show: true,
            mode: 'last_day',
            title: alert.last_day_title,
            message: alert.last_day_message,
            periodLabel: 'atuais',
            semesterLabel: currentCalendar.semester,
            professors: currentProfessors,
            ...currentStats
        };
    }

    // 3) Disparo manual pelo admin (segue target_semester: auto / current / previous).
    const manualTriggered = Boolean(alert.triggered_at) || alert.trigger_id !== 'default';
    if (manualTriggered && dismissed.triggerId !== alert.trigger_id) {
        const picked = pickTargetProfessors({
            target: targetMode,
            currentProfessors,
            currentSemester,
            previousProfessors,
            previousSemester
        });
        const pickedStats = summarize(picked.professors);
        if (picked.professors.length > 0 && pickedStats.pendingCount > 0) {
            return {
                show: true,
                mode: 'manual',
                title: alert.title,
                message: alert.message,
                periodLabel: picked.periodLabel,
                semesterLabel: picked.semesterLabel,
                professors: picked.professors,
                ...pickedStats
            };
        }
    }

    // 4) Pós-semestre / recesso (incluindo verão) -> avalia professores do último semestre regular encerrado.
    if (
        isPostSemester &&
        !isFirstDay &&
        !isLastDay &&
        (alert.post_semester_enabled ?? true) &&
        previousSemester &&
        dismissed.postSemesterDismissed !== previousSemester &&
        previousProfessors.length > 0 &&
        previousStats.pendingCount > 0
    ) {
        return {
            show: true,
            mode: 'post_semester',
            title: alert.post_semester_title ?? 'Semestre encerrado: avalie seus professores',
            message:
                alert.post_semester_message ??
                'As aulas do último semestre terminaram! Avalie seus professores de forma anônima e ajude os próximos estudantes.',
            periodLabel: 'do semestre anterior',
            semesterLabel: previousSemester,
            professors: previousProfessors,
            ...previousStats
        };
    }

    // 5) Metade do semestre (>= 50%) com cadência determinística a cada N aberturas.
    const step = Math.max(1, alert.mid_semester_every_n || 3);
    const matchesCadence = (Math.max(1, midOpenCount) - 1) % step === 0;
    const midEligible =
        alert.mid_semester_enabled &&
        progress != null &&
        progress.percent >= 50 &&
        !isLastDay &&
        !isFirstDay &&
        !isPostSemester &&
        dismissed.midDismissedSemester !== progress.semester &&
        matchesCadence &&
        currentProfessors.length > 0 &&
        currentStats.pendingCount > 0;

    if (midEligible) {
        return {
            show: true,
            mode: 'mid',
            title: alert.mid_semester_title,
            message: alert.mid_semester_message,
            periodLabel: 'atuais',
            semesterLabel: progress.semester,
            professors: currentProfessors,
            ...currentStats
        };
    }

    return emptyResult(currentProfessors);
}

const MODE_BADGES: Record<AlertMode, string> = {
    manual: 'Participação na comunidade',
    mid: 'Metade do semestre',
    last_day: 'Último dia do semestre',
    post_semester: 'Semestre encerrado',
    first_day: 'Semestre anterior'
};

const CARD_BUTTON =
    'group flex w-full min-w-0 items-center gap-3 rounded-2xl border bg-card px-3 py-2.5 text-left transition-colors outline-none hover:border-primary/40 hover:bg-muted/50 focus-visible:ring-3 focus-visible:ring-ring/50 active:bg-muted/70';

function StatusPill({ done, label }: { done: boolean; label: string }) {
    const Icon = done ? Check : X;
    return (
        <span
            className={cn(
                'inline-flex w-fit shrink-0 items-center gap-1 rounded-full px-2 py-0.5 text-xs font-medium',
                done ? 'bg-success/10 text-success' : 'bg-destructive/10 text-destructive'
            )}
        >
            <Icon className="size-3" aria-hidden="true" />
            {label}
        </span>
    );
}

function professorStatus({ evaluated, evaluatedCount, subjects }: AlertProfessorItem) {
    const count = subjects.length > 1 ? `${evaluatedCount}/${subjects.length}` : null;
    if (evaluated) return count ?? 'Avaliado';
    return count ? `Pendente (${count})` : 'Pendente';
}

/** Um docente por cartão, com cada matéria na própria linha e o que ainda falta avaliar. */
function ProfessorCard({
    professor,
    onClick
}: {
    professor: AlertProfessorItem;
    onClick: () => void;
}) {
    const multiSubject = professor.subjects.length > 1;
    return (
        <button type="button" onClick={onClick} className={cn(CARD_BUTTON, 'h-full')}>
            <PersonPhoto src={professor.photo} size="md" />
            <span className="flex min-w-0 flex-1 flex-col gap-1">
                <span className="text-sm leading-snug font-semibold break-words">
                    {professor.name}
                </span>
                <span className="flex min-w-0 flex-col gap-0.5">
                    {professor.subjects.map((subject) => (
                        <span
                            key={subject.code}
                            className="flex min-w-0 items-start gap-1.5 text-xs text-muted-foreground"
                        >
                            {multiSubject &&
                                (subject.evaluated ? (
                                    <Check
                                        className="mt-0.5 size-3 shrink-0 text-success"
                                        aria-hidden="true"
                                    />
                                ) : (
                                    <Circle className="mt-0.5 size-3 shrink-0" aria-hidden="true" />
                                ))}
                            <span className="line-clamp-2 min-w-0">
                                {subject.code} · {subject.name}
                            </span>
                        </span>
                    ))}
                </span>
                <StatusPill done={professor.evaluated} label={professorStatus(professor)} />
            </span>
            <ChevronRight
                className="size-4 shrink-0 text-muted-foreground transition-transform group-hover:translate-x-0.5"
                aria-hidden="true"
            />
        </button>
    );
}

export function SemesterAlertPrompt() {
    const { data: user } = useQuery(meQueryOptions);
    // a vez de cada pop-up é decidida dentro de AccountSemesterAlert, pela prioridade do painel
    return user ? <AccountSemesterAlert key={user.registration} /> : null;
}

function AccountSemesterAlert() {
    const hydrated = useSyncExternalStore(subscribeNothing, isClient, isServer);
    const { data: user } = useQuery(meQueryOptions);
    const { alert: configured, calendar } = useAppConfig();
    // com as avaliações pausadas, o convite para avaliar levaria a uma recusa
    const reviewsPaused = useFeaturePaused('reviews');
    const alert = configured && {
        ...configured,
        enabled: configured.enabled && !reviewsPaused
    };
    const refreshing = useIsFetching({ queryKey: appConfigQueryOptions.queryKey }) > 0;
    const [today, setToday] = useState(brasiliaToday);
    useEffect(() => {
        const update = () => setToday(brasiliaToday());
        const timer = setInterval(update, 60_000);
        window.addEventListener('focus', update);
        return () => {
            clearInterval(timer);
            window.removeEventListener('focus', update);
        };
    }, []);
    const currentCalendar = hydrated ? currentCalendarForDate(today, calendar) : undefined;
    const isFirstDay = Boolean(currentCalendar && startsRegularSemester(currentCalendar, today));

    const alertActive = Boolean(user && alert?.enabled);
    const classroomsQuery = useQuery({
        ...classroomsQueryOptions,
        enabled: alertActive
    });
    // O histórico inteiro é pesado: espera a abertura do app assentar para não disputar a
    // vez com a navegação (Início, Turmas, Cardápio) nos primeiros segundos.
    const [settledAfterOpen, setSettledAfterOpen] = useState(false);
    useEffect(() => {
        if (!alertActive) return undefined;
        const timer = setTimeout(() => setSettledAfterOpen(true), ALL_CLASSROOMS_DELAY_MS);
        return () => clearTimeout(timer);
    }, [alertActive]);
    const allClassroomsQuery = useQuery({
        ...allClassroomsQueryOptions,
        // a lista básica só traz turmas ainda abertas: as já encerradas ficam em "todas"
        enabled: alertActive && settledAfterOpen
    });
    const reviews = useSyncExternalStore(
        ownReviews.subscribe,
        ownReviews.getSnapshot,
        ownReviews.getServerSnapshot
    );
    const dismissed = useSyncExternalStore(
        dismissedStore.subscribe,
        dismissedStore.getSnapshot,
        dismissedStore.getServerSnapshot
    );

    const [sessionId] = useState(browserSessionId);
    const [subjectPickerProf, setSubjectPickerProf] = useState<AlertProfessorItem | null>(null);
    const [reviewTarget, setReviewTarget] = useState<{
        professor: AlertProfessorItem;
        subjectCode: string;
    } | null>(null);
    const [suppressShareFallback, setSuppressShareFallback] = useState(false);

    const ready =
        hydrated &&
        Boolean(user) &&
        Boolean(alert) &&
        !classroomsQuery.isPending &&
        !allClassroomsQuery.isPending;
    const progress = ready ? semesterProgress(today, calendar) : undefined;
    const lastEnded = hydrated ? lastEndedRegularSemester(today, calendar) : undefined;
    const isPostSemester = hydrated ? isPostSemesterWindow(today, calendar) : false;
    const currentSemesterName = currentCalendar?.semester ?? progress?.semester ?? '';
    const previousSemesterName =
        lastEnded ?? (currentSemesterName ? previousRegularSemester(currentSemesterName) : '');
    const currentClassrooms = mergeSemesterClassrooms(
        classroomsQuery.data ?? [],
        allClassroomsQuery.data ?? [],
        currentSemesterName
    );
    const previousClassrooms = previousSemesterName
        ? filterValidClassrooms(
              mergeSemesterClassrooms(
                  (classroomsQuery.data ?? []).filter((c) => c.semester === previousSemesterName),
                  allClassroomsQuery.data ?? [],
                  previousSemesterName
              )
          )
        : [];

    // Avança a cadência determinística no máximo 1x por sessão do navegador ao atingir 50%+.
    useEffect(() => {
        if (
            !ready ||
            !alert?.enabled ||
            !alert.mid_semester_enabled ||
            !progress ||
            progress.percent < 50
        )
            return;
        if (visitCount(dismissed, progress.semester, sessionId) !== undefined) return;
        const current = dismissedStore.getSnapshot();
        const next = registerVisit(current, progress.semester, sessionId);
        if (current !== next) dismissedStore.set(next);
    }, [alert?.enabled, alert?.mid_semester_enabled, dismissed, progress, ready, sessionId]);

    const manualTriggered = Boolean(
        alert && (Boolean(alert.triggered_at) || alert.trigger_id !== 'default')
    );
    const modeToken = alert?.always_on
        ? `test:${alert.trigger_id}:${alert.target_semester ?? 'auto'}`
        : isFirstDay
          ? `first:${currentSemesterName}`
          : currentCalendar && today === currentCalendar.classes.end
            ? `last:${currentSemesterName}`
            : manualTriggered && alert
              ? alert.trigger_id
              : isPostSemester && previousSemesterName
                ? `post:${previousSemesterName}`
                : 'mid';
    const sessionToken = `${sessionId}:${currentSemesterName}:${modeToken}`;
    const closedInSession =
        dismissed.closedSession === sessionToken ||
        Boolean(dismissed.closedTokens?.includes(sessionToken));
    const visit = progress ? visitCount(dismissed, progress.semester, sessionId) : undefined;
    const cadenceReady =
        !alert?.enabled ||
        !alert.mid_semester_enabled ||
        !progress ||
        progress.percent < 50 ||
        visit !== undefined;

    const evaluation =
        ready && cadenceReady && alert
            ? evaluateSemesterAlert({
                  alert,
                  progress,
                  currentCalendar,
                  today,
                  classrooms: currentClassrooms,
                  previousClassrooms,
                  previousSemester: previousSemesterName || undefined,
                  isPostSemester,
                  reviews,
                  dismissed,
                  closedInSession,
                  midOpenCount: visit ?? 1
              })
            : null;

    // Aguarda a primeira atualização do cache antes de escolher entre os dois diálogos.
    const settling = refreshing || classroomsQuery.isFetching || allClassroomsQuery.isFetching;
    const [stable, setStable] = useState(false);
    useEffect(() => {
        if (stable || !ready || !cadenceReady || settling) return undefined;
        const timer = setTimeout(() => setStable(true), 250);
        return () => clearTimeout(timer);
    }, [ready, cadenceReady, settling, stable]);

    const alertWants = Boolean(evaluation?.show) && !closedInSession && stable;
    const slot = useSyncExternalStore(
        popupSlot.subscribe,
        popupSlot.getSnapshot,
        popupSlot.getServerSnapshot
    );
    const waiting = blocked(slot, 'alert');
    const alertShowing = alertWants && !waiting;
    useEffect(() => {
        popupSlot.want('alert', alertWants);
        return () => popupSlot.want('alert', false);
    }, [alertWants]);
    useEffect(() => {
        popupSlot.set('alert', alertShowing);
        return () => popupSlot.set('alert', false);
    }, [alertShowing]);

    if (!evaluation || !alert || !stable) {
        return null;
    }
    // Espera a vez: outro pop-up aberto ou de prioridade maior. Mas não com a avaliação do docente
    // aberta: ela é uma janela e, ao abrir, faz este aviso esperar; se ele sumisse junto, a janela
    // sumiria também, o aviso voltaria e abriria a janela de novo, em ciclo, até a tela de erro.
    if (evaluation.show && waiting && !reviewTarget) return null;

    const closeSession = (next = dismissed) => {
        dismissedStore.set({
            ...next,
            closedSession: sessionToken,
            closedTokens: [
                ...(next.closedTokens ?? []).filter((t) => t !== sessionToken).slice(-63),
                sessionToken
            ]
        });
        setSuppressShareFallback(true);
    };

    const dismissPermanently = () => {
        const next: AlertDismissedRecord = { ...dismissed };
        if (evaluation.mode === 'first_day' && currentSemesterName) {
            next.firstDayDismissedSemester = currentSemesterName;
        } else if (evaluation.mode === 'post_semester' && previousSemesterName) {
            next.postSemesterDismissed = previousSemesterName;
        } else if (evaluation.mode === 'last_day' && currentSemesterName) {
            next.lastDayDismissedSemester = currentSemesterName;
        } else if (evaluation.mode === 'mid' && progress) {
            next.midDismissedSemester = progress.semester;
        } else {
            next.triggerId = alert.trigger_id;
        }
        closeSession(next);
    };

    if (!evaluation.show) {
        return !alert.enabled || suppressShareFallback || closedInSession ? null : <SharePrompt />;
    }

    const openProfessor = (prof: AlertProfessorItem) => {
        if (prof.subjects.length === 1 && prof.subjects[0]) {
            setReviewTarget({ professor: prof, subjectCode: prof.subjects[0].code });
            return;
        }
        setSubjectPickerProf(prof);
    };

    const activePickerProf =
        subjectPickerProf &&
        (evaluation.professors.find((item) => item.siape === subjectPickerProf.siape) ??
            subjectPickerProf);

    return (
        <>
            {/* Só um diálogo modal por vez: com a avaliação aberta por cima, os de baixo se escondem
                (o estado fica guardado) e voltam quando ela fecha. Empilhar os três travava a tela. */}
            <Dialog
                open={!reviewTarget && !activePickerProf}
                onOpenChange={(open) => {
                    if (!open && !reviewTarget && !activePickerProf) closeSession();
                }}
            >
                <DialogContent
                    automatic
                    className="viewport-dialog flex w-[calc(100vw-2rem)] max-w-[32rem] min-w-0 flex-col overflow-x-hidden overflow-y-auto desk:max-w-2xl forced-mobile:max-w-[min(calc(100vw-2rem),26rem)]"
                >
                    <DialogHeader className="min-w-0 gap-3 pr-7">
                        <div className="flex min-w-0 items-center gap-2.5 text-primary">
                            <span className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-primary/10">
                                <Bell className="size-4" aria-hidden="true" />
                            </span>
                            <span className="min-w-0 text-xs font-semibold tracking-wide uppercase">
                                {evaluation.mode
                                    ? MODE_BADGES[evaluation.mode]
                                    : MODE_BADGES.manual}
                            </span>
                        </div>
                        <div className="flex min-w-0 flex-col gap-1.5">
                            <DialogTitle className="text-lg leading-snug font-semibold break-words">
                                {evaluation.title}
                            </DialogTitle>
                            <DialogDescription className="break-words">
                                {evaluation.message}
                            </DialogDescription>
                        </div>
                    </DialogHeader>

                    <div className="flex min-w-0 flex-col gap-2.5">
                        <p className="text-xs font-medium text-muted-foreground">
                            Docentes das suas turmas {evaluation.periodLabel}
                            {evaluation.semesterLabel ? ` · ${evaluation.semesterLabel}` : ''} (
                            {evaluation.evaluatedSubjects}/{evaluation.totalSubjects} avaliada
                            {evaluation.totalSubjects === 1 ? '' : 's'})
                        </p>
                        {evaluation.totalSubjects > 0 && (
                            <div aria-hidden="true" className="h-1.5 rounded-full bg-muted">
                                <div
                                    className="h-full rounded-full bg-primary transition-[width]"
                                    style={{
                                        width: `${(evaluation.evaluatedSubjects / evaluation.totalSubjects) * 100}%`
                                    }}
                                />
                            </div>
                        )}
                        {evaluation.professors.length === 0 ? (
                            <p className="rounded-2xl border border-dashed p-3 text-xs text-muted-foreground">
                                {evaluation.periodLabel === 'do semestre anterior'
                                    ? 'Nenhum docente encontrado para o último semestre encerrado.'
                                    : 'Nenhum docente vinculado às suas turmas foi encontrado.'}
                            </p>
                        ) : (
                            <ul
                                className={cn(
                                    'grid min-w-0 grid-cols-1 gap-2',
                                    evaluation.professors.length > 1 && 'desk:grid-cols-2'
                                )}
                            >
                                {evaluation.professors.map((prof) => (
                                    <li key={prof.siape} className="min-w-0">
                                        <ProfessorCard
                                            professor={prof}
                                            onClick={() => openProfessor(prof)}
                                        />
                                    </li>
                                ))}
                            </ul>
                        )}
                    </div>

                    <div className="min-w-0 rounded-2xl border bg-muted/30 p-3">
                        <ShareStatisticsSetting />
                        <ShareStatisticsExplanation />
                    </div>

                    {/* Fica à vista enquanto a lista rola: fechar não depende de chegar ao fim. */}
                    <DialogFooter className="sticky -bottom-4 z-10 flex-row flex-wrap items-center justify-end gap-2 bg-popover sm:justify-between">
                        {!alert.always_on && (
                            <Button
                                type="button"
                                variant="ghost"
                                size="sm"
                                onClick={dismissPermanently}
                            >
                                Não mostrar novamente
                            </Button>
                        )}
                        <Button type="button" className="ml-auto" onClick={() => closeSession()}>
                            Fechar
                        </Button>
                    </DialogFooter>
                </DialogContent>
            </Dialog>

            {activePickerProf && (
                <Dialog
                    open={!reviewTarget}
                    onOpenChange={(open) => {
                        if (!open) setSubjectPickerProf(null);
                    }}
                >
                    <DialogContent
                        automatic
                        className="viewport-dialog flex w-[calc(100vw-2rem)] max-w-[30rem] min-w-0 flex-col overflow-x-hidden overflow-y-auto desk:max-w-md forced-mobile:max-w-[min(calc(100vw-2rem),26rem)]"
                    >
                        <DialogHeader className="min-w-0 pr-7">
                            <DialogTitle className="break-words">
                                Escolha a matéria para avaliar
                            </DialogTitle>
                            <DialogDescription className="break-words">
                                {activePickerProf.name} ministra {activePickerProf.subjects.length}{' '}
                                matérias com você. Selecione qual deseja avaliar:
                            </DialogDescription>
                        </DialogHeader>
                        <ul className="flex min-w-0 flex-col gap-2">
                            {activePickerProf.subjects.map((sub) => (
                                <li key={sub.code} className="min-w-0">
                                    <button
                                        type="button"
                                        onClick={() =>
                                            setReviewTarget({
                                                professor: activePickerProf,
                                                subjectCode: sub.code
                                            })
                                        }
                                        className={CARD_BUTTON}
                                    >
                                        <span className="flex min-w-0 flex-1 flex-col gap-1">
                                            <span className="text-sm font-semibold">
                                                {sub.code}
                                            </span>
                                            <span className="text-xs break-words text-muted-foreground">
                                                {sub.name}
                                            </span>
                                            <StatusPill
                                                done={sub.evaluated}
                                                label={sub.evaluated ? 'Avaliado' : 'Pendente'}
                                            />
                                        </span>
                                        <ChevronRight
                                            className="size-4 shrink-0 text-muted-foreground transition-transform group-hover:translate-x-0.5"
                                            aria-hidden="true"
                                        />
                                    </button>
                                </li>
                            ))}
                        </ul>
                        <DialogFooter>
                            <Button
                                type="button"
                                variant="ghost"
                                onClick={() => setSubjectPickerProf(null)}
                            >
                                Voltar
                            </Button>
                        </DialogFooter>
                    </DialogContent>
                </Dialog>
            )}

            {reviewTarget && (
                <ReviewDialog
                    professors={[
                        { siape: reviewTarget.professor.siape, name: reviewTarget.professor.name }
                    ]}
                    subject={reviewTarget.subjectCode}
                    open
                    onOpenChange={(open) => {
                        if (!open) setReviewTarget(null);
                    }}
                />
            )}
        </>
    );
}
