import { useQuery, useSuspenseQuery } from '@tanstack/react-query';
import { createFileRoute } from '@tanstack/react-router';
import {
    ArrowLeftRight,
    BellRing,
    BookOpenText,
    Bot,
    BriefcaseBusiness,
    Calculator,
    CalendarX2,
    Compass,
    GraduationCap,
    CircleHelp,
    CalendarRange,
    ChartColumn,
    FolderOpen,
    GitFork,
    Network,
    Search,
    MessagesSquare,
    University,
    Star
} from 'lucide-react';
import { Fragment, useState, type ReactNode } from 'react';

import { WhatsAppIcon } from '#/components/community/PlatformIcon';
import { GitHubIcon, REPOSITORY_URL } from '#/components/GitHubLink';
import { HeaderBar, HeaderTitle } from '#/components/HeaderBar';
import { CARD_CLASS, CardBody, MenuCard, useCardGrid } from '#/components/MenuCard';
import { ScaleSetting } from '#/components/profile/ScaleSetting';
import { ThemeSetting } from '#/components/profile/ThemeSetting';
import { TOOLS, ToolDialog, type ToolInfo } from '#/components/tools/ToolDialog';
import { buttonVariants } from '#/components/ui/button';
import { Card } from '#/components/ui/card';
import {
    Dialog,
    DialogContent,
    DialogDescription,
    DialogFooter,
    DialogHeader,
    DialogTitle
} from '#/components/ui/dialog';
import { appConfigQueryOptions, menuVisible } from '#/queries/app-config';
import { loadQuery } from '#/queries/load';
import { meQueryOptions } from '#/queries/me';

export const Route = createFileRoute('/_app/mais')({
    head: () => ({ meta: [{ title: 'Mais | Followw' }] }),
    staticData: {
        header: () => (
            <HeaderBar>
                <HeaderTitle>Mais</HeaderTitle>
            </HeaderBar>
        )
    },
    loader: ({ context }) =>
        loadQuery(context.queryClient, appConfigQueryOptions).catch(() => undefined),
    component: MaisPage
});

