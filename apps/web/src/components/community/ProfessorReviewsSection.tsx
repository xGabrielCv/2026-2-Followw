import { useQuery, useSuspenseQuery } from '@tanstack/react-query';
import { Link, useHydrated } from '@tanstack/react-router';
import { FileText, MessageSquareText, Star } from 'lucide-react';
import { useState } from 'react';

import type { Review, ReviewSearch } from '#/queries/reviews';

import { AttendanceSummary } from '#/components/community/AttendanceSummary';
import { PausedNotice } from '#/components/community/PausedNotice';
import { ReportButton } from '#/components/community/ReportButton';
import { ReviewBreakdown } from '#/components/community/ReviewBreakdown';
import { ReviewDialog, ReviewReadOnly } from '#/components/community/ReviewDialog';
import { StaleDataNotice } from '#/components/ErrorState';
import { LoadingText } from '#/components/LoadingText';
import { Button } from '#/components/ui/button';
import {
    Dialog,
    DialogContent,
    DialogDescription,
    DialogHeader,
    DialogTitle
} from '#/components/ui/dialog';
import { Input } from '#/components/ui/input';
import { currentRegularSemester } from '#/lib/offer';
import { titleCase } from '#/lib/profile';
import {
    ASSESSMENT_LABELS,
    ATTENDANCE_LABELS,
    CRITERIA_LABELS,
    formatRating,
    MODALITY_LABELS,
    NEGATIVE_TAGS,
    RETAKE_LABELS,
    TAG_LABELS,
    ratingLabel,
    ratingTone,
    reviewMonth
} from '#/lib/reviews';
import { nowInBrasilia } from '#/lib/schedule';
import { cn } from '#/lib/shadcn';
import { useFeaturePaused } from '#/queries/app-config';
import { meQueryOptions } from '#/queries/me';
import { professorReviewsQueryOptions } from '#/queries/reviews';

/** A nota média do docente e a chamada; as avaliações completas abrem num pop-up. */
export function ProfessorReviewsSection({ siape, name }: { siape: number; name: string }) {
    const { data: user } = useSuspenseQuery(meQueryOptions);
    const hydrated = useHydrated();
    const reviews = useQuery(professorReviewsQueryOptions(siape));
    const [reviewing, setReviewing] = useState(false);
    const [reading, setReading] = useState(false);
    const paused = useFeaturePaused('reviews');
    const summary = reviews.data?.summary;

    return (
        <section aria-label="Avaliações dos alunos" className="flex flex-col gap-3">
            <div className="flex items-center justify-between gap-2 px-1">
                <h2 className="text-base font-semibold">Avaliações dos alunos</h2>
                {user ? (
                    !paused && (
                        <Button size="sm" onClick={() => setReviewing(true)}>
                            <Star aria-hidden="true" />
                            Avaliar
                        </Button>
                    )
                ) : (
                    <Link to="/login" className="text-xs font-semibold text-primary">
                        Entre para avaliar
                    </Link>
                )}
            </div>
            {user && paused && <PausedNotice feature="reviews" />}
            <div className="flex flex-col gap-3 rounded-2xl bg-card p-4 shadow-card ring-1 ring-foreground/8">
                {reviews.isRefetchError && <StaleDataNotice subject="as avaliações" />}
                {!hydrated || reviews.isPending ? (
                    <LoadingText>Carregando avaliações...</LoadingText>
                ) : reviews.isLoadingError ? (
                    <div className="flex items-center justify-between gap-2">
                        <p className="text-sm text-muted-foreground">
                            Não foi possível carregar as avaliações.
                        </p>
                        <Button variant="outline" size="sm" onClick={() => reviews.refetch()}>
                            Tentar de novo
                        </Button>
                    </div>
                ) : !summary ? (
                    <p className="text-sm text-muted-foreground">
                        Ninguém avaliou este docente ainda. As avaliações são anônimas.
                    </p>
                ) : (
                    <>
                        <div className="flex items-center gap-4">
                            <div className="flex flex-col items-center">
                                <span
                                    className={cn(
                                        'text-4xl leading-none font-bold tabular-nums',
                                        ratingTone(summary.average)
                                    )}
                                >
                                    {formatRating(summary.average)}
                                </span>
                                <span className="text-xs text-muted-foreground">de 100</span>
                            </div>
                            <div className="flex min-w-0 flex-col gap-1 text-sm">
                                <span className="font-medium first-letter:uppercase">
                                    Nota média {ratingLabel(summary.average)}
                                </span>
                                <span className="text-xs text-muted-foreground">
                                    {summary.count}{' '}
                                    {summary.count === 1
                                        ? 'avaliação anônima'
                                        : 'avaliações anônimas'}
                                </span>
                            </div>
                        </div>
                        <AttendanceSummary attendance={summary.attendance} />
                        {reviews.data?.breakdown && (
                            <ReviewBreakdown breakdown={reviews.data.breakdown} />
                        )}
                        <Button variant="outline" onClick={() => setReading(true)}>
                            <MessageSquareText aria-hidden="true" />
                            Ver avaliações completas
                        </Button>
                    </>
                )}
            </div>
            <Dialog open={reading} onOpenChange={setReading}>
                <DialogContent className="max-h-[calc(100dvh-2rem)] overflow-y-auto sm:max-w-lg">
                    <DialogHeader>
                        <DialogTitle>Avaliações de {titleCase(name)}</DialogTitle>
                        <DialogDescription>Anônimas: nenhuma traz quem avaliou.</DialogDescription>
                    </DialogHeader>
                    <ReviewsBrowser siape={siape} name={name} />
                </DialogContent>
            </Dialog>
            {user && (
                <ReviewDialog
                    professors={[{ siape, name }]}
                    open={reviewing}
                    onOpenChange={setReviewing}
                />
            )}
        </section>
    );
}

