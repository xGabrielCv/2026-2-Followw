/** As cartas do recap do mês: a mesma linguagem do Wrapped, em versão curta. */
import { m } from 'motion/react';

import type { Story } from '#/components/wrapped/WrappedPlayer';
import type { Recap } from '#/lib/recap/build';

import { RecapActions } from '#/components/recap/RecapActions';
import {
    CalendarGrid,
    Confetti,
    CountUp,
    Paper,
    Pop,
    Rise,
    Scribble,
    Tape,
    Words
} from '#/components/wrapped/effects';
import { monthLabel } from '#/lib/recap/build';
import { cn } from '#/lib/shadcn';

export interface RecapStoryOptions {
    card_hours: boolean;
    card_subjects: boolean;
    card_rhythm: boolean;
    card_attendance: boolean;
    card_summary: boolean;
    allow_share: boolean;
    subjects_limit: number;
}

const WEEKDAYS = ['Domingo', 'Segunda', 'Terça', 'Quarta', 'Quinta', 'Sexta', 'Sábado'] as const;
const SHIFTS = [
    ['morning', 'Manhã'],
    ['afternoon', 'Tarde'],
    ['night', 'Noite']
] as const;
const ECHOES = ['text-white/20', 'text-white/12', 'text-white/6'];

function Page({ className, children }: { className?: string; children: React.ReactNode }) {
    return (
        <div
            className={cn(
                'relative z-10 flex h-full flex-col justify-center gap-6 px-7 pt-24 pb-28',
                className
            )}
        >
            {children}
        </div>
    );
}

const Title = ({ text, delay = 0 }: { text: string; delay?: number }) => (
    <h2 className="text-4xl leading-none font-black tracking-tighter text-balance">
        <Words text={text} delay={delay} />
    </h2>
);

function Huge({ value, suffix, delay }: { value: number; suffix?: string; delay: number }) {
    return (
        <Pop delay={delay} rotate={8} className="w-fit">
            <span className="block text-9xl leading-none font-black tracking-tighter">
                <CountUp value={value} delay={delay + 0.1} duration={1} />
                {suffix && <span className="text-5xl">{suffix}</span>}
            </span>
        </Pop>
    );
}