function MaisPage() {
    const { data: user } = useSuspenseQuery(meQueryOptions);
    const { data: config } = useQuery(appConfigQueryOptions);
    const courseId = user?.course?.id;
    const show = (key: string) => menuVisible(config, key);
    const tools = (['automatricula'] as const).filter(show);
    const groups: Record<string, Record<string, ReactNode>> = {
        Planejamento: {
            simulador: show('simulador') && (
                <MenuCard
                    link={{ to: '/simulador' }}
                    icon={<CalendarRange className="size-5" aria-hidden="true" />}
                    tone="bg-primary/10 text-primary"
                    title="Simulador de grades"
                    description="Monte e compare suas próximas grades."
                />
            ),
            faltas: show('faltas') && (
                <MenuCard
                    link={user ? { to: '/faltas' } : { to: '/login' }}
                    icon={<CalendarX2 className="size-5" aria-hidden="true" />}
                    tone="bg-destructive/10 text-destructive"
                    title="Simulador de faltas e trancamento"
                    description="Controle suas faltas e simule trancamentos."
                />
            ),
            formatura: show('formatura') && (
                <MenuCard
                    link={user ? { to: '/formatura' } : { to: '/login' }}
                    icon={<GraduationCap className="size-5" aria-hidden="true" />}
                    tone="bg-success/10 text-success"
                    title="Planejamento de formatura"
                    description="Acompanhe sua trajetória até a conclusão."
                />
            ),
            fluxo: show('fluxo') && (
                <MenuCard
                    link={
                        courseId != null
                            ? { to: '/cursos/$id', params: { id: courseId } }
                            : { to: '/login' }
                    }
                    icon={<GitFork className="size-5" aria-hidden="true" />}
                    tone="bg-flow-3/15 text-flow-3"
                    title="Fluxo acadêmico"
                    description="Consulte disciplinas e pré-requisitos."
                />
            ),
            estatisticas: show('estatisticas') && (
                <MenuCard
                    link={{ to: '/estatisticas' }}
                    icon={<ChartColumn className="size-5" aria-hidden="true" />}
                    tone="bg-flow-2/15 text-flow-2"
                    title="Estatísticas comparadas"
                    description="Compare você, seu curso e a UnB."
                />
            ),
            equivalencias: show('equivalencias') && (
                <MenuCard
                    link={user ? { to: '/equivalencias' } : { to: '/login' }}
                    icon={<Network className="size-5" aria-hidden="true" />}
                    tone="bg-info/10 text-info"
                    title="Mapa de equivalências"
                    description="Descubra onde seu histórico pode ser aproveitado."
                />
            )
        },
        Comunidade: {
            grupos: show('grupos') && (
                <MenuCard
                    link={{ to: '/grupos' }}
                    icon={<WhatsAppIcon className="size-5" />}
                    tone="bg-success/10 text-success"
                    title="Grupos das turmas"
                    description="WhatsApp, Telegram, Teams e Aprender 3."
                />
            ),
            avaliacoes: show('avaliacoes') && (
                <MenuCard
                    link={{ to: '/avaliacoes' }}
                    icon={<Star className="size-5" aria-hidden="true" />}
                    tone="bg-warning/10 text-warning"
                    title="Avaliações de professores"
                    description="Avaliações, rankings e busca por matéria."
                />
            ),
            materiais: show('materiais') && (
                <MenuCard
                    link={{ to: '/materiais' }}
                    icon={<FolderOpen className="size-5" aria-hidden="true" />}
                    tone="bg-info/10 text-info"
                    title="Material das matérias"
                    description="Provas, listas e resumos compartilhados."
                />
            ),
            comunidade: show('comunidade') && (
                <MenuCard
                    link={{ to: '/comunidade' }}
                    icon={<MessagesSquare className="size-5" aria-hidden="true" />}
                    tone="bg-flow-5/15 text-flow-5"
                    title="Dúvidas e posts"
                    description="Converse com outros estudantes."
                />
            ),
            estagios: show('estagios') && (
                <MenuCard
                    link={{ to: '/estagios' }}
                    icon={<BriefcaseBusiness className="size-5" aria-hidden="true" />}
                    tone="bg-flow-4/15 text-flow-4"
                    title="Estágios"
                    description="Encontre oportunidades de estágio."
                />
            ),
            mural_unb: show('mural_unb') && (
                <MenuCard
                    link={{ to: '/mural-unb' }}
                    icon={<University className="size-5" aria-hidden="true" />}
                    tone="bg-info/10 text-info"
                    title="Mural UnB"
                    description="Bolsas, transporte e serviços oficiais."
                />
            ),
            guias: show('guias') && (
                <MenuCard
                    link={{ to: '/guias' }}
                    icon={<BookOpenText className="size-5" aria-hidden="true" />}
                    tone="bg-flow-1/15 text-flow-1"
                    title="Guias da UnB"
                    description="Informações úteis sobre a universidade."
                />
            ),
            achados: show('achados') && (
                <MenuCard
                    link={{ to: '/achados-e-perdidos' }}
                    icon={<Search className="size-5" aria-hidden="true" />}
                    tone="bg-flow-3/15 text-flow-3"
                    title="Achados e perdidos"
                    description="Consulte e publique avisos de objetos."
                />
            )
        },
        Ferramentas: {
            monitor: show('monitor') && (
                <MenuCard
                    link={{ to: '/monitor-de-vagas' }}
                    icon={<BellRing className="size-5" aria-hidden="true" />}
                    tone="bg-info/10 text-info"
                    title="Monitor de vagas (Extraordinária)"
                    description="Receba avisos quando surgirem vagas."
                />
            ),
            simulador_pas: show('simulador_pas') && config?.flags?.pas_simulator !== false && (
                <MenuCard
                    link={{ to: '/simulador-pas' }}
                    icon={<Compass className="size-5" aria-hidden="true" />}
                    tone="bg-warning/10 text-warning"
                    title="Simulador de nota do PAS"
                    description="Calcule sua nota e planeje seu ingresso."
                />
            ),
            comparar_cursos: show('comparar_cursos') && config?.flags?.course_compare !== false && (
                <MenuCard
                    link={{ to: '/comparar-cursos' }}
                    icon={<ArrowLeftRight className="size-5" aria-hidden="true" />}
                    tone="bg-info/10 text-info"
                    title="Comparar cursos e turnos"
                    description="Compare cortes, currículos e indicadores."
                />
            ),
            simulador_ira: (!user || user.level === 'Graduação') && show('simulador_ira') && (
                <MenuCard
                    link={user ? { to: '/perfil/simulador' } : { to: '/login' }}
                    icon={<Calculator className="size-5" aria-hidden="true" />}
                    tone="bg-flow-6/15 text-flow-6"
                    title="Simular IRA, MP e integralização"
                    description="Simule suas menções e índices acadêmicos."
                />
            ),
            ...Object.fromEntries(
                tools.map((key) => [
                    key,
                    <ToolCard
                        key={key}
                        tool={{ ...TOOLS[key], href: config?.links[key] ?? null }}
                        icon={<Bot className="size-5" aria-hidden="true" />}
                        tone="bg-primary/10 text-primary"
                        description="Robô de matrícula extraordinária, no seu computador."
                    />
                ])
            )
        },
        Ajuda: {
            suporte: show('suporte') && (
                <MenuCard
                    link={{ to: '/suporte' }}
                    icon={<CircleHelp className="size-5" aria-hidden="true" />}
                    tone="bg-destructive/10 text-destructive"
                    title="Suporte e ajuda"
                    description="Envie sugestões e relate problemas."
                />
            ),
            contribua: show('contribua') && <ContributeCard />
        }
    };

    const cardsByKey: Record<string, ReactNode> = Object.assign({}, ...Object.values(groups));
    const configuredOrder = config?.menu_order;
    const assignedElsewhere = (group: string) => {
        if (!configuredOrder) return new Set<string>();
        const set = new Set<string>();
        for (const [otherGroup, keys] of Object.entries(configuredOrder)) {
            if (otherGroup !== group) {
                for (const key of keys) set.add(key);
            }
        }
        return set;
    };

    return (
        <div className="flex flex-col gap-5 pb-8">
            {!Object.values(cardsByKey).some(Boolean) && (
                <p className="rounded-2xl bg-card p-6 text-center text-sm text-muted-foreground">
                    Nenhum cartão disponível no momento.
                </p>
            )}
            {[...new Set([...Object.keys(configuredOrder ?? {}), ...Object.keys(groups)])]
                .filter((title) => Object.hasOwn(groups, title))
                .map((title) => {
                    const defaultGroupCards = groups[title];
                    const explicit = configuredOrder?.[title] ?? [];
                    const elsewhere = assignedElsewhere(title);
                    const fallbackDefaults = Object.keys(defaultGroupCards).filter(
                        (k) => !elsewhere.has(k)
                    );
                    const order = [...new Set([...explicit, ...fallbackDefaults])];
                    const resolvedCards: Record<string, ReactNode> = {};
                    for (const key of order) {
                        const node = cardsByKey[key];
                        if (node) resolvedCards[key] = node;
                    }
                    return (
                        <MenuGroup key={title} title={title} cards={resolvedCards} order={order} />
                    );
                })}
            {/* quem não entrou não tem perfil: os ajustes de exibição ficam aqui */}
            {!user && (
                <Card className="px-4 py-1">
                    <ThemeSetting />
                    <ScaleSetting />
                </Card>
            )}
        </div>
    );
}