/** Cada avaliação com a nota, a matéria, a chamada e o texto, quando houver. */
export function ReviewList({ reviews, name = '' }: { reviews: Review[]; name?: string }) {
    const [opened, setOpened] = useState<Review | null>(null);
    return (
        <>
            <ul className="flex flex-col divide-y" aria-label="Avaliações">
                {reviews.map((review) => (
                    <li key={review.id} className="flex flex-col gap-1.5 py-3 first:pt-0 last:pb-0">
                        <div className="flex flex-wrap items-center gap-1.5 text-xs">
                            <span
                                className={cn(
                                    'rounded-full bg-muted px-2 py-0.5 font-semibold tabular-nums',
                                    ratingTone(review.rating)
                                )}
                            >
                                Nota {review.rating}
                            </span>
                            {review.subject && (
                                <span className="rounded-full bg-primary/10 px-2 py-0.5 font-medium text-primary">
                                    {review.subject.code}
                                </span>
                            )}
                            {review.semester && (
                                <span className="rounded-full bg-muted px-2 py-0.5">
                                    Experiência: {review.semester}
                                </span>
                            )}
                            {review.attendance && (
                                <span className="rounded-full bg-muted px-2 py-0.5 text-muted-foreground">
                                    Chamada: {ATTENDANCE_LABELS[review.attendance]}
                                </span>
                            )}
                            <span className="ml-auto text-muted-foreground">
                                {reviewMonth(review.month)}
                            </span>
                            <ReportButton target="review" id={review.id} what="esta avaliação" />
                        </div>
                        {review.criteria && (
                            <p className="text-xs text-muted-foreground">
                                {Object.entries(review.criteria)
                                    .filter(([, value]) => value != null)
                                    .map(
                                        ([key, value]) =>
                                            `${CRITERIA_LABELS[key] ?? key}: ${value}/5`
                                    )
                                    .join(' · ')}
                            </p>
                        )}
                        {!!(
                            review.would_retake ||
                            review.modality ||
                            review.assessment_types?.length
                        ) && (
                            <p className="text-xs text-muted-foreground">
                                {[
                                    review.would_retake &&
                                        `Faria outra matéria: ${RETAKE_LABELS[review.would_retake]}`,
                                    review.modality && MODALITY_LABELS[review.modality],
                                    review.assessment_types?.length &&
                                        `Avalia por ${review.assessment_types
                                            .map((kind) => ASSESSMENT_LABELS[kind])
                                            .join(', ')}`
                                ]
                                    .filter(Boolean)
                                    .join(' · ')}
                            </p>
                        )}
                        {!!review.tags?.length && (
                            <ul className="flex flex-wrap gap-1" aria-label="Marcas">
                                {review.tags.map((tag) => (
                                    <li
                                        key={tag}
                                        className={cn(
                                            'rounded-full px-2 py-0.5 text-xs',
                                            NEGATIVE_TAGS.has(tag)
                                                ? 'bg-warning/15 text-warning'
                                                : 'bg-primary/10 text-primary'
                                        )}
                                    >
                                        {TAG_LABELS[tag]}
                                    </li>
                                ))}
                            </ul>
                        )}
                        {review.comment ? (
                            <p className="text-sm wrap-anywhere whitespace-pre-line">
                                {review.comment}
                            </p>
                        ) : (
                            <p className="text-xs text-muted-foreground italic">Sem comentário.</p>
                        )}
                        {review.tips && (
                            <p className="rounded-lg bg-muted/60 p-2 text-xs wrap-anywhere whitespace-pre-line">
                                <strong className="font-semibold">Dica: </strong>
                                {review.tips}
                            </p>
                        )}
                        <Button
                            variant="ghost"
                            size="sm"
                            className="self-start"
                            onClick={() => setOpened(review)}
                        >
                            <FileText aria-hidden="true" />
                            Ver avaliação completa
                        </Button>
                    </li>
                ))}
            </ul>
            <Dialog open={opened !== null} onOpenChange={(next) => !next && setOpened(null)}>
                <DialogContent className="flex max-h-[calc(100dvh-2rem)] min-w-0 flex-col overflow-x-hidden overflow-y-auto desk:max-w-lg forced-mobile:max-w-[min(calc(100vw-2rem),26rem)]">
                    <DialogHeader>
                        <DialogTitle>Avaliação completa</DialogTitle>
                        <DialogDescription>
                            Anônima, só para ler{opened ? ` · ${reviewMonth(opened.month)}` : ''}.
                        </DialogDescription>
                    </DialogHeader>
                    {opened && (
                        <ReviewReadOnly
                            name={name}
                            review={{
                                ...opened,
                                subject: opened.subject?.code ?? null
                            }}
                        />
                    )}
                </DialogContent>
            </Dialog>
        </>
    );
}

