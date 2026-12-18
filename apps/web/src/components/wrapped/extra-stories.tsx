import { m } from 'motion/react';

import type { Story } from '#/components/wrapped/WrappedPlayer';
import type { Wrapped } from '#/lib/wrapped/model';

import {
    CalendarGrid,
    Confetti,
    CountUp,
    Paper,
    Pop,
    Rise,
    Words
} from '#/components/wrapped/effects';
import { plural } from '#/lib/plural';
import { cn } from '#/lib/shadcn';

/** Quais cartas extras o painel do admin deixou ligadas. */
export interface ExtraCards {
    busyDay: boolean;
    busyMonth: boolean;
    streak: boolean;
    timeline: boolean;
    campusDays: boolean;
    hours: boolean;
}

export const NO_EXTRA_CARDS: ExtraCards = {
    busyDay: false,
    busyMonth: false,
    streak: false,
    timeline: false,
    campusDays: false,
    hours: false
};

const WEEKDAYS = [
    '',
    'segunda-feira',
    'terça-feira',
    'quarta-feira',
    'quinta-feira',
    'sexta-feira',
    'sábado',
    'domingo'
];
const MONTHS = [
    '',
    'janeiro',
    'fevereiro',
    'março',
    'abril',
    'maio',
    'junho',
    'julho',
    'agosto',
    'setembro',
    'outubro',
    'novembro',
    'dezembro'
];

const DATE = new Intl.DateTimeFormat('pt-BR', { day: 'numeric', month: 'long', timeZone: 'UTC' });
const day = (iso: string) => DATE.format(new Date(`${iso}T00:00:00Z`));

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

const Title = ({
    text,
    delay = 0,
    className
}: {
    text: string;
    delay?: number;
    className?: string;
}) => (
    <h2 className={cn('text-4xl leading-none font-black tracking-tighter text-balance', className)}>
        <Words text={text} delay={delay} />
    </h2>
);

function BusiestDay({ data }: { data: NonNullable<Wrapped['extras']['busiestDay']> }) {
    return (
        <>
            <CalendarGrid highlightWeekdays={[data.weekday % 7]} />
            <Page>
                <Title text="O dia em que o campus mais te viu:" className="text-3xl" />
                <Paper
                    delay={0.7}
                    rotate={-3}
                    tapes="corner"
                    className="w-fit"
                    paperClassName="bg-wrapped-sky px-4 py-2 text-4xl font-black tracking-tighter text-white"
                >
                    {WEEKDAYS[data.weekday]}
                </Paper>
                <Rise delay={1.3} className="flex items-baseline gap-2 text-xl font-medium">
                    <span className="text-7xl leading-none font-black tracking-tighter">
                        <CountUp value={data.lessons} delay={1.3} />
                    </span>
                    <span>
                        {data.lessons === 1 ? 'aula registrada' : 'aulas registradas'} no ano.
                    </span>
                </Rise>
            </Page>
        </>
    );
}

function BusiestMonth({ data }: { data: NonNullable<Wrapped['extras']['busiestMonth']> }) {
    return (
        <Page>
            <Title text="O mês mais cheio foi" />
            <Pop
                delay={0.6}
                className="text-6xl leading-none font-black tracking-tighter capitalize"
            >
                {MONTHS[data.month]}
            </Pop>
            <Rise delay={1.3} className="max-w-xs text-xl font-medium">
                <strong className="font-black">
                    <CountUp value={data.lessons} delay={1.3} />
                </strong>{' '}
                {data.lessons === 1 ? 'aula registrada' : 'aulas registradas'}. Foi mês de fôlego.
            </Rise>
        </Page>
    );
}

function Streak({ data }: { data: NonNullable<Wrapped['extras']['streak']> }) {
    return (
        <>
            <Confetti count={20} />
            <Page className="items-center text-center">
                <Title text="Sua maior sequência sem faltas:" className="text-3xl" />
                <Pop delay={0.7} className="text-9xl leading-none font-black tracking-tighter">
                    <CountUp value={data.days} delay={0.7} />
                </Pop>
                <Rise delay={1.4} className="max-w-xs text-xl font-medium">
                    {plural(data.days, 'dia de aula seguido', 'dias de aula seguidos')} sem nenhuma
                    falta registrada, de {day(data.from)} a {day(data.to)}.
                </Rise>
            </Page>
        </>
    );
}

function CampusDays({ data }: { data: NonNullable<Wrapped['extras']['campusDays']> }) {
    return (
        <>
            <CalendarGrid />
            <Page className="items-center text-center">
                <Title text="Dias em que você foi à aula:" className="text-3xl" />
                <Pop delay={0.7} className="text-9xl leading-none font-black tracking-tighter">
                    <CountUp value={data.days} delay={0.7} />
                </Pop>
                <Rise delay={1.4} className="max-w-xs text-xl font-medium">
                    {data.days === 1 ? 'dia' : 'dias'} diferentes com aula registrada. O campus já
                    te conhece pelo nome.
                </Rise>
            </Page>
        </>
    );
}

