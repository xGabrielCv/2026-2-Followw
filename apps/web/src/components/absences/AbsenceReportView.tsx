import {
    CalendarDays,
    CircleCheck,
    CircleSlash,
    CircleX,
    Info,
    ListChecks,
    Save,
    ShieldCheck,
    TriangleAlert
} from 'lucide-react';
import { useState } from 'react';

import type { AbsenceState, AbsenceUnit, Inconsistency } from '#/lib/absence-report';
import type { ClassroomFrequency, Lesson, LessonMarkStatus } from '#/queries/classrooms';

import { FrequencyContent, FrequencySummary } from '#/components/classroom/FrequencyContent';
import { LessonCalendar } from '#/components/classroom/LessonCalendar';
import { TabFilter } from '#/components/TabFilter';
import { Button } from '#/components/ui/button';
import { Card } from '#/components/ui/card';
import {
    Dialog,
    DialogContent,
    DialogDescription,
    DialogHeader,
    DialogTitle
} from '#/components/ui/dialog';
import {
    absenceReport,
    inconsistencies,
    simulateExtra,
    unbTable,
    WEEKDAYS,
    type AbsenceReport
} from '#/lib/absence-report';
import { withMarks } from '#/lib/lesson-marks';
import { cn } from '#/lib/shadcn';

const TONE: Record<AbsenceState, { box: string; title: string }> = {
    seguro: { box: 'bg-primary/10 text-primary', title: 'Frequência tranquila' },
    atencao: { box: 'bg-warning/10 text-warning', title: 'Atenção: pouca margem de faltas' },
    limite: { box: 'bg-warning/15 text-warning', title: 'No limite de faltas' },
    reprovado: {
        box: 'bg-destructive/10 text-destructive',
        title: 'Acima do limite: reprovação por falta (SR)'
    }
};

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
export type Format = (hours: number, round?: 'floor' | 'exact') => string;

/** Faltas em dias (padrão da turma) ou em horas-aula (como o SIGAA lança). */
export function makeFormat(unit: AbsenceUnit, dayLength: number): Format {
    return (hours, round = 'exact') => {
        if (unit === 'hora') return plural(hours, 'hora-aula', 'horas-aula');
        const days = hours / dayLength;
        const value = round === 'floor' ? Math.floor(days) : Math.round(days * 10) / 10;
        return `${value.toLocaleString('pt-BR')} ${value === 1 ? 'dia' : 'dias'}`;
    };
}
const dateLabel = (iso: string) => iso.slice(0, 10).split('-').toReversed().join('/');

const MARKS: Array<{ status: LessonMarkStatus; label: string; icon: typeof CircleCheck }> = [
    { status: 'presente', label: 'Presença', icon: CircleCheck },
    { status: 'falta', label: 'Falta', icon: CircleX },
    { status: 'cancelada', label: 'Aula cancelada', icon: CircleSlash }
];

/** O simulador de faltas de uma turma: andamento, calendário de marcações e o relatório completo. */
type Marks = Record<string, LessonMarkStatus>;

const sameMarks = (a: Marks, b: Marks) => {
    const keys = new Set([...Object.keys(a), ...Object.keys(b)]);
    return [...keys].every((key) => a[key] === b[key]);
};

const MARK_NAME: Record<LessonMarkStatus, string> = {
    presente: 'presença',
    falta: 'falta',
    cancelada: 'aula cancelada'
};

