import { CalendarClock } from 'lucide-react';

import { SectionHeader } from '#/components/SectionHeader';
import { Card } from '#/components/ui/card';
import { relativeDays } from '#/lib/agenda';
import { semesterStats } from '#/lib/semester-stats';

const dateLabel = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}`;
const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/** Estatísticas do semestre, sempre no fim do calendário, mesmo em dia sem aula nem evento. */
export function SemesterStats({ date, today }: { date: string; today: string }) {
    const stats = semesterStats(date);
    if (!stats) return null;
    return (
        <section aria-label="Estatísticas do semestre">
            <SectionHeader title="Estatísticas do semestre" />
            <Card size="sm" className="gap-3">
                <div className="flex items-start gap-3 px-3 pt-1">
                    <span className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary">
                        <CalendarClock className="size-4" aria-hidden="true" />
                    </span>
                    <div className="min-w-0">
                        <p className="text-sm font-semibold">
                            {stats.semester}
                            {date !== today && (
                                <span className="font-normal text-muted-foreground">
                                    {' '}
                                    · visto em {dateLabel(date)}
                                </span>
                            )}
                        </p>
                        <p className="text-xs text-muted-foreground">
                            {stats.upcoming
                                ? `As aulas começam em ${dateLabel(stats.classesStart)}, ${relativeDays(stats.daysToStart).toLowerCase()}.`
                                : `Semana ${stats.week} de ${stats.weeks} · aulas até ${dateLabel(stats.classesEnd)}`}
                        </p>
                    </div>
                </div>
                {!stats.upcoming && (
                    <div className="px-3">
                        <progress
                            aria-label="Andamento do semestre"
                            value={stats.percent}
                            max={100}
                            className="h-1.5 w-full overflow-hidden rounded-full bg-muted accent-primary [&::-moz-progress-bar]:bg-primary [&::-webkit-progress-bar]:bg-muted [&::-webkit-progress-value]:bg-primary"
                        />
                        <p className="mt-1 text-xs text-muted-foreground">
                            {stats.percent}% do período de aulas
                        </p>
                    </div>
                )}
                <dl className="grid grid-cols-2 divide-x divide-border border-t border-border">
                    <div className="px-3 py-2">
                        <dt className="text-xs text-muted-foreground">Fim das aulas</dt>
                        <dd className="text-lg font-semibold text-primary tabular-nums">
                            {plural(stats.daysToClassesEnd, 'dia', 'dias')}
                        </dd>
                    </div>
                    <div className="px-3 py-2">
                        <dt className="text-xs text-muted-foreground">Dias de aula restantes</dt>
                        <dd className="text-lg font-semibold text-primary tabular-nums">
                            {stats.lessonDaysLeft}
                        </dd>
                    </div>
                </dl>
                {stats.next.length > 0 && (
                    <ul className="flex flex-col gap-1 border-t border-border px-3 pt-2 pb-1">
                        {stats.next.map((item) => (
                            <li
                                key={`${item.name}-${item.date}`}
                                className="flex items-baseline justify-between gap-3 text-xs"
                            >
                                <span className="min-w-0 truncate">{item.name}</span>
                                <span className="shrink-0 text-muted-foreground">
                                    {dateLabel(item.date)} · {relativeDays(item.days).toLowerCase()}
                                </span>
                            </li>
                        ))}
                    </ul>
                )}
            </Card>
        </section>
    );
}