function Hours({ data }: { data: NonNullable<Wrapped['extras']['hours']> }) {
    const days = Math.round((data.hours / 24) * 10) / 10;
    return (
        <Page>
            <Title text="Você passou em sala de aula" />
            <Pop delay={0.6} className="text-8xl leading-none font-black tracking-tighter">
                <CountUp value={data.hours} delay={0.6} />h
            </Pop>
            <Rise delay={1.3} className="max-w-xs text-xl font-medium">
                {days >= 1
                    ? `Dá ${String(days).replace('.', ',')} dias inteiros, sem dormir nem comer.`
                    : 'Cada hora contou.'}
            </Rise>
        </Page>
    );
}

function Timeline({ data }: { data: Wrapped['extras']['timeline'] }) {
    const max = Math.max(...data.map((item) => item.hours), 1);
    return (
        <Page>
            <Title text="Semestre a semestre" />
            <ol className="flex flex-col gap-4">
                {data.map((item, index) => (
                    <li key={item.semester} className="flex flex-col gap-1">
                        <Rise
                            delay={0.6 + index * 0.2}
                            className="flex justify-between text-sm font-bold"
                        >
                            <span>{item.semester}</span>
                            <span>
                                {plural(item.subjects, 'matéria', 'matérias')} · {item.hours}h
                                {item.ss > 0 ? ` · ${item.ss} SS` : ''}
                            </span>
                        </Rise>
                        <div aria-hidden className="h-4 w-full rounded-full bg-white/15">
                            <m.div
                                className="h-full origin-left rounded-full bg-white"
                                style={{ width: `${Math.max(6, (item.hours / max) * 100)}%` }}
                                initial={{ scaleX: 0 }}
                                animate={{ scaleX: 1 }}
                                transition={{
                                    type: 'spring',
                                    bounce: 0.2,
                                    visualDuration: 0.8,
                                    delay: 0.9 + index * 0.2
                                }}
                            />
                        </div>
                    </li>
                ))}
            </ol>
        </Page>
    );
}

type Placed = 'timeline' | 'busyDay' | 'busyMonth' | 'streak' | 'campusDays' | 'hours';

/** As cartas extras ligadas e com dado suficiente; cada uma entra no ponto certo da sequência. */
export function buildExtraStories(
    wrapped: Wrapped,
    cards: ExtraCards,
    file: (slug: string) => string
): Record<Placed, Story | false> {
    const { busiestDay, busiestMonth, streak, timeline, campusDays, hours } = wrapped.extras;
    return {
        timeline: cards.timeline &&
            timeline.length > 1 && {
                id: 'extra-timeline',
                file: file('semestre-a-semestre'),
                shareAfter: 2.2,
                label: 'Semestre a semestre',
                className: 'bg-wrapped-earth text-white',
                render: () => <Timeline data={timeline} />
            },
        busyDay: cards.busyDay &&
            busiestDay != null && {
                id: 'extra-busy-day',
                file: file('dia-mais-cheio'),
                shareAfter: 2.2,
                label: 'Dia mais cheio',
                light: true,
                className: 'bg-wrapped-paper text-wrapped-ink',
                render: () => <BusiestDay data={busiestDay} />
            },
        busyMonth: cards.busyMonth &&
            busiestMonth != null && {
                id: 'extra-busy-month',
                file: file('mes-mais-cheio'),
                shareAfter: 2.2,
                label: 'Mês mais cheio',
                className: 'bg-wrapped-lilac text-white',
                render: () => <BusiestMonth data={busiestMonth} />
            },
        campusDays: cards.campusDays &&
            campusDays != null && {
                id: 'extra-campus-days',
                file: file('dias-de-aula'),
                shareAfter: 2.4,
                label: 'Dias de aula',
                light: true,
                className: 'bg-wrapped-yellow text-wrapped-ink',
                render: () => <CampusDays data={campusDays} />
            },
        hours: cards.hours &&
            hours != null && {
                id: 'extra-hours',
                file: file('horas-em-sala'),
                shareAfter: 2.2,
                label: 'Horas em sala',
                light: true,
                className: 'bg-wrapped-ipe text-wrapped-ink',
                render: () => <Hours data={hours} />
            },
        streak: cards.streak &&
            streak != null && {
                id: 'extra-streak',
                file: file('sequencia-sem-faltas'),
                shareAfter: 2.4,
                label: 'Sequência sem faltas',
                className: 'bg-wrapped-chalkboard text-white',
                render: () => <Streak data={streak} />
            }
    };
}