/** O simulador de faltas de uma turma: rascunho de marcações, relatório e aviso de inconsistência. */
export function AbsenceReportView({
    data,
    saved,
    workload,
    defaultUnit = 'dia',
    onSave
}: {
    /** Frequência do SIGAA, sem as marcações aplicadas. */
    data: ClassroomFrequency;
    /** Marcações já salvas neste aparelho. */
    saved: Marks | undefined;
    workload: number | null | undefined;
    defaultUnit?: AbsenceUnit;
    onSave: (marks: Marks) => void;
}) {
    const savedMarks = saved ?? {};
    const [draft, setDraft] = useState<Marks | null>(null);
    const current = draft ?? savedMarks;
    const dirty = draft !== null && !sameMarks(draft, savedMarks);
    const view = withMarks(data, current);
    const report = absenceReport(view, workload);
    const issues = inconsistencies(data, current);
    // até a pessoa escolher, vale a do painel, que pode chegar depois da tela
    const [picked, setPicked] = useState<AbsenceUnit | null>(null);
    const unit = picked ?? defaultUnit;
    const fmt = makeFormat(unit, report.lessonLength);
    const [calendar, setCalendar] = useState(false);
    const [lessonsOpen, setLessonsOpen] = useState(false);
    const [day, setDay] = useState<string | null>(null);

    const everyLesson = [...data.lessons, ...data.upcoming];
    const dayLessons = day
        ? everyLesson.filter((lesson) => lesson.occurred_on.slice(0, 10) === day)
        : [];
    // aula que ainda não aconteceu só pode ser cancelada: presença ou falta nela não entra na conta
    const given = new Set(data.lessons.map((lesson) => lesson.id));
    const markable = (status: LessonMarkStatus) =>
        status === 'cancelada' ? dayLessons : dayLessons.filter((lesson) => given.has(lesson.id));
    const unregistered = data.lessons.filter(
        (lesson) => lesson.status === 'nao_registrada' && current[lesson.id] === undefined
    );
    const apply = (lessons: Lesson[], status: LessonMarkStatus | null) =>
        setDraft((previous) => {
            const next = { ...(previous ?? savedMarks) };
            for (const lesson of lessons) {
                if (status) next[lesson.id] = status;
                else delete next[lesson.id];
            }
            return next;
        });

    return (
        <div className="flex flex-col gap-3">
            <Banner report={report} fmt={fmt} />
            <UnitSwitch unit={unit} onChange={setPicked} />
            <FrequencySummary data={view} />
            <Consistency issues={issues} hasMarks={Object.keys(current).length > 0} />

            {dirty && (
                <div className="flex flex-col gap-2 rounded-xl bg-warning/10 p-3 text-sm">
                    <p className="font-medium text-warning">Simulação ainda não salva</p>
                    <p className="text-xs text-muted-foreground">
                        As marcações abaixo só valem nesta tela. Salve para guardá-las neste
                        aparelho, junto com as de Minhas turmas.
                    </p>
                    <div className="flex flex-wrap gap-2">
                        <Button
                            size="sm"
                            onClick={() => {
                                onSave(draft ?? {});
                                setDraft(null);
                            }}
                        >
                            <Save />
                            Salvar simulação
                        </Button>
                        <Button size="sm" variant="ghost" onClick={() => setDraft(null)}>
                            Descartar
                        </Button>
                    </div>
                </div>
            )}

            <p className="flex gap-2 rounded-xl bg-muted p-3 text-xs text-muted-foreground">
                <Info className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
                <span>
                    Se o professor ainda não lançou a frequência no SIGAA, vá registrando aqui as
                    suas presenças e faltas. O simulador refaz as contas na hora, mas só guarda se
                    você tocar em “Salvar simulação”.
                </span>
            </p>

            <Button
                variant="outline"
                size="sm"
                aria-expanded={calendar}
                onClick={() => {
                    setCalendar(!calendar);
                    setDay(null);
                }}
            >
                <CalendarDays />
                Calendário de frequência
            </Button>
            {calendar && (
                <>
                    <LessonCalendar
                        lessons={[...view.lessons, ...view.upcoming]}
                        selected={day}
                        onSelect={setDay}
                    />
                    {day && dayLessons.length > 0 && (
                        <fieldset aria-label="Marcar aulas do dia" className="flex flex-wrap gap-2">
                            {MARKS.filter((mark) => markable(mark.status).length > 0).map(
                                (mark) => (
                                    <Button
                                        key={mark.status}
                                        variant="outline"
                                        size="sm"
                                        onClick={() => apply(markable(mark.status), mark.status)}
                                    >
                                        <mark.icon />
                                        {mark.label}
                                    </Button>
                                )
                            )}
                        </fieldset>
                    )}
                    {day && dayLessons.length === 0 && (
                        <p className="px-1 text-xs text-muted-foreground">Esse dia não tem aula.</p>
                    )}
                    <div className="flex flex-wrap gap-2">
                        {unregistered.length > 0 && (
                            <Button
                                variant="ghost"
                                size="xs"
                                onClick={() => apply(unregistered, 'presente')}
                            >
                                {unregistered.length === 1
                                    ? 'Marcar a aula sem registro como presença'
                                    : `Marcar as ${unregistered.length} aulas sem registro como presença`}
                            </Button>
                        )}
                        {Object.keys(current).length > 0 && (
                            <Button
                                variant="ghost"
                                size="xs"
                                className="text-muted-foreground"
                                onClick={() => setDraft({})}
                            >
                                Limpar marcações
                            </Button>
                        )}
                    </div>
                </>
            )}

            <Button
                variant="outline"
                size="sm"
                aria-expanded={lessonsOpen}
                onClick={() => setLessonsOpen(!lessonsOpen)}
            >
                <ListChecks />
                Aulas e marcações
            </Button>
            {lessonsOpen && (
                <FrequencyContent
                    data={view}
                    pending={false}
                    lessonsOnly
                    onMark={(lessons, status) => apply(lessons, status)}
                />
            )}

            <ReportCard report={report} fmt={fmt} />
            {report.limit !== null && <WhatIf report={report} fmt={fmt} />}
            {report.weekdays.length > 0 && report.limit !== null && (
                <Weekdays report={report} fmt={fmt} />
            )}
            {report.workload !== null && <UnbTable report={report} />}
        </div>
    );
}

