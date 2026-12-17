import { createFileRoute, Link, useNavigate } from '@tanstack/react-router';
import {
    CalendarCheck,
    ChartNoAxesColumn,
    CircleHelp,
    ClipboardCheck,
    Flag,
    ChartColumn,
    Users,
    Gauge,
    Layers,
    Hourglass,
    ListChecks,
    LockOpen,
    Route as RouteIcon,
    ShieldAlert,
    Sparkles,
    Target,
    Timer,
    Grid3x3
} from 'lucide-react';
import { useState } from 'react';

import { ErrorState } from '#/components/ErrorState';
import {
    GraduationEstimateNotice,
    GraduationMandatoryDialog,
    acknowledgeGraduationNotice,
    hasAcknowledgedGraduationNotice,
    resetGraduationNoticeVisit
} from '#/components/graduation/GraduationNotice';
import { MatrixSelector } from '#/components/graduation/MatrixSelector';
import { useGraduationData } from '#/components/graduation/useGraduationData';
import { BackHeader } from '#/components/HeaderBar';
import { CARD_CLASS, CardBody, useCardGrid } from '#/components/MenuCard';
import { GRADUATION_GROUP, GRADUATION_PAGES, graduationKey } from '#/lib/graduation-pages';
import { menuVisible, useAppConfig } from '#/queries/app-config';
import { loadQuery } from '#/queries/load';
import { meQueryOptions } from '#/queries/me';

const ICONS = {
    previsao: CalendarCheck,
    'trajetoria-curta': RouteIcon,
    'proxima-grade': Sparkles,
    'o-que-falta': ListChecks,
    'meta-semestre': Flag,
    progresso: ChartNoAxesColumn,
    'meu-ritmo': Gauge,
    'minha-turma': Users,
    'curso-em-numeros': ChartColumn,
    'horas-livres': Layers,
    libera: LockOpen,
    reprovar: ShieldAlert,
    gargalos: Target,
    assistente: CircleHelp,
    optativas: Hourglass,
    prazo: Timer,
    'mapa-do-fluxo': Grid3x3,
    checklist: ClipboardCheck
} as const;

export const Route = createFileRoute('/_app/formatura')({
    head: () => ({ meta: [{ title: 'Planejamento de formatura | Followw' }] }),
    loader: ({ context }) => loadQuery(context.queryClient, meQueryOptions),
    staticData: { header: () => <BackHeader to="/mais" title="Planejamento de formatura" /> },
    errorComponent: ErrorState,
    component: GraduationHub
});

function GraduationHub() {
    const navigate = useNavigate();
    const grid = useCardGrid();
    const { config, graduationNotice } = useAppConfig();
    const data = useGraduationData();
    const [dismissed, setDismissed] = useState(() => hasAcknowledgedGraduationNotice());
    const handleNoticeChange = (open: boolean) => {
        if (!open) acknowledgeGraduationNotice();
        setDismissed(!open);
    };
    const handleNoticeBack = () => {
        resetGraduationNoticeVisit();
        setDismissed(true);
        void navigate({ to: '/' });
    };
    const order = config?.menu_order?.[GRADUATION_GROUP] ?? [];
    const rank = (slug: string) => {
        const index = order.indexOf(graduationKey(slug));
        return index === -1 ? order.length : index;
    };
    const pages = GRADUATION_PAGES.filter((page) =>
        menuVisible(config, graduationKey(page.slug))
    ).toSorted((a, b) => rank(a.slug) - rank(b.slug));
    return (
        <div className="flex flex-col gap-3 pb-6">
            <GraduationMandatoryDialog
                open={graduationNotice && !dismissed}
                onOpenChange={handleNoticeChange}
                onBack={handleNoticeBack}
            />
            <GraduationEstimateNotice />
            {data.automaticMatrix && data.matrix && (
                <MatrixSelector
                    automatic={data.automaticMatrix}
                    active={data.matrix}
                    matrixId={data.selectedMatrixId}
                    onChange={data.setMatrixId}
                />
            )}
            <p className="px-1 text-sm text-muted-foreground">
                Ferramentas para chegar à formatura, calculadas no seu aparelho com o histórico e o
                fluxo do seu curso.
            </p>
            {pages.length === 0 && (
                <p className="rounded-xl bg-muted p-3 text-sm text-muted-foreground">
                    Nenhuma opção disponível no momento.
                </p>
            )}
            <nav aria-label="Opções do planejamento" {...grid}>
                {pages.map((page) => {
                    const Icon = ICONS[page.slug];
                    return (
                        <Link
                            key={page.slug}
                            to="/formatura/$secao"
                            params={{ secao: page.slug }}
                            className={CARD_CLASS}
                        >
                            <CardBody
                                icon={<Icon className="size-5" aria-hidden="true" />}
                                tone={page.tone}
                                title={page.title}
                                description={page.description}
                            />
                        </Link>
                    );
                })}
            </nav>
        </div>
    );
}
