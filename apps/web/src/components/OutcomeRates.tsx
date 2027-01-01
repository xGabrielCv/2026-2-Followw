import { useQuery } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import { useState } from 'react';

import type { OutcomeRates, ProfessorOutcome } from '#/queries/outcomes';
import type { RatingSummary } from '#/queries/reviews';

import { RatingBadge, useProfessorRatings } from '#/components/community/RatingBadge';
import { LoadingText } from '#/components/LoadingText';
import { useAccountPlace } from '#/components/profile/account-place';
import { Button } from '#/components/ui/button';
import { titleCase } from '#/lib/profile';
import { cn } from '#/lib/shadcn';
import { resolveOutcomeRates, useStatisticsSource } from '#/lib/statistics-source';
import {
    nameKey,
    professorOutcomesQueryOptions,
    subjectOutcomesQueryOptions
} from '#/queries/outcomes';

const percent = (value: number) =>
    `${value.toLocaleString('pt-BR', { maximumFractionDigits: 1 })}%`;
const turmas = (count: number) => `${count} ${count === 1 ? 'turma' : 'turmas'}`;

// reprovação a partir da qual o índice ganha destaque
const HIGH_FAILURE = 25;
const MEDIUM_FAILURE = 10;

const failureTone = (failed: number) =>
    failed >= HIGH_FAILURE
        ? 'text-destructive'
        : failed >= MEDIUM_FAILURE
          ? 'text-warning'
          : 'text-primary';

const NO_NAMES: string[] = [];

const NOTE =
    'Médias das turmas de alunos do Followw que compartilham os índices no perfil; o SIGAA só mostra a estatística a quem cursou a turma.';

/** A barra de aprovados, reprovados e trancados, com a reprovação em destaque. */
export function RateBar({ label, rates }: { label: string; rates: OutcomeRates }) {
    const rest = Math.max(0, 100 - rates.approved - rates.failed - rates.dropped);
    return (
        <div className="flex flex-col gap-1.5">
            <div className="flex items-baseline justify-between gap-2 text-sm">
                <span className="min-w-0 truncate font-medium">{label}</span>
                <span
                    className={cn('shrink-0 font-semibold tabular-nums', failureTone(rates.failed))}
                >
                    {percent(rates.failed)} reprovação
                </span>
            </div>
            <div className="flex h-1.5 gap-0.5 overflow-hidden rounded-full" aria-hidden="true">
                <span className="bg-primary" style={{ flexGrow: rates.approved }} />
                <span className="bg-destructive" style={{ flexGrow: rates.failed }} />
                <span className="bg-muted-foreground/50" style={{ flexGrow: rates.dropped }} />
                <span className="bg-muted" style={{ flexGrow: rest }} />
            </div>
            <span className="text-xs text-muted-foreground">
                {percent(rates.approved)} aprovação · {percent(rates.dropped)} trancamento
                {/* a base auxiliar pública nem sempre diz quantas turmas somou */}
                {rates.classrooms > 0 && ` · em ${turmas(rates.classrooms)}`}
            </span>
        </div>
    );
}

function ProfessorRow({
    professor,
    rating
}: {
    professor: ProfessorOutcome;
    rating?: RatingSummary;
}) {
    const name = titleCase(professor.name);
    const label = professor.siape ? (
        <Link
            to="/professores/$siape"
            params={{ siape: professor.siape }}
            className="font-medium hover:text-primary hover:underline"
        >
            {name}
        </Link>
    ) : (
        name
    );
    return (
        <li className="flex flex-col gap-1 py-2.5">
            <span className="flex flex-wrap items-center gap-1.5 text-sm">
                {label}
                <RatingBadge rating={rating} />
            </span>
            {professor.subject ? (
                <RateBar label="Nesta matéria" rates={professor.subject} />
            ) : (
                <span className="text-xs text-muted-foreground">Sem dados nesta matéria.</span>
            )}
            {professor.overall &&
                professor.overall.classrooms !== professor.subject?.classrooms && (
                    <span className="text-xs text-muted-foreground">
                        Geral do docente:{' '}
                        <span
                            className={cn('font-semibold', failureTone(professor.overall.failed))}
                        >
                            {percent(professor.overall.failed)} reprovação
                        </span>{' '}
                        em {turmas(professor.overall.classrooms)}
                    </span>
                )}
        </li>
    );
}

// docentes com dados primeiro, da menor reprovação à maior: o mais "tranquilo" no topo
const byFailure = (a: ProfessorOutcome, b: ProfessorOutcome) =>
    (a.subject?.failed ?? a.overall?.failed ?? Infinity) -
    (b.subject?.failed ?? b.overall?.failed ?? Infinity);

