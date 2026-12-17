import { createFileRoute, Link, notFound, rootRouteId } from '@tanstack/react-router';

import { ErrorCard, ErrorState } from '#/components/ErrorState';
import { CohortSection } from '#/components/graduation/CohortSection';
import { DeadlineSection, FlowHeatSection } from '#/components/graduation/DeadlineSections';
import { GraduationEstimateNotice } from '#/components/graduation/GraduationNotice';
import { MatrixSelector } from '#/components/graduation/MatrixSelector';
import {
    ChecklistSection,
    ElectivesSection,
    FailureSection,
    CourseNumbersSection,
    FreeHoursSection,
    MyPaceSection,
    ProgressSection
} from '#/components/graduation/PlanSections';
import {
    AssistantSection,
    BottlenecksSection,
    FastestSection,
    ForecastSection,
    NextTermSection,
    RemainingSection,
    TargetSection,
    UnlockSection
} from '#/components/graduation/Sections';
import { useGraduationData } from '#/components/graduation/useGraduationData';
import { BackHeader } from '#/components/HeaderBar';
import { LoginPromptCard } from '#/components/home/LoginPromptCard';
import { LoadingText } from '#/components/LoadingText';
import { findGraduationPage } from '#/lib/graduation-pages';
import { loadQuery } from '#/queries/load';
import { meQueryOptions } from '#/queries/me';

export const Route = createFileRoute('/_app/formatura_/$secao')({
    params: {
        parse: ({ secao }) => {
            if (!findGraduationPage(secao)) throw notFound({ routeId: rootRouteId });
            return { secao };
        }
    },
    head: ({ params }) => ({
        meta: [{ title: `${findGraduationPage(params.secao)?.title ?? 'Formatura'} | Followw` }]
    }),
    staticData: { header: () => <BackHeader to="/formatura" title="Planejamento de formatura" /> },
    loader: ({ context }) => loadQuery(context.queryClient, meQueryOptions),
    errorComponent: ErrorState,
    component: GraduationPage
});

function GraduationPage() {
    const { secao } = Route.useParams();
    return <GraduationSection secao={secao} />;
}

export function GraduationSection({ secao }: { secao: string }) {
    const page = findGraduationPage(secao);
    const data = useGraduationData();
    if (data.status === 'login') return <LoginPromptCard />;
    if (data.status === 'loading') return <LoadingText>Carregando o seu curso...</LoadingText>;
    if (data.status === 'error')
        return <ErrorCard message="Não foi possível carregar o seu curso." onRetry={data.retry} />;
    if (data.status === 'unavailable' || !data.user || !data.planning)
        return (
            <p className="text-sm text-muted-foreground">
                O planejamento precisa do curso e do semestre de ingresso do seu perfil.{' '}
                <Link to="/perfil" className="font-bold text-primary">
                    Abrir perfil
                </Link>
            </p>
        );
    const ready = { ...data, user: data.user, planning: data.planning };
    return (
        <div className="flex flex-col gap-3 pb-8">
            <div className="px-1">
                <h1 className="text-xl font-semibold tracking-tight">{page?.title}</h1>
                <p className="text-sm text-muted-foreground">{page?.description}</p>
            </div>
            <GraduationEstimateNotice />
            {data.automaticMatrix && data.matrix && (
                <MatrixSelector
                    automatic={data.automaticMatrix}
                    active={data.matrix}
                    matrixId={data.selectedMatrixId}
                    onChange={data.setMatrixId}
                />
            )}
            {secao === 'previsao' && <ForecastSection data={ready} />}
            {secao === 'trajetoria-curta' && <FastestSection data={ready} />}
            {secao === 'proxima-grade' && <NextTermSection data={ready} />}
            {secao === 'o-que-falta' && <RemainingSection data={ready} />}
            {secao === 'meta-semestre' && <TargetSection data={ready} />}
            {secao === 'progresso' && <ProgressSection data={ready} />}
            {secao === 'minha-turma' && <CohortSection data={ready} />}
            {secao === 'curso-em-numeros' && <CourseNumbersSection data={ready} />}
            {secao === 'meu-ritmo' && <MyPaceSection data={ready} />}
            {secao === 'horas-livres' && <FreeHoursSection data={ready} />}
            {secao === 'libera' && <UnlockSection data={ready} />}
            {secao === 'reprovar' && <FailureSection data={ready} />}
            {secao === 'gargalos' && <BottlenecksSection data={ready} />}
            {secao === 'assistente' && <AssistantSection data={ready} />}
            {secao === 'optativas' && <ElectivesSection data={ready} />}
            {secao === 'prazo' && <DeadlineSection data={ready} />}
            {secao === 'mapa-do-fluxo' && <FlowHeatSection data={ready} />}
            {secao === 'checklist' && <ChecklistSection data={ready} />}
        </div>
    );
}
