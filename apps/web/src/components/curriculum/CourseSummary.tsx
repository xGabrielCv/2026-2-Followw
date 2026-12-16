import { useQuery } from '@tanstack/react-query';
import { Building2, Clock3, GraduationCap, Layers } from 'lucide-react';
import { useMemo } from 'react';

import type { PublicCourse } from '#/queries/courses';
import type { CourseCurriculum } from '#/queries/curriculum';

import { CourseIndicatorsDrawer } from '#/components/curriculum/CourseIndicatorsDrawer';
import { normalizeCurriculum } from '#/lib/curriculum/model';
import { buildCompletedMap, estimatedProgress } from '#/lib/curriculum/progress';
import { titleCase, unitLabel } from '#/lib/profile';
import { allClassroomsQueryOptions } from '#/queries/classrooms';
import { courseQueryOptions } from '#/queries/courses';
import { curriculumQueryOptions, shiftLabels } from '#/queries/curriculum';
import { useCompletedSubjects } from '#/queries/settings';

export interface CourseSummaryProps {
    totalWorkload?: number | null;
    course: Pick<PublicCourse, 'id' | 'name' | 'shift'>;
    entrySemester?: string | null;
    unit?: { code?: string | null; name: string } | null;
    fetchCourse?: boolean;
    estimate?: boolean;
    matrixId?: number;
    onMatrixChange?: (id?: number) => void;
}

/** Erros e carregamento ficam com a página; aqui só o que já estiver em cache. */
export function CourseSummary({
    course,
    entrySemester,
    totalWorkload,
    unit: providedUnit,
    fetchCourse = true,
    matrixId,
    onMatrixChange,
    estimate = false
}: CourseSummaryProps) {
    const listed = useQuery({
        ...courseQueryOptions(course.id),
        enabled: fetchCourse && providedUnit === undefined
    });
    const matrix = useQuery({
        ...curriculumQueryOptions(course.id, entrySemester ?? '', undefined, totalWorkload),
        enabled: Boolean(entrySemester)
    });
    const unit = providedUnit !== undefined ? providedUnit : listed.data?.unit;
    const alternate = useQuery({
        ...curriculumQueryOptions(course.id, entrySemester ?? '', matrixId, totalWorkload),
        enabled: Boolean(entrySemester && matrixId)
    });
    const curriculum = matrixId ? alternate.data : matrix.data;
    const shift = course.shift ?? (curriculum?.shift && shiftLabels[curriculum.shift]);
    const flow = useMemo(() => (curriculum ? normalizeCurriculum(curriculum) : null), [curriculum]);
    const meta = curriculum && `Matriz ${curriculum.code} - ${curriculum.valid_from}`;

    return (
        <section aria-label="Informações do curso">
            <p className="text-xs font-medium tracking-wide text-muted-foreground">
                {unit?.code && <span className="font-semibold text-primary">{unit.code}</span>}
                {unit?.code && meta && ' · '}
                {meta}
            </p>
            {onMatrixChange && matrix.data?.alternatives?.length ? (
                <label className="mt-2 flex flex-col gap-1 text-xs text-muted-foreground">
                    Matriz para consulta
                    <select
                        className="w-full min-w-0 rounded-lg border bg-background p-2 text-sm text-foreground"
                        value={matrixId ?? ''}
                        onChange={(event) =>
                            onMatrixChange(Number(event.target.value) || undefined)
                        }
                    >
                        <option value="">Automática · {matrix.data.code}</option>
                        {matrix.data.alternatives.map((option) => (
                            <option key={option.sigaa_id} value={option.sigaa_id}>
                                {option.code} · {option.matrix}
                            </option>
                        ))}
                    </select>
                </label>
            ) : null}
            <h2 className="mt-1 text-xl leading-tight font-semibold tracking-tight text-balance">
                {course.name}
            </h2>
            <ul className="mt-3 flex flex-col gap-1 text-sm text-muted-foreground desk:flex-row desk:flex-wrap desk:gap-x-6">
                <SummaryItem icon={Clock3}>
                    <span className="font-medium text-primary">
                        {[shift ? titleCase(shift) : 'Turno não informado', curriculum?.modality]
                            .filter(Boolean)
                            .join(' · ')}
                    </span>
                </SummaryItem>
                {curriculum?.degree && (
                    <SummaryItem icon={GraduationCap}>{titleCase(curriculum.degree)}</SummaryItem>
                )}
                <SummaryItem icon={Building2}>
                    {unit ? unitLabel({ name: unit.name }) : 'Unidade não informada'}
                </SummaryItem>
                {curriculum && flow && (
                    <SummaryItem icon={Layers}>
                        {[
                            plural(flow.periods.length, 'semestre', 'semestres'),
                            plural(
                                flow.subjects.length,
                                'matéria obrigatória',
                                'matérias obrigatórias'
                            )
                        ].join(' · ')}
                    </SummaryItem>
                )}
            </ul>
            <CourseIndicatorsDrawer
                courseId={course.id}
                courseName={course.name}
                degree={curriculum?.degree}
                modality={curriculum?.modality}
            />
            {estimate && curriculum && <EstimatedCourseProgress curriculum={curriculum} />}
        </section>
    );
}

function EstimatedCourseProgress({ curriculum }: { curriculum: CourseCurriculum }) {
    const history = useQuery(allClassroomsQueryOptions);
    const { codes: completedCodes } = useCompletedSubjects();
    const progress = useMemo(() => {
        if (!history.data && completedCodes.size === 0) return null;
        return estimatedProgress(curriculum, buildCompletedMap(history.data, completedCodes));
    }, [curriculum, history.data, completedCodes]);

    if (!progress) return null;

    return (
        <div
            aria-label="Integralização estimada neste curso"
            className="mt-3 flex flex-col gap-1.5 rounded-xl border bg-card p-3"
        >
            <div className="flex items-baseline justify-between gap-2 text-xs">
                <span className="font-medium text-foreground">
                    Integralização estimada neste curso
                </span>
                <span className="font-semibold text-primary tabular-nums">
                    {progress.percentage.toLocaleString('pt-BR', { maximumFractionDigits: 1 })}%
                </span>
            </div>
            <div className="h-1.5 w-full overflow-hidden rounded-full bg-muted" aria-hidden="true">
                <div
                    className="h-full rounded-full bg-primary transition-all"
                    style={{ width: `${Math.min(100, Math.round(progress.percentage))}%` }}
                />
            </div>
            <p className="text-[11px] text-muted-foreground tabular-nums">
                {progress.completed}h de {progress.total}h aproveitáveis com base nas suas matérias
                concluídas (cálculo local no aparelho).
            </p>
        </div>
    );
}

function plural(count: number, one: string, many: string) {
    return `${count} ${count === 1 ? one : many}`;
}

function SummaryItem({
    icon: Icon,
    children
}: {
    icon: React.FC<{ className?: string }>;
    children: React.ReactNode;
}) {
    return (
        <li className="flex items-start gap-2">
            <Icon className="mt-1 size-3.5 shrink-0" />
            <span className="min-w-0">{children}</span>
        </li>
    );
}
