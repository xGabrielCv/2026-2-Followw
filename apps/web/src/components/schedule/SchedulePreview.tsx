import { Link } from '@tanstack/react-router';
import { CalendarDays, Columns3, X } from 'lucide-react';

import { PlannedClassList } from '#/components/schedule/PlannedClassList';
import { ScheduleExport } from '#/components/schedule/ScheduleExport';
import { usePlannedSchedule } from '#/components/schedule/usePlannedSchedule';
import { WeeklyTable } from '#/components/schedule/WeeklyTable';
import { SelectionBar } from '#/components/SelectionBar';
import { Button, buttonVariants } from '#/components/ui/button';
import {
    Dialog,
    DialogClose,
    DialogContent,
    DialogHeader,
    DialogTitle,
    DialogTrigger
} from '#/components/ui/dialog';
import { weeklyGrid } from '#/lib/planned-schedule';
import { cn } from '#/lib/shadcn';

export function SchedulePreview() {
    const { items, maxHours, toggle, clear } = usePlannedSchedule();
    const grid = weeklyGrid(items);

    return (
        <Dialog>
            {items.length > 0 && (
                <SelectionBar
                    label="Turmas selecionadas"
                    count={items.length}
                    units={['turma', 'turmas']}
                    onClear={clear}
                >
                    <Button
                        variant="ghost"
                        size="sm"
                        className="rounded-full text-primary"
                        render={<DialogTrigger />}
                    >
                        <CalendarDays aria-hidden="true" />
                        Ver grade
                    </Button>
                    <Link
                        to="/simulador"
                        className={cn(
                            buttonVariants({ variant: 'ghost', size: 'sm' }),
                            'rounded-full'
                        )}
                        aria-label="Comparar grades no simulador"
                    >
                        <Columns3 aria-hidden="true" />
                    </Link>
                </SelectionBar>
            )}
            <DialogContent
                className="max-h-9/10 overflow-y-auto rounded-2xl sm:max-w-3xl"
                showCloseButton={false}
            >
                <DialogHeader className="flex-row items-center justify-between gap-3">
                    <DialogTitle>Minha grade semanal</DialogTitle>
                    <DialogClose
                        render={<Button variant="ghost" size="icon-sm" />}
                        aria-label="Fechar grade semanal"
                    >
                        <X aria-hidden="true" />
                    </DialogClose>
                </DialogHeader>
                {grid.map((semester) => (
                    <WeeklyTable key={semester.semester} grid={semester} maxHours={maxHours} />
                ))}
                {items.length === 0 ? (
                    <p className="text-muted-foreground">
                        Adicione turmas nos resultados da busca para montar sua grade.
                    </p>
                ) : (
                    <PlannedClassList items={items} onRemove={toggle} />
                )}
                <ScheduleExport grid={grid} includeImage />
            </DialogContent>
        </Dialog>
    );
}