/** Reprovação da matéria e dos docentes; `professors` destaca os da turma vista. */
export function SubjectOutcomesSection({
    code,
    professors = NO_NAMES
}: {
    code: string;
    professors?: string[];
}) {
    const query = useQuery(subjectOutcomesQueryOptions(code));
    const sourceMode = useStatisticsSource();
    const place = useAccountPlace('statistics_source');
    const [all, setAll] = useState(false);
    const ratings = useProfessorRatings((query.data?.professors ?? []).map(({ siape }) => siape));
    if (query.isPending)
        return <p className="text-sm text-muted-foreground">Carregando índices de reprovação…</p>;
    if (query.isError)
        return (
            <p className="text-sm text-muted-foreground">Índices de reprovação indisponíveis.</p>
        );

    const resolved = resolveOutcomeRates(query.data.subject, query.data.external, sourceMode);
    const keys = new Set(professors.map(nameKey));
    const list = query.data.professors.toSorted(byFailure);
    const ofClassroom = list.filter((item) => keys.has(nameKey(item.name)));
    const shown = all || ofClassroom.length === 0 ? list : ofClassroom;
    const withData = list.filter((item) => item.subject).length;

    return (
        <section
            aria-label="Índices de reprovação"
            className="flex flex-col gap-3 rounded-xl border p-4"
        >
            <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-sm font-semibold">Aprovação e reprovação</h3>
                {resolved.label && (
                    <span className="rounded-full border border-border bg-muted/60 px-2 py-0.5 text-[11px] font-medium text-muted-foreground">
                        Fonte: {resolved.label}
                    </span>
                )}
            </div>
            {resolved.rates ? (
                <RateBar label="Matéria, todos os docentes" rates={resolved.rates} />
            ) : (
                <p className="text-sm text-muted-foreground">Ainda não há dados desta matéria.</p>
            )}
            {resolved.origin === 'tamburetei' && query.data.external && (
                <p className="text-xs text-muted-foreground">
                    Base auxiliar DPO/Tamburetei (
                    {query.data.external.enrolled.toLocaleString('pt-BR')} matrículas agregadas
                    {query.data.external.semesters.length > 0
                        ? `, semestres ${query.data.external.semesters.slice(0, 4).join(', ')}`
                        : ''}
                    ).
                </p>
            )}
            {shown.length > 0 && (
                <ul className="flex flex-col divide-y">
                    {shown.map((professor) => (
                        <ProfessorRow
                            key={professor.name}
                            professor={professor}
                            rating={professor.siape == null ? undefined : ratings[professor.siape]}
                        />
                    ))}
                </ul>
            )}
            {ofClassroom.length > 0 && list.length > ofClassroom.length && (
                <Button
                    variant="ghost"
                    size="sm"
                    className="self-start"
                    onClick={() => setAll(!all)}
                >
                    {all
                        ? 'Só os docentes desta turma'
                        : `Comparar com os ${list.length} docentes da matéria (${withData} com dados)`}
                </Button>
            )}
            <p className="text-xs text-muted-foreground">
                {NOTE}
                {place && (
                    <>
                        {' '}
                        Você pode escolher a fonte pública no Perfil, em{' '}
                        <Link
                            to="/perfil"
                            search={{ conta: place.conta }}
                            className="text-primary underline underline-offset-4"
                        >
                            {place.label}
                        </Link>
                        .
                    </>
                )}
            </p>
        </section>
    );
}

/** No perfil do docente: o índice geral e o de cada matéria com dados. */
export function ProfessorOutcomesSection({ siape }: { siape: number }) {
    const query = useQuery(professorOutcomesQueryOptions(siape));
    const { overall, subjects } = query.data ?? { overall: null, subjects: [] };
    return (
        <section
            aria-label="Índices de reprovação"
            className="flex flex-col gap-3 rounded-2xl bg-card p-4 shadow-card ring-1 ring-foreground/8"
        >
            <h2 className="text-base font-semibold">Aprovação e reprovação</h2>
            {query.isPending ? (
                // o lugar da frase de quem ainda não tem dados, que é o caso mais comum
                <div className="min-h-10 sm:min-h-5">
                    <LoadingText>Carregando índices de reprovação...</LoadingText>
                </div>
            ) : !query.data ? (
                <p className="min-h-10 text-sm text-muted-foreground sm:min-h-5">
                    Índices de reprovação indisponíveis.
                </p>
            ) : overall ? (
                <>
                    <RateBar label="Média em todas as matérias" rates={overall} />
                    <ul className="flex flex-col gap-3">
                        {subjects
                            .toSorted((a, b) => b.rates.failed - a.rates.failed)
                            .map((subject) => (
                                <li key={subject.code}>
                                    <RateBar
                                        label={`${subject.code} · ${titleCase(subject.name)}`}
                                        rates={subject.rates}
                                    />
                                </li>
                            ))}
                    </ul>
                </>
            ) : (
                <p className="text-sm text-muted-foreground">
                    Ainda não há turmas deste docente com estatísticas sincronizadas.
                </p>
            )}
            <p className="text-xs text-muted-foreground">{NOTE}</p>
        </section>
    );
}
