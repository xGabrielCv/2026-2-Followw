import { CalendarDays, CircleCheck, CircleSlash, CircleX, Info, TriangleAlert } from 'lucide-react';
import { useState } from 'react';

import type { AbsenceState } from '#/lib/absence-report';
import type { ClassroomFrequency, Lesson, LessonMarkStatus } from '#/queries/classrooms';

import { FrequencySummary } from '#/components/classroom/FrequencyContent';
import { LessonCalendar } from '#/components/classroom/LessonCalendar';
import { Button } from '#/components/ui/button';
import { Card } from '#/components/ui/card';
import {
    absenceReport,
    simulateExtra,
    unbTable,
    WEEKDAYS,
    type AbsenceReport
} from '#/lib/absence-report';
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
const hoursLabel = (n: number) => plural(n, 'hora-aula', 'horas-aula');
const dateLabel = (iso: string) => iso.slice(0, 10).split('-').toReversed().join('/');

const MARKS: Array<{ status: LessonMarkStatus; label: string; icon: typeof CircleCheck }> = [
    { status: 'presente', label: 'Presença', icon: CircleCheck },
    { status: 'falta', label: 'Falta', icon: CircleX },
    { status: 'cancelada', label: 'Aula cancelada', icon: CircleSlash }
];

const selectable = (lesson: Lesson) => !lesson.marked && lesson.status === 'nao_registrada';

/** O simulador de faltas de uma turma: andamento, calendário de marcações e o relatório completo. */
export function AbsenceReportView({
    data,
    workload,
    onMark
}: {
    data: ClassroomFrequency;
    workload: number | null | undefined;
    onMark: (lessons: Lesson[], status: LessonMarkStatus | null) => void;
}) {
    const report = absenceReport(data, workload);
    const [calendar, setCalendar] = useState(false);
    const [day, setDay] = useState<string | null>(null);
    const dayLessons = day
        ? [...data.lessons, ...data.upcoming].filter(
              (lesson) => lesson.occurred_on.slice(0, 10) === day
          )
        : [];
    const editable = dayLessons.filter(selectable);
    const marked = [...data.lessons, ...data.upcoming].filter((lesson) => lesson.marked);
    const unregistered = data.lessons.filter(selectable);

    return (
        <div className="flex flex-col gap-3">
            <Banner report={report} />
            <FrequencySummary data={data} />

            <p className="flex gap-2 rounded-xl bg-muted p-3 text-xs text-muted-foreground">
                <Info className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
                <span>
                    Se o professor ainda não lançou a frequência no SIGAA, vá registrando aqui as
                    suas presenças e faltas. O simulador soma tudo e refaz as contas na hora. As
                    marcações ficam só neste aparelho.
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
                        lessons={[...data.lessons, ...data.upcoming]}
                        selected={day}
                        onSelect={setDay}
                    />
                    {day && editable.length > 0 && (
                        <fieldset aria-label="Marcar aulas do dia" className="flex flex-wrap gap-2">
                            {MARKS.map((mark) => (
                                <Button
                                    key={mark.status}
                                    variant="outline"
                                    size="sm"
                                    onClick={() => onMark(editable, mark.status)}
                                >
                                    <mark.icon />
                                    {mark.label}
                                </Button>
                            ))}
                        </fieldset>
                    )}
                    {day && editable.length === 0 && (
                        <p className="px-1 text-xs text-muted-foreground">
                            Esse dia não tem aula para marcar (já registrada pelo SIGAA, já marcada
                            ou sem aula).
                        </p>
                    )}
                    <div className="flex flex-wrap gap-2">
                        {unregistered.length > 0 && (
                            <Button
                                variant="ghost"
                                size="xs"
                                onClick={() => onMark(unregistered, 'presente')}
                            >
                                Marcar as {unregistered.length} aulas sem registro como presença
                            </Button>
                        )}
                        {marked.length > 0 && (
                            <Button
                                variant="ghost"
                                size="xs"
                                className="text-muted-foreground"
                                onClick={() => onMark(marked, null)}
                            >
                                Limpar marcações
                            </Button>
                        )}
                    </div>
                </>
            )}

            <ReportCard report={report} />
            {report.limit !== null && <WhatIf report={report} />}
            {report.weekdays.length > 0 && report.limit !== null && <Weekdays report={report} />}
            {report.workload !== null && <UnbTable report={report} />}
        </div>
    );
}

