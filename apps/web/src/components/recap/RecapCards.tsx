import { Card } from '#/components/ui/card';
import { monthLabel, type Recap } from '#/lib/recap/build';

const WEEKDAYS = ['Domingo', 'Segunda', 'Terça', 'Quarta', 'Quinta', 'Sexta', 'Sábado'];

export interface RecapCardFlags {
    card_summary: boolean;
    card_rhythm: boolean;
    card_attendance: boolean;
    card_subjects: boolean;
}

export function RecapCards({ recap, cards }: { recap: Recap; cards: RecapCardFlags }) {
    const shifts = [
        ['Manhã', recap.shifts.morning],
        ['Tarde', recap.shifts.afternoon],
        ['Noite', recap.shifts.night]
    ] as const;
    return (
        <div className="flex flex-col gap-3">
            <h2 className="text-2xl font-black tracking-tight">{monthLabel(recap.month)}</h2>
            {cards.card_summary && (
                <Card className="gap-4 p-5">
                    <Big label="Tempo em aula previsto" value={`${recap.hours} h`} />
                    <div className="grid grid-cols-2 gap-3">
                        <Small label="Dias de aula" value={recap.days} />
                        <Small label="Matérias" value={recap.subjects.length} />
                    </div>
                    {cards.card_subjects && (
                        <ol className="flex flex-col gap-1 text-sm">
                            {recap.subjects.slice(0, 5).map((subject, index) => (
                                <li key={subject.name} className="flex gap-2">
                                    <span className="w-4 font-bold text-primary">{index + 1}</span>
                                    <span className="min-w-0 flex-1 truncate">{subject.name}</span>
                                    <span className="text-muted-foreground">{subject.hours} h</span>
                                </li>
                            ))}
                        </ol>
                    )}
                </Card>
            )}
            {cards.card_rhythm && recap.busiestWeekday !== null && (
                <Card className="gap-4 p-5">
                    <Big label="Seu dia mais cheio" value={WEEKDAYS[recap.busiestWeekday]} />
                    <div className="grid grid-cols-3 gap-3">
                        {shifts.map(([label, hours]) => (
                            <Small key={label} label={label} value={`${hours} h`} />
                        ))}
                    </div>
                    {recap.holidays.length > 0 && (
                        <p className="text-sm text-muted-foreground">
                            Sem aula: {recap.holidays.join(', ')}.
                        </p>
                    )}
                </Card>
            )}
            {cards.card_attendance && recap.attendance && (
                <Card className="gap-4 p-5">
                    <Big label="Presença registrada" value={`${recap.attendance.percentage}%`} />
                    <p className="text-sm text-muted-foreground">
                        {recap.attendance.presences} presenças e {recap.attendance.absences} faltas
                        lançadas até agora.
                    </p>
                </Card>
            )}
        </div>
    );
}

function Big({ label, value }: { label: string; value: React.ReactNode }) {
    return (
        <p className="flex flex-col">
            <span className="text-sm text-muted-foreground">{label}</span>
            <span className="text-4xl font-black tracking-tight text-primary">{value}</span>
        </p>
    );
}

function Small({ label, value }: { label: string; value: React.ReactNode }) {
    return (
        <p className="flex flex-col rounded-xl bg-muted px-3 py-2">
            <span className="text-xs text-muted-foreground">{label}</span>
            <span className="text-lg font-bold">{value}</span>
        </p>
    );
}