/** Mostra se o que o aluno marcou bate com o que o professor lançou; ao tocar, explica. */
function Consistency({ issues, hasMarks }: { issues: Inconsistency[]; hasMarks: boolean }) {
    const [open, setOpen] = useState(false);
    const bad = issues.length > 0;
    return (
        <>
            <button
                type="button"
                onClick={() => setOpen(true)}
                className={cn(
                    'flex items-center gap-2 rounded-xl px-3 py-2 text-left text-sm font-medium ring-1 ring-inset',
                    bad
                        ? 'bg-warning/10 text-warning ring-warning/30'
                        : 'bg-primary/10 text-primary ring-primary/20'
                )}
            >
                {bad ? (
                    <TriangleAlert className="size-4 shrink-0" aria-hidden="true" />
                ) : (
                    <ShieldCheck className="size-4 shrink-0" aria-hidden="true" />
                )}
                {bad
                    ? `${issues.length} ${issues.length === 1 ? 'inconsistência' : 'inconsistências'} com o SIGAA`
                    : hasMarks
                      ? 'Sem inconsistências com o SIGAA'
                      : 'Sem marcações suas para conferir com o SIGAA'}
            </button>
            <Dialog open={open} onOpenChange={setOpen}>
                <DialogContent className="max-h-[calc(100dvh-2rem)] overflow-y-auto">
                    <DialogHeader>
                        <DialogTitle>
                            {bad ? 'Inconsistência com o SIGAA' : 'Marcações conferidas'}
                        </DialogTitle>
                        <DialogDescription>
                            {bad
                                ? 'O que você marcou aqui é diferente do que o professor lançou. As contas do simulador usam o que está no SIGAA.'
                                : 'Nenhuma das suas marcações contradiz a chamada que o professor lançou no SIGAA.'}
                        </DialogDescription>
                    </DialogHeader>
                    {bad && (
                        <ul className="flex flex-col divide-y divide-border text-sm">
                            {issues.map((item) => (
                                <li key={item.id} className="py-2">
                                    <p className="font-medium tabular-nums">
                                        {dateLabel(item.date)}
                                    </p>
                                    <p className="text-muted-foreground">
                                        Você marcou {MARK_NAME[item.mine]}; o professor lançou{' '}
                                        {item.sigaa === 'falta' ? 'falta' : 'presença'}.
                                    </p>
                                </li>
                            ))}
                        </ul>
                    )}
                    <p className="text-xs text-muted-foreground">
                        Se o lançamento do professor estiver errado, converse com ele ou com a
                        coordenação: o app não altera nada no SIGAA. Para tirar o aviso, limpe a sua
                        marcação nesses dias.
                    </p>
                </DialogContent>
            </Dialog>
        </>
    );
}

function Banner({ report, fmt }: { report: AbsenceReport; fmt: Format }) {
    const tone = TONE[report.state];
    if (report.limit === null)
        return (
            <output className="block rounded-xl bg-muted p-3 text-sm text-muted-foreground">
                Esta turma não informa carga horária ou horário, então o limite de faltas não pode
                ser calculado.
            </output>
        );
    const left = report.left ?? 0;
    const Icon = report.state === 'seguro' ? ShieldCheck : TriangleAlert;
    return (
        <output className={cn('flex gap-3 rounded-xl p-3 text-sm', tone.box)}>
            <Icon className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
            <div>
                <p className="font-semibold">{tone.title}</p>
                <p className="text-foreground/80">
                    {left < 0
                        ? `Você passou ${fmt(-left)} do limite de ${fmt(report.limit, 'floor')} (25% da carga horária).`
                        : left === 0
                          ? `Você usou todas as ${fmt(report.limit, 'floor')} permitidas: qualquer falta nova reprova.`
                          : `Você ainda pode faltar ${fmt(left, 'floor')}${
                                report.skippableLessons !== null && report.upcomingLessons > 0
                                    ? `, o equivalente a ${plural(report.skippableLessons, 'aula inteira', 'aulas inteiras')}`
                                    : ''
                            }. O limite é de ${fmt(report.limit, 'floor')} (25% da carga horária).`}
                </p>
            </div>
        </output>
    );
}

