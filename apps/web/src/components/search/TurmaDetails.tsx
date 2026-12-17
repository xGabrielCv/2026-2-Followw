import { Link } from '@tanstack/react-router';

import type { TurmaProps } from '#/components/search/TurmaCard';

import { ClassroomCommunity } from '#/components/community/ClassroomCommunity';
import { ProfessorRatings } from '#/components/community/ProfessorRatings';
import { useProfessorRatings } from '#/components/community/RatingBadge';
import { SubjectOutcomesSection } from '#/components/OutcomeRates';
import { Prerequisites } from '#/components/search/Prerequisites';
import { RequirementList } from '#/components/search/RequirementList';
import { OCCUPANCY_COLOR } from '#/components/search/Seats';
import { SubjectDisclosure } from '#/components/search/SubjectDisclosure';
import { SubjectSearchLink } from '#/components/search/SubjectSearchLink';
import { SubjectStatistics } from '#/components/search/SubjectStatistics';
import { canAddToSchedule } from '#/lib/offer';
import { unitLabel } from '#/lib/profile';
import { describeSchedule, nowInBrasilia } from '#/lib/schedule';
import { cn } from '#/lib/shadcn';
import { displayUnlocks, subjectLabel } from '#/lib/subject-display';
import { useAppConfig } from '#/queries/app-config';
import { displayedRequirements, seats } from '#/queries/subjects';

export function TurmaDetails({ subject, classroom }: TurmaProps) {
    const { prerequisites, corequisites, equivalences, specificEquivalences } =
        displayedRequirements(subject);
    const dependents = displayUnlocks(subject.unlocks ?? []);
    const status = seats(classroom);
    const ratings = useProfessorRatings(classroom.professors.map(({ siape }) => siape));
    const { calendar, allowCurrentSchedule } = useAppConfig();
    const canPlan = canAddToSchedule(classroom.semester, {
        today: nowInBrasilia().date,
        allowCurrentOutsideEnrollment: allowCurrentSchedule,
        custom: calendar
    });

    return (
        <div className="flex min-w-0 flex-col gap-4">
            {!canPlan && (
                <p className="rounded-xl bg-muted/60 px-3 py-2 text-xs text-muted-foreground">
                    Turma do semestre atual em modo visualização (adicionar ao simulador é liberado
                    durante a matrícula).
                </p>
            )}
            <dl className="grid grid-cols-2 gap-x-4 gap-y-3 rounded-xl bg-muted/40 p-4">
                <Detail label="Horário" className="col-span-2">
                    <span className="text-primary tabular-nums">
                        {describeSchedule(classroom.schedule) ?? 'Horário a definir'}
                    </span>
                </Detail>
                <Detail label="Local">{classroom.room ?? 'Local não informado'}</Detail>
                <Detail label="Unidade">
                    {subject.unit ? unitLabel(subject.unit) : 'Unidade não informada'}
                </Detail>
                <Detail label="Docentes" className="col-span-2">
                    {classroom.professors.length > 0
                        ? classroom.professors.map(({ name }, index) => (
                              <span key={name}>
                                  {index > 0 && ', '}
                                  <SubjectSearchLink query={name}>{name}</SubjectSearchLink>
                              </span>
                          ))
                        : 'Docentes não informados'}
                </Detail>
                {classroom.professors.some(({ siape }) => siape != null) && (
                    <Detail label="Avaliação dos docentes" className="col-span-2">
                        <ProfessorRatings professors={classroom.professors} ratings={ratings} />
                    </Detail>
                )}
                <Detail label="Carga horária">
                    {subject.hours == null ? 'Não informada' : `${subject.hours} horas`}
                </Detail>
                {subject.prerequisites?.length ? (
                    <Detail label="Pré-requisitos" className="col-span-2">
                        {prerequisites?.length ? (
                            <Prerequisites
                                key={subject.code}
                                preferred={prerequisites}
                                all={subject.prerequisites}
                            >
                                {(groups) => <RequirementList requirements={groups} />}
                            </Prerequisites>
                        ) : (
                            <RequirementList requirements={[]} />
                        )}
                    </Detail>
                ) : null}
                {subject.corequisites?.length ? (
                    <Detail label="Correquisitos" className="col-span-2">
                        <p className="mb-2 text-xs text-muted-foreground">
                            Podem ser cursados junto com esta matéria, conforme a regra acadêmica.
                        </p>
                        <RequirementList requirements={corequisites ?? []} />
                    </Detail>
                ) : null}
                {equivalences?.length ? (
                    <Detail label="Equivalências" className="col-span-2">
                        <RequirementList requirements={equivalences} />
                    </Detail>
                ) : null}
                {specificEquivalences?.length ? (
                    <Detail label="Equivalências específicas" className="col-span-2">
                        <RequirementList requirements={specificEquivalences} />
                    </Detail>
                ) : null}
                {dependents.length ? (
                    <Detail label="Desbloqueia" className="col-span-2">
                        <SubjectDisclosure count={dependents.length}>
                            <ul className="flex min-w-0 flex-col gap-1">
                                {dependents.map((item) => (
                                    <li key={item.code} className="min-w-0 wrap-anywhere">
                                        <SubjectSearchLink query={item.code}>
                                            {subjectLabel(item.name, item)}
                                        </SubjectSearchLink>
                                    </li>
                                ))}
                            </ul>
                        </SubjectDisclosure>
                    </Detail>
                ) : null}
                <Detail label="Vagas">
                    <span
                        className={cn('tabular-nums', status && OCCUPANCY_COLOR[status.occupancy])}
                    >
                        {status ? `${status.occupied}/${status.vacancies}` : 'Não informadas'}
                    </span>
                </Detail>
            </dl>
            <ClassroomCommunity
                code={subject.code}
                semester={classroom.semester}
                number={classroom.number}
                name={subject.name}
                professors={classroom.professors}
            />
            <Link
                to="/materiais/$code"
                params={{ code: subject.code }}
                className="text-sm font-medium text-primary"
            >
                Ver materiais desta matéria
            </Link>
            <SubjectOutcomesSection
                code={subject.code}
                professors={classroom.professors.map(({ name }) => name)}
            />
            <SubjectStatistics
                key={`${subject.code}/${classroom.semester}/${classroom.number}`}
                code={subject.code}
                classroom={classroom}
            />
        </div>
    );
}

function Detail({
    label,
    children,
    className
}: {
    label: string;
    children: React.ReactNode;
    className?: string;
}) {
    return (
        <div className={cn('min-w-0', className)}>
            <dt className="text-xs text-muted-foreground">{label}</dt>
            <dd className="mt-1 min-w-0 text-sm font-medium wrap-anywhere">{children}</dd>
        </div>
    );
}