export function buildRecapStories(recap: Recap, options: RecapStoryOptions): Story[] {
    const [name = '', , year = ''] = monthLabel(recap.month).split(' ');
    const share = options.allow_share ? { shareAfter: 2.2 } : {};
    const file = (card: string) => `followw-recap-${recap.month}-${card}`;
    // 0 no painel: todas as matérias do mês
    const subjects = options.subjects_limit
        ? recap.subjects.slice(0, options.subjects_limit)
        : recap.subjects;
    const many = subjects.length > 5;
    const stories: Story[] = [];

    if (options.card_hours)
        stories.push({
            ...share,
            id: 'horas',
            label: 'Tempo em aula',
            file: file('horas'),
            className: 'bg-wrapped-purple text-white',
            render: () => (
                <>
                    <div aria-hidden className="absolute top-14 -right-2 flex flex-col items-end">
                        {ECHOES.map((tone, index) => (
                            <m.span
                                key={tone}
                                className={cn(
                                    'text-7xl leading-none font-black tracking-tighter',
                                    tone
                                )}
                                initial={{ opacity: 0, y: -24 }}
                                animate={{ opacity: 1, y: 0 }}
                                transition={{ duration: 0.6, delay: 0.1 + index * 0.12 }}
                            >
                                {name}
                            </m.span>
                        ))}
                    </div>
                    <Page>
                        <Title text={`Seu ${name.toLowerCase()} teve`} delay={0.4} />
                        <Huge value={recap.hours} suffix="h" delay={0.9} />
                        <Rise delay={1.4} className="relative w-fit text-4xl font-black">
                            de aula.
                            <Scribble
                                shape="underline"
                                className="inset-x-0 -bottom-3 h-4 w-full text-wrapped-ipe"
                                delay={1.9}
                            />
                        </Rise>
                        <Rise delay={1.8} className="max-w-xs text-lg font-medium">
                            Foram {recap.days} dias de aula previstos no seu horário.
                        </Rise>
                    </Page>
                </>
            )
        });

    if (options.card_subjects)
        stories.push({
            ...share,
            id: 'materias',
            label: 'Matérias do mês',
            file: file('materias'),
            light: true,
            className: 'bg-wrapped-ipe text-wrapped-ink',
            render: () => (
                <Page>
                    <Title text="Onde você passou o mês" />
                    <Paper
                        delay={0.6}
                        paperClassName={cn(
                            'flex flex-col px-6',
                            many ? 'gap-2 py-5' : 'gap-4 py-8'
                        )}
                    >
                        {subjects.map((subject, index) => (
                            <Rise
                                key={subject.name}
                                delay={0.9 + index * 0.15}
                                className="flex items-baseline gap-3"
                            >
                                <span className="text-3xl font-black tracking-tighter">
                                    {index + 1}
                                </span>
                                <span
                                    className={cn(
                                        'min-w-0 flex-1 leading-tight font-bold',
                                        many ? 'text-sm' : 'text-lg'
                                    )}
                                >
                                    {subject.name}
                                </span>
                                <span className="font-black">{subject.hours}h</span>
                            </Rise>
                        ))}
                    </Paper>
                </Page>
            )
        });

    const busiest = recap.busiestWeekday;
    if (options.card_rhythm && busiest !== null)
        stories.push({
            ...share,
            id: 'ritmo',
            label: 'Ritmo da semana',
            file: file('ritmo'),
            light: true,
            className: 'bg-wrapped-paper text-wrapped-ink',
            render: () => (
                <>
                    <CalendarGrid highlightWeekdays={[busiest]} />
                    <Page>
                        <Title text="Seu dia mais puxado foi" />
                        <Pop delay={0.9} className="relative w-fit">
                            <span className="block text-7xl leading-none font-black tracking-tighter text-wrapped-red">
                                {WEEKDAYS[busiest]}
                            </span>
                            <Scribble
                                shape="circle"
                                className="-inset-x-4 -inset-y-3 h-[calc(100%+1.5rem)] w-[calc(100%+2rem)] text-wrapped-ink"
                                delay={1.4}
                            />
                        </Pop>
                        <div className="grid grid-cols-3 gap-3 pt-4">
                            {SHIFTS.map(([key, label], index) => (
                                <Rise
                                    key={key}
                                    delay={1.6 + index * 0.15}
                                    className="relative flex flex-col items-center bg-wrapped-ink py-4 text-white wrapped-torn"
                                >
                                    <span className="text-3xl font-black">
                                        {recap.shifts[key]}h
                                    </span>
                                    <span className="text-sm font-bold">{label}</span>
                                </Rise>
                            ))}
                        </div>
                    </Page>
                </>
            )
        });

    const attendance = recap.attendance;
    if (options.card_attendance && attendance)
        stories.push({
            ...share,
            id: 'presenca',
            label: 'Presença',
            file: file('presenca'),
            className: 'bg-wrapped-teal text-white',
            render: () => (
                <>
                    {attendance.percentage >= 90 && <Confetti />}
                    <Page>
                        <Title text="Você marcou presença em" />
                        <Huge value={attendance.percentage} suffix="%" delay={0.8} />
                        <Rise delay={1.5} className="text-2xl font-black tracking-tight">
                            das aulas com chamada.
                        </Rise>
                        <Rise delay={1.9} className="text-lg font-medium">
                            {attendance.presences} presenças e {attendance.absences} faltas lançadas
                            até agora.
                        </Rise>
                    </Page>
                </>
            )
        });
    else if (options.card_attendance && recap.holidays.length > 0)
        stories.push({
            ...share,
            id: 'folgas',
            label: 'Dias sem aula',
            file: file('folgas'),
            className: 'bg-wrapped-red text-white',
            render: () => (
                <Page>
                    <Title text="E o mês ainda teve respiro" />
                    <div className="flex flex-col gap-4">
                        {recap.holidays.slice(0, 4).map((holiday, index) => (
                            <Pop
                                key={holiday}
                                delay={0.8 + index * 0.2}
                                rotate={index % 2 ? 6 : -6}
                            >
                                <span className="relative block bg-wrapped-paper px-5 py-4 text-xl font-black text-wrapped-ink wrapped-torn">
                                    <Tape className="-top-3 -left-3 -rotate-12" delay={1.2} />
                                    {holiday}
                                </span>
                            </Pop>
                        ))}
                    </div>
                </Page>
            )
        });

    if (options.card_summary) {
        const rows: [string, string][] = [
            ['Horas de aula', `${recap.hours}h`],
            ['Dias de aula', String(recap.days)],
            ['Matérias', String(recap.subjects.length)],
            ...(busiest === null
                ? []
                : [['Dia mais puxado', WEEKDAYS[busiest] ?? ''] satisfies [string, string]]),
            ...(attendance
                ? [['Presença', `${attendance.percentage}%`] satisfies [string, string]]
                : [])
        ];
        stories.push({
            id: 'resumo',
            label: 'Resumo do mês',
            file: file('resumo'),
            className: 'bg-wrapped-chalkboard text-white',
            render: ({ restart }) => (
                <Page className="items-stretch gap-4 pt-16 pb-6">
                    <Title text={`${name} ${year}, resumido`} />
                    <Paper delay={0.6} rotate={2} paperClassName="flex flex-col px-6 py-4">
                        {rows.map(([label, value], index) => (
                            <Rise
                                key={label}
                                delay={0.9 + index * 0.15}
                                className="flex items-baseline justify-between gap-3 border-b border-wrapped-ink/15 py-2 last:border-0"
                            >
                                <span className="font-bold">{label}</span>
                                <span className="text-2xl font-black tracking-tighter">
                                    {value}
                                </span>
                            </Rise>
                        ))}
                        {recap.subjects[0] && (
                            <Rise delay={1.8} className="pt-3 text-center text-sm font-bold">
                                Matéria do mês: {recap.subjects[0].name}
                            </Rise>
                        )}
                    </Paper>
                    <Rise delay={0.6}>
                        <RecapActions
                            filename={`${file('resumo')}.png`}
                            restart={restart}
                            share={options.allow_share}
                        />
                    </Rise>
                </Page>
            )
        });
    }
    return stories;
}