function Fact({ label, value }: { label: string; value: React.ReactNode }) {
    return (
        <div className="flex items-baseline justify-between gap-3 py-2">
            <dt className="text-sm text-muted-foreground">{label}</dt>
            <dd className="text-right text-sm font-medium tabular-nums">{value}</dd>
        </div>
    );
}

function ReportCard({ report, fmt }: { report: AbsenceReport; fmt: Format }) {
    return (
        <Card size="sm" className="gap-1">
            <h2 className="px-3 pt-1 text-sm font-semibold">Relatório de faltas</h2>
            <dl className="divide-y divide-border px-3">
                {report.workload !== null && (
                    <Fact label="Carga horária" value={`${report.workload}h-aula`} />
                )}
                {report.limit !== null && (
                    <Fact label="Limite de faltas (25%)" value={fmt(report.limit, 'floor')} />
                )}
                <Fact label="Faltas até agora" value={fmt(report.used)} />
                {report.left !== null && (
                    <Fact
                        label="Ainda pode faltar"
                        value={report.left > 0 ? fmt(report.left, 'floor') : 'nenhuma'}
                    />
                )}
                {report.percentOfWorkload !== null && (
                    <Fact
                        label="Faltas sobre a carga horária"
                        value={`${report.percentOfWorkload.toLocaleString('pt-BR')}%`}
                    />
                )}
                {report.attendance !== null && (
                    <Fact
                        label="Frequência nas aulas dadas"
                        value={`${report.attendance.toLocaleString('pt-BR')}%`}
                    />
                )}
                <Fact
                    label="Aulas que faltam"
                    value={`${report.upcomingLessons} (${fmt(report.upcomingHours)})`}
                />
                {report.mustAttendLessons !== null && report.limit !== null && (
                    <Fact
                        label="Precisa assistir ainda"
                        value={
                            report.mustAttendLessons > 0
                                ? `${plural(report.mustAttendLessons, 'aula', 'aulas')} das ${report.upcomingLessons}`
                                : 'pode faltar a todas'
                        }
                    />
                )}
                {report.limit !== null && (
                    <>
                        <Fact
                            label="Se assistir a todas as que faltam"
                            value={`${fmt(report.best.absences)} de falta`}
                        />
                        <Fact
                            label="Se faltar a todas as que faltam"
                            value={
                                <span
                                    className={
                                        report.worst.state === 'reprovado'
                                            ? 'text-destructive'
                                            : undefined
                                    }
                                >
                                    {fmt(report.worst.absences)}
                                    {report.worst.state === 'reprovado' ? ' (reprova)' : ''}
                                </span>
                            }
                        />
                    </>
                )}
            </dl>
            <p className="px-3 pb-1 text-xs text-muted-foreground">
                As contas são em horas-aula, como o SIGAA lança a frequência (uma aula de dois
                horários vale 2). A UnB reprova por falta, com menção SR, quem passa de 25% da carga
                horária.
            </p>
        </Card>
    );
}

function WhatIf({ report, fmt }: { report: AbsenceReport; fmt: Format }) {
    const [extra, setExtra] = useState(1);
    const result = simulateExtra(report, extra);
    const tone = TONE[result.state];
    return (
        <Card size="sm" className="gap-2">
            <h2 className="px-3 pt-1 text-sm font-semibold">E se eu faltar mais…</h2>
            <div className="flex items-center justify-between gap-3 px-3">
                <Button
                    variant="outline"
                    size="icon-sm"
                    aria-label="Menos uma aula"
                    disabled={extra <= 0}
                    onClick={() => setExtra(extra - 1)}
                >
                    −
                </Button>
                <span className="text-sm font-medium tabular-nums">
                    {plural(extra, 'aula', 'aulas')} ({fmt(extra * report.lessonLength)})
                </span>
                <Button
                    variant="outline"
                    size="icon-sm"
                    aria-label="Mais uma aula"
                    disabled={extra >= Math.max(report.upcomingLessons, 1)}
                    onClick={() => setExtra(extra + 1)}
                >
                    +
                </Button>
            </div>
            <p className={cn('mx-3 mb-1 rounded-lg p-2 text-sm', tone.box)}>
                {result.left !== null && result.left < 0
                    ? `Você reprovaria por falta: ${fmt(result.absences)} de ${fmt(report.limit ?? 0, 'floor')} permitidas.`
                    : `Ficaria com ${fmt(result.absences)} de falta${
                          result.left !== null
                              ? ` e ainda poderia faltar ${fmt(result.left, 'floor')}`
                              : ''
                      }.`}
                {result.percentOfWorkload !== null &&
                    ` Isso é ${result.percentOfWorkload.toLocaleString('pt-BR')}% da carga horária.`}
            </p>
        </Card>
    );
}