export function ReviewsBrowser({ siape, name = '' }: { siape: number; name?: string }) {
    const [filters, setFilters] = useState<ReviewSearch>({ page: 1 });
    const query = useQuery(professorReviewsQueryOptions(siape, filters));
    const page = filters.page ?? 1;
    return (
        <div className="flex min-w-0 flex-col gap-4">
            <form
                className="flex flex-wrap items-end gap-2"
                onSubmit={(event) => {
                    event.preventDefault();
                    const fields = new FormData(event.currentTarget);
                    const subject = fields.get('subject');
                    const semester = fields.get('semester');
                    setFilters({
                        page: 1,
                        subject:
                            (typeof subject === 'string' ? subject.trim().toUpperCase() : '') ||
                            undefined,
                        semester:
                            (typeof semester === 'string' ? semester.trim() : '') || undefined,
                        order: filters.order
                    });
                }}
            >
                <label
                    htmlFor={`review-subject-filter-${siape}`}
                    className="flex min-w-0 flex-1 flex-col gap-1 text-sm"
                >
                    Matéria
                    <Input
                        name="subject"
                        id={`review-subject-filter-${siape}`}
                        placeholder="Código"
                        maxLength={16}
                        pattern="[A-Za-z0-9]{3,16}"
                    />
                </label>
                <label
                    htmlFor={`review-semester-filter-${siape}`}
                    className="flex min-w-0 flex-1 flex-col gap-1 text-sm"
                >
                    Semestre
                    <Input
                        name="semester"
                        id={`review-semester-filter-${siape}`}
                        placeholder={currentRegularSemester(nowInBrasilia().date)}
                        maxLength={6}
                        pattern="20[0-9]{2}\.[12]"
                    />
                </label>
                <Button variant="outline" type="submit">
                    Filtrar
                </Button>
            </form>
            <label className="flex items-center gap-2 text-sm">
                Ordenar
                <select
                    className="min-w-0 rounded-lg border bg-background p-2"
                    value={filters.order ?? 'recent'}
                    onChange={(event) =>
                        setFilters({
                            ...filters,
                            page: 1,
                            order:
                                event.target.value === 'best'
                                    ? 'best'
                                    : event.target.value === 'worst'
                                      ? 'worst'
                                      : 'recent'
                        })
                    }
                >
                    <option value="recent">Mais recentes</option>
                    <option value="best">Maior nota</option>
                    <option value="worst">Menor nota</option>
                </select>
            </label>
            {query.isPending ? (
                <LoadingText>Carregando avaliações...</LoadingText>
            ) : query.isLoadingError ? (
                <Button variant="outline" onClick={() => query.refetch()}>
                    Tentar carregar novamente
                </Button>
            ) : (
                <>
                    {query.isError && <StaleDataNotice subject="as avaliações" />}
                    {query.data.reviews.length ? (
                        <ReviewList reviews={query.data.reviews} name={name} />
                    ) : (
                        <output className="text-sm text-muted-foreground">
                            Nenhuma avaliação corresponde aos filtros.
                        </output>
                    )}
                    <div className="flex items-center justify-between gap-2">
                        <Button
                            variant="outline"
                            disabled={page <= 1}
                            onClick={() => setFilters({ ...filters, page: page - 1 })}
                        >
                            Anterior
                        </Button>
                        <span className="text-xs text-muted-foreground">
                            {page} /{' '}
                            {Math.max(1, Math.ceil(query.data.total / query.data.page_size))}
                        </span>
                        <Button
                            variant="outline"
                            disabled={page * query.data.page_size >= query.data.total}
                            onClick={() => setFilters({ ...filters, page: page + 1 })}
                        >
                            Próxima
                        </Button>
                    </div>
                </>
            )}
        </div>
    );
}