function ContributeCard() {
    const [open, setOpen] = useState(false);
    return (
        <>
            <button type="button" className={CARD_CLASS} onClick={() => setOpen(true)}>
                <CardBody
                    icon={<GitHubIcon className="size-5" />}
                    tone="bg-primary/10 text-primary"
                    title="Contribua com o Followw"
                    description="Ajude a melhorar o projeto no GitHub."
                />
            </button>
            <Dialog open={open} onOpenChange={setOpen}>
                <DialogContent>
                    <DialogHeader>
                        <DialogTitle>Contribua com o Followw</DialogTitle>
                        <DialogDescription>
                            Conte o que aconteceu ou descreva a melhoria que você gostaria de ver.
                        </DialogDescription>
                    </DialogHeader>
                    <ul className="list-disc space-y-2 pl-4 text-sm text-muted-foreground">
                        <li>
                            Para bugs, inclua os passos para repetir o problema e o resultado
                            esperado.
                        </li>
                        <li>
                            As issues são públicas. Remova matrículas, credenciais e informações
                            pessoais.
                        </li>
                        <li>
                            Estamos procurando pessoas desenvolvedoras. Se quiser ajudar a
                            desenvolver o Followw, apresente-se pelo GitHub do projeto.
                        </li>
                        <li>Para falhas de segurança, use um relato privado no GitHub.</li>
                    </ul>
                    <DialogFooter>
                        <a
                            href={REPOSITORY_URL + '/security/advisories/new'}
                            target="_blank"
                            rel="noopener noreferrer"
                            className={buttonVariants({ variant: 'outline' })}
                        >
                            Relatar falha de segurança
                        </a>
                        <a
                            href={REPOSITORY_URL + '/issues/new'}
                            target="_blank"
                            rel="noopener noreferrer"
                            className={buttonVariants()}
                        >
                            Abrir issue
                        </a>
                    </DialogFooter>
                </DialogContent>
            </Dialog>
        </>
    );
}

function ToolCard({
    tool,
    icon,
    tone,
    description
}: {
    tool: ToolInfo;
    icon: React.ReactNode;
    tone: string;
    description: string;
}) {
    const [open, setOpen] = useState(false);
    return (
        <>
            <button type="button" onClick={() => setOpen(true)} className={CARD_CLASS}>
                <CardBody icon={icon} tone={tone} title={tool.title} description={description} />
            </button>
            <ToolDialog tool={tool} open={open} onOpenChange={setOpen} />
        </>
    );
}

function MenuGroup({
    title,
    cards,
    order
}: {
    title: string;
    cards: Record<string, ReactNode>;
    order?: string[];
}) {
    const visible = [...new Set([...(order ?? []), ...Object.keys(cards)])].filter(
        (key) => cards[key]
    );
    const grid = useCardGrid();
    if (visible.length === 0) return null;
    return (
        <section className="flex flex-col gap-2">
            <h2 className="px-1 text-sm font-semibold text-muted-foreground">{title}</h2>
            <nav aria-label={title} {...grid}>
                {visible.map((key) => (
                    <Fragment key={key}>{cards[key]}</Fragment>
                ))}
            </nav>
        </section>
    );
}