function Banner({ report }: { report: AbsenceReport }) {
    const tone = TONE[report.state];
    if (report.limit === null)
        return (
            <output className="block rounded-xl bg-muted p-3 text-sm text-muted-foreground">
                Esta turma não informa carga horária ou horário, então o limite de faltas não pode
                ser calculado.
            </output>
        );
    const left = report.left ?? 0;
    return (
        <output className={cn('flex gap-3 rounded-xl p-3 text-sm', tone.box)}>
            <TriangleAlert className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
            <div>
                <p className="font-semibold">{tone.title}</p>
                <p className="text-foreground/80">
                    {left < 0
                        ? `Você passou ${hoursLabel(-left)} do limite de ${hoursLabel(report.limit)} (25% da carga horária).`
                        : left === 0
                          ? `Você usou todas as ${hoursLabel(report.limit)} permitidas: qualquer falta nova reprova.`
                          : `Você ainda pode faltar ${hoursLabel(left)}${
                                report.skippableLessons !== null && report.upcomingLessons > 0
                                    ? `, o equivalente a ${plural(report.skippableLessons, 'aula inteira', 'aulas inteiras')}`
                                    : ''
                            }. O limite é de ${hoursLabel(report.limit)} (25% da carga horária).`}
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

function ReportCard({ report }: { report: AbsenceReport }) {
    return (
        <Card size="sm" className="gap-1">
            <h2 className="px-3 pt-1 text-sm font-semibold">Relatório de faltas</h2>
            <dl className="divide-y divide-border px-3">
                {report.workload !== null && (
                    <Fact label="Carga horária" value={`${report.workload}h-aula`} />
                )}
                {report.limit !== null && (
                    <Fact
                        label="Limite de faltas (25%)"
                        value={`${report.limit} ${report.limit === 1 ? 'hora-aula' : 'horas-aula'}`}
                    />
                )}
                <Fact label="Faltas até agora" value={hoursLabel(report.used)} />
                {report.left !== null && (
                    <Fact
                        label="Ainda pode faltar"
                        value={report.left > 0 ? hoursLabel(report.left) : 'nenhuma'}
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
                    value={`${report.upcomingLessons} (${hoursLabel(report.upcomingHours)})`}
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
                            value={`${hoursLabel(report.best.absences)} de falta`}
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
                                    {hoursLabel(report.worst.absences)}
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

function WhatIf({ report }: { report: AbsenceReport }) {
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
                    {plural(extra, 'aula', 'aulas')} ({hoursLabel(extra * report.lessonLength)})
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
                    ? `Você reprovaria por falta: ${hoursLabel(result.absences)} de ${hoursLabel(report.limit ?? 0)} permitidas.`
                    : `Ficaria com ${hoursLabel(result.absences)} de falta${
                          result.left !== null
                              ? ` e ainda poderia faltar ${hoursLabel(result.left)}`
                              : ''
                      }.`}
                {result.percentOfWorkload !== null &&
                    ` Isso é ${result.percentOfWorkload.toLocaleString('pt-BR')}% da carga horária.`}
            </p>
        </Card>
    );
}

function Weekdays({ report }: { report: AbsenceReport }) {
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
                                    ? `Reprova a partir de ${dateLabel(item.failsOn)}, ficando com ${hoursLabel(item.absences)}.`
                                    : `Terminaria com ${hoursLabel(item.absences)} de falta e ainda dentro do limite.`}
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
