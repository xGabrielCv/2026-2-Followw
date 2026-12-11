import { Bus, X } from 'lucide-react';

import type { PlannedClass } from '#/lib/planned-schedule';

import { ClassCard } from '#/components/home/ClassCard';
import { Button } from '#/components/ui/button';
import { CAMPUS_TRAVEL_MARGIN, campusTravelWarnings } from '#/lib/campus-travel';
import { classKey } from '#/lib/planned-schedule';
import { describeSchedule, WEEKDAYS_SHORT } from '#/lib/schedule';

/** As turmas da grade planejada, cada uma com o botão de tirar da grade. */
export function PlannedClassList({
    items,
    onRemove
}: {
    items: PlannedClass[];
    onRemove: (item: PlannedClass) => void;
}) {
    const warnings = campusTravelWarnings(items);
    return (
        <div className="flex flex-col gap-2">
            {warnings.length > 0 && (
                <section
                    aria-label="Deslocamento entre campi"
                    className="flex flex-col gap-2 rounded-xl bg-info/10 p-3 text-sm"
                >
                    <h3 className="flex items-center gap-2 font-semibold">
                        <Bus className="size-4 shrink-0 text-info" aria-hidden="true" />
                        Intervalo curto entre campi
                    </h3>
                    <ul className="flex flex-col gap-1">
                        {warnings.map(({ from, to, end, start, weekday, gap, key }) => (
                            <li key={key}>
                                {WEEKDAYS_SHORT[weekday]} · {from} ({end}) → {to} ({start}) · {gap}{' '}
                                min de intervalo
                            </li>
                        ))}
                    </ul>
                    <p className="text-xs text-muted-foreground">
                        Reserve pelo menos {CAMPUS_TRAVEL_MARGIN} min. É uma margem de planejamento,
                        sem estimativa de trânsito ou da espera pelo ônibus. O aviso só aparece
                        quando as salas permitem identificar os dois campi.
                    </p>
                </section>
            )}
            <ul className="flex flex-col gap-2">
                {items.map((item) => (
                    <li key={classKey(item)}>
                        <ClassCard
                            compact
                            title={item.name}
                            code={item.code}
                            classNumber={item.number}
                            time={describeSchedule(item.schedule) ?? 'Horário a definir'}
                            location={item.room ?? undefined}
                            professors={item.professors.map(({ name }) => name)}
                            action={
                                <Button
                                    variant="ghost"
                                    size="icon-sm"
                                    className="text-destructive hover:bg-destructive/10 hover:text-destructive"
                                    aria-label={`Remover da grade: ${item.code}, turma ${item.number}`}
                                    onClick={() => onRemove(item)}
                                >
                                    <X aria-hidden="true" />
                                </Button>
                            }
                        />
                    </li>
                ))}
            </ul>
        </div>
    );
}
