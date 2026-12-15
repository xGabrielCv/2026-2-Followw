import type { AssessmentKind, Modality, Retake, ReviewTag } from '#/lib/reviews';
import type { components } from '#/queries/schema.gen';

import {
    ASSESSMENT_LABELS,
    CRITERIA_GROUPS,
    criterionScale,
    criterionTone,
    MODALITY_LABELS,
    NEGATIVE_TAGS,
    RETAKE_LABELS,
    TAG_LABELS
} from '#/lib/reviews';
import { cn } from '#/lib/shadcn';

type Breakdown = components['schemas']['Breakdown'];

const sum = (counts: Record<string, number>) =>
    Object.values(counts).reduce((total, value) => total + value, 0);

/** O que os alunos disseram em conjunto: médias por critério, "voltaria a cursar", marcas e avaliações. */
export function ReviewBreakdown({ breakdown }: { breakdown: Breakdown }) {
    const groups = CRITERIA_GROUPS.map(
        (group) =>
            [group.title, group.items.filter(([key]) => breakdown.criteria[key] != null)] as const
    ).filter(([, items]) => items.length > 0);
    const retakeTotal = sum(breakdown.would_retake);
    const retakeYes = breakdown.would_retake.sim ?? 0;
    const tags = Object.entries(breakdown.tags);
    const kinds = Object.entries(breakdown.assessment_types);
    const modalities = Object.entries(breakdown.modality);
    if (!groups.length && !retakeTotal && !tags.length && !kinds.length && !modalities.length)
        return null;
    return (
        <div className="flex flex-col gap-4" aria-label="Resumo dos critérios">
            {retakeTotal > 0 && (
                <p className="text-sm">
                    <span className="text-2xl font-bold text-primary tabular-nums">
                        {Math.round((retakeYes / retakeTotal) * 100)}%
                    </span>{' '}
                    <span className="text-muted-foreground">
                        voltariam a cursar com o docente · {retakeTotal}{' '}
                        {retakeTotal === 1 ? 'resposta' : 'respostas'}
                        {Object.entries(breakdown.would_retake).length > 1 &&
                            ` (${Object.entries(breakdown.would_retake)
                                // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- chaves vêm da API
                                .map(([key, count]) => `${RETAKE_LABELS[key as Retake]}: ${count}`)
                                .join(', ')})`}
                    </span>
                </p>
            )}
            {groups.map(([title, items]) => (
                <div key={title} className="flex flex-col gap-2">
                    <h3 className="text-xs font-semibold tracking-wide text-muted-foreground uppercase">
                        {title}
                    </h3>
                    <ul className="flex flex-col gap-2">
                        {items.map(([key, label]) => {
                            const average = breakdown.criteria[key] ?? 0;
                            return (
                                <li key={key} className="flex flex-col gap-1">
                                    <div className="flex items-baseline justify-between gap-2 text-sm">
                                        <span>{label}</span>
                                        <span className="font-semibold tabular-nums">
                                            {average.toLocaleString('pt-BR', {
                                                minimumFractionDigits: 1
                                            })}
                                            <span className="font-normal text-muted-foreground">
                                                {' '}
                                                / 5
                                            </span>
                                        </span>
                                    </div>
                                    <div
                                        className="h-1.5 overflow-hidden rounded-full bg-muted"
                                        aria-hidden="true"
                                    >
                                        <div
                                            className={cn(
                                                'h-full rounded-full',
                                                criterionTone(average, criterionScale(key))
                                            )}
                                            style={{ width: `${(average / 5) * 100}%` }}
                                        />
                                    </div>
                                </li>
                            );
                        })}
                    </ul>
                </div>
            ))}
            {tags.length > 0 && (
                <ul className="flex flex-wrap gap-1.5" aria-label="Mais citados">
                    {tags.map(([tag, count]) => (
                        <li
                            key={tag}
                            className={cn(
                                'rounded-full px-2.5 py-1 text-xs',
                                // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- chaves vêm da API
                                NEGATIVE_TAGS.has(tag as ReviewTag)
                                    ? 'bg-warning/15 text-warning'
                                    : 'bg-primary/10 text-primary'
                            )}
                        >
                            {/* oxlint-disable-next-line typescript/no-unsafe-type-assertion -- chaves vêm da API */}
                            {TAG_LABELS[tag as ReviewTag]}{' '}
                            <span className="font-semibold tabular-nums">{count}</span>
                        </li>
                    ))}
                </ul>
            )}
            {(kinds.length > 0 || modalities.length > 0) && (
                <p className="text-xs text-muted-foreground">
                    {kinds.length > 0 &&
                        `Avalia por: ${kinds
                            // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- chaves vêm da API
                            .map(([kind]) => ASSESSMENT_LABELS[kind as AssessmentKind])
                            .join(', ')}. `}
                    {modalities.length > 0 &&
                        `Formato: ${modalities
                            // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- chaves vêm da API
                            .map(([key]) => MODALITY_LABELS[key as Modality])
                            .join(', ')}.`}
                </p>
            )}
        </div>
    );
}
