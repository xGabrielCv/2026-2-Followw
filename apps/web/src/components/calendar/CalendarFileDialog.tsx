import { CalendarArrowDown } from 'lucide-react';
import { useMemo, useState } from 'react';

import type { AgendaItem } from '#/lib/agenda';
import type { CalendarEntry } from '#/queries/events';

import { Button } from '#/components/ui/button';
import { Checkbox } from '#/components/ui/checkbox';
import {
    Dialog,
    DialogContent,
    DialogDescription,
    DialogFooter,
    DialogHeader,
    DialogTitle
} from '#/components/ui/dialog';
import {
    buildCalendarFile,
    calendarFilename,
    lastClassDay,
    remainingClasses
} from '#/lib/calendar-file';
import { saveFile } from '#/lib/download';

interface CalendarFileProps {
    classrooms: AgendaItem[];
    entries: CalendarEntry[];
    today: string;
}

const dayMonth = (date: string) => `${date.slice(8)}/${date.slice(5, 7)}`;
const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/** Botão que leva as aulas e os lançamentos para outro calendário; some quando não há nada à frente. */
export function CalendarFileButton({ classrooms, entries, today }: CalendarFileProps) {
    const [open, setOpen] = useState(false);
    const ahead = useMemo(() => entries.filter(({ date }) => date >= today), [entries, today]);
    if (!lastClassDay(classrooms, today) && ahead.length === 0) return null;
    return (
        <>
            <Button variant="outline" className="w-full" onClick={() => setOpen(true)}>
                <CalendarArrowDown aria-hidden="true" />
                Baixar para outra agenda
            </Button>
            <Dialog open={open} onOpenChange={setOpen}>
                <DialogContent className="max-h-[90dvh]">
                    <DialogHeader>
                        <DialogTitle>Baixar para outra agenda</DialogTitle>
                        <DialogDescription>
                            Um arquivo .ics, montado neste aparelho, que outros calendários abrem.
                        </DialogDescription>
                    </DialogHeader>
                    {open && (
                        <CalendarFilePanel
                            classrooms={classrooms}
                            entries={ahead}
                            today={today}
                            onDone={() => setOpen(false)}
                        />
                    )}
                </DialogContent>
            </Dialog>
        </>
    );
}

export function CalendarFilePanel({
    classrooms,
    entries,
    today,
    onDone
}: CalendarFileProps & { onDone: () => void }) {
    const classes = useMemo(() => remainingClasses(classrooms, today).length, [classrooms, today]);
    const last = lastClassDay(classrooms, today);
    const [withClasses, setWithClasses] = useState(classes > 0);
    const [withEntries, setWithEntries] = useState(entries.length > 0);
    const [failed, setFailed] = useState(false);

    const download = () => {
        try {
            const content = buildCalendarFile({
                classrooms: withClasses ? classrooms : [],
                entries: withEntries ? entries : [],
                from: today
            });
            saveFile(
                new Blob([content], { type: 'text/calendar;charset=utf-8' }),
                calendarFilename(today)
            );
            onDone();
        } catch {
            setFailed(true);
        }
    };

    return (
        <>
            <fieldset className="flex flex-col gap-3">
                <legend className="sr-only">O que levar</legend>
                <div className="flex items-start gap-3">
                    <Checkbox
                        id="calendar-file-classes"
                        aria-label="Aulas"
                        className="mt-0.5"
                        checked={withClasses}
                        disabled={classes === 0}
                        onCheckedChange={setWithClasses}
                    />
                    <label htmlFor="calendar-file-classes" className="flex min-w-0 flex-1 flex-col">
                        <span className="font-medium">Aulas</span>
                        <span className="text-xs text-muted-foreground">
                            {classes > 0 && last
                                ? `${plural(classes, 'aula', 'aulas')} até ${dayMonth(last)}, com horário e sala`
                                : 'Nenhuma aula pela frente'}
                        </span>
                    </label>
                </div>
                <div className="flex items-start gap-3">
                    <Checkbox
                        id="calendar-file-entries"
                        aria-label="Provas, entregas e lançamentos"
                        className="mt-0.5"
                        checked={withEntries}
                        disabled={entries.length === 0}
                        onCheckedChange={setWithEntries}
                    />
                    <label htmlFor="calendar-file-entries" className="flex min-w-0 flex-1 flex-col">
                        <span className="font-medium">Provas, entregas e lançamentos</span>
                        <span className="text-xs text-muted-foreground">
                            {entries.length > 0
                                ? `${plural(entries.length, 'item', 'itens')}, sem as suas observações`
                                : 'Nada marcado pela frente'}
                        </span>
                    </label>
                </div>
            </fieldset>
            <ul className="flex list-disc flex-col gap-1 pl-4 text-xs text-muted-foreground">
                <li>É uma cópia de hoje: mudança de sala ou de data não chega lá.</li>
                <li>No Google Agenda, a importação é feita pelo computador.</li>
                <li>Os avisos dependem do calendário que você usar.</li>
            </ul>
            {failed && (
                <p role="alert" className="text-xs text-destructive">
                    Não foi possível gerar o arquivo. Tente novamente.
                </p>
            )}
            <DialogFooter>
                <Button disabled={!withClasses && !withEntries} onClick={download}>
                    Baixar arquivo
                </Button>
            </DialogFooter>
        </>
    );
}