function Weekdays({ report, fmt }: { report: AbsenceReport; fmt: Format }) {
    return (
        <Card size="sm" className="gap-1">
            <h2 className="px-3 pt-1 text-sm font-semibold">Se eu faltar sempre no mesmo dia</h2>
            <ul className="divide-y divide-border px-3">
                {report.weekdays.map((item) => {
                    const failing = item.state === 'reprovado';
                    return (
                        <li key={item.weekday} className="py-2 text-sm">
                            <p className="font-medium capitalize">
                                {WEEKDAYS[item.weekday]}{' '}
                                <span className="font-normal text-muted-foreground">
                                    · {plural(item.lessons, 'aula', 'aulas')}
                                </span>
                            </p>
                            <p className={failing ? 'text-destructive' : 'text-muted-foreground'}>
                                {failing && item.failsOn
                                    ? `Reprova a partir de ${dateLabel(item.failsOn)}, ficando com ${fmt(item.absences)}.`
                                    : `Terminaria com ${fmt(item.absences)} de falta e ainda dentro do limite.`}
                            </p>
                        </li>
                    );
                })}
            </ul>
        </Card>
    );
}

function UnbTable({ report }: { report: AbsenceReport }) {
    const [open, setOpen] = useState(false);
    if (report.workload === null) return null;
    const rows = unbTable(report.workload);
    return (
        <Card size="sm" className="gap-2">
            <Button
                variant="ghost"
                size="sm"
                aria-expanded={open}
                className="justify-start px-3"
                onClick={() => setOpen(!open)}
            >
                Tabela de porcentagem de faltas da UnB ({report.workload}h-aula)
            </Button>
            {open && (
                <div className="max-h-80 overflow-y-auto px-3 pb-2">
                    <table className="w-full text-sm tabular-nums">
                        <thead className="text-left text-xs text-muted-foreground">
                            <tr>
                                <th className="py-1 font-medium">Faltas (horas-aula)</th>
                                <th className="py-1 font-medium">Dias</th>
                                <th className="py-1 text-right font-medium">Do total</th>
                            </tr>
                        </thead>
                        <tbody>
                            {rows.map((row) => {
                                const current =
                                    report.used > 0 &&
                                    row.absences - 2 < report.used &&
                                    report.used <= row.absences;
                                return (
                                    <tr
                                        key={row.absences}
                                        className={cn(
                                            'border-t border-border',
                                            row.reproved && 'text-destructive',
                                            current && 'bg-primary/10 font-semibold'
                                        )}
                                    >
                                        <td className="py-1">
                                            {String(row.absences).padStart(2, '0')}
                                            {current ? ' · você está aqui' : ''}
                                        </td>
                                        <td className="py-1">{row.absences / 2}</td>
                                        <td className="py-1 text-right">
                                            {row.percent}%{row.reproved ? ' · SR' : ''}
                                        </td>
                                    </tr>
                                );
                            })}
                        </tbody>
                    </table>
                </div>
            )}
        </Card>
    );
}

function UnitSwitch({
    unit,
    onChange
}: {
    unit: AbsenceUnit;
    onChange: (unit: AbsenceUnit) => void;
}) {
    return (
        <div className="flex flex-col gap-2 rounded-xl bg-card p-3 shadow-card ring-1 ring-foreground/8">
            <TabFilter
                label="Contar faltas"
                value={unit}
                options={['dia', 'hora'] as const}
                labels={{ dia: 'Por dia de aula', hora: 'Por hora-aula' }}
                onChange={onChange}
            />
            <p className="px-1 text-xs text-muted-foreground">
                {unit === 'dia'
                    ? 'Como a turma costuma contar: cada dia de aula perdido vale 2 horas-aula. Em 60h, 8 dias (16 horas-aula) reprovam, então dá para faltar até 7 dias.'
                    : 'Como o SIGAA lança: cada horário de aula é uma hora-aula. Em 60h, 16 horas-aula de falta passam dos 25% e reprovam.'}
            </p>
        </div>
    );
}
