import { Link } from '@tanstack/react-router';
import { CalendarClock, CalendarDays } from 'lucide-react';

import type { Classroom } from '#/queries/classrooms';

import { eventDate, listSemesters, semesterProgress, upcomingEvents } from '#/calendar';
import { ListCard, Meter } from '#/components/ListCard';
import { buttonVariants } from '#/components/ui/button';
import { formatDuration, weeklyMinutes } from '#/lib/schedule';
import { countdownText, upcomingClasses } from '#/lib/semester-countdown';

const dayMonth = new Intl.DateTimeFormat('pt-BR', {
    day: '2-digit',
    month: '2-digit',
    timeZone: 'UTC'
});
const formatDay = (date: string) => dayMonth.format(new Date(`${date}T00:00:00Z`));

interface SemesterOverviewProps {
    date: string;
    // turmas que o SIGAA dá como atuais; ausentes sem login
    classrooms?: Classroom[];
    action?: React.ReactNode;
    // conta os dias até as aulas de verão (opção do painel)
    countSummer?: boolean;
}

const classesLeft = (days: number) =>
    days === 0
        ? 'último dia de aulas'
        : `${days} ${days === 1 ? 'dia' : 'dias'} até o fim das aulas`;

/** Andamento do semestre, carga semanal e o que vem pela frente no calendário. */
export function SemesterOverview({
    date,
    classrooms,
    action,
    countSummer = false
}: SemesterOverviewProps) {
    const progress = semesterProgress(date);
    const next = upcomingClasses(date, listSemesters());
    const countdown = next && (countSummer || !next.summer) ? next : undefined;
    const events = upcomingEvents(date);
    // entre um semestre e outro o SIGAA ainda lista as turmas do que acabou: elas não são deste
    const shown = countdown?.semester ?? progress?.semester;
    const own = classrooms?.filter(({ semester }) => !shown || semester === shown);
    const load = own && weeklyMinutes(own);
    return (
        <ListCard className="min-w-0 px-4">
            {countdown && (
                <Meter
                    label={`Semestre ${countdown.semester}`}
                    value={0}
                    detail={`${countdownText(countdown)} · ${formatDay(countdown.start)} a ${formatDay(countdown.end)}`}
                />
            )}
            {!countdown && progress && (
                <Meter
                    label={`Semestre ${progress.semester}`}
                    value={progress.percent}
                    detail={
                        progress.week === 0
                            ? `Aulas de ${formatDay(progress.start)} a ${formatDay(progress.end)}`
                            : date > progress.end
                              ? `Aulas encerradas em ${formatDay(progress.end)}`
                              : `Semana ${Math.min(progress.week, progress.weeks)} de ${progress.weeks} · ${classesLeft(progress.daysLeft)}`
                    }
                />
            )}
            {own && own.length > 0 && (
                <dl className="flex flex-col gap-2 py-3 text-sm">
                    <div className="flex items-baseline justify-between gap-2">
                        <dt className="text-muted-foreground">Turmas no semestre</dt>
                        <dd className="font-medium tabular-nums">{own.length}</dd>
                    </div>
                    {load ? (
                        <div className="flex items-baseline justify-between gap-2">
                            <dt className="text-muted-foreground">Aulas por semana</dt>
                            <dd className="font-medium tabular-nums">{formatDuration(load)}</dd>
                        </div>
                    ) : null}
                </dl>
            )}
            {events.length > 0 && (
                <div className="py-3">
                    <h3 className="mb-2 flex items-center gap-1.5 text-sm font-medium">
                        <CalendarClock className="size-3.5 text-primary" aria-hidden="true" />
                        Próximas datas
                    </h3>
                    <ul className="flex flex-col gap-1.5">
                        {events.map((event) => {
                            const when = eventDate(event, date);
                            return (
                                <li
                                    key={`${event.name}-${when}`}
                                    className="flex items-baseline gap-2 text-xs"
                                >
                                    <span className="min-w-12 shrink-0 font-semibold whitespace-nowrap text-primary tabular-nums">
                                        {event.start_date < date ? 'até ' : ''}
                                        {formatDay(when)}
                                    </span>
                                    <span className="min-w-0 text-muted-foreground">
                                        {event.name}
                                    </span>
                                </li>
                            );
                        })}
                    </ul>
                </div>
            )}
            <div className="flex flex-wrap items-center gap-2 py-3">
                <Link
                    to="/calendario"
                    search={{ date }}
                    className={buttonVariants({ variant: 'outline', size: 'sm' })}
                >
                    <CalendarDays aria-hidden="true" />
                    Abrir calendário
                </Link>
                {action}
            </div>
        </ListCard>
    );
}
