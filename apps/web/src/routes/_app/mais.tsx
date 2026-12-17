import { useQuery, useSuspenseQuery } from '@tanstack/react-query';
import { createFileRoute } from '@tanstack/react-router';
import {
    ArrowLeftRight,
    Award,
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
                    description="Monte várias grades do próximo semestre e compare."
                />
            ),
            faltas: show('faltas') && (
                <MenuCard
                    link={user ? { to: '/faltas' } : { to: '/login' }}
                    icon={<CalendarX2 className="size-5" aria-hidden="true" />}
                    tone="bg-destructive/10 text-destructive"
                    title="Simulador de faltas e trancamento"
                    description={
                        user
                            ? 'Faltas por turma e o efeito de trancar no IRA.'
                            : 'Entre com o SIGAA para simular suas faltas e trancamentos.'
                    }
                />
            ),
            formatura: show('formatura') && (
                <MenuCard
                    link={user ? { to: '/formatura' } : { to: '/login' }}
                    icon={<GraduationCap className="size-5" aria-hidden="true" />}
                    tone="bg-success/10 text-success"
                    title="Planejamento de formatura"
                    description={
                        user
                            ? 'Previsão, trajetória e tudo o que falta para formar.'
                            : 'Entre com o SIGAA para planejar sua formatura.'
                    }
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
                    description={
                        courseId != null
                            ? 'Seu fluxo, o que falta e as estatísticas do curso.'
                            : 'Entre com o SIGAA para ver o fluxo do seu curso.'
                    }
                />
            ),
            estatisticas: show('estatisticas') && (
                <MenuCard
                    link={{ to: '/estatisticas' }}
                    icon={<ChartColumn className="size-5" aria-hidden="true" />}
                    tone="bg-flow-2/15 text-flow-2"
                    title="Estatísticas comparadas"
                    description="Você, seu curso e a UnB, comparados no seu aparelho."
                />
            ),
            comparar_cursos: show('comparar_cursos') && config?.flags?.course_compare !== false && (
                <MenuCard
                    link={{ to: '/comparar-cursos' }}
                    icon={<ArrowLeftRight className="size-5" aria-hidden="true" />}
                    tone="bg-info/10 text-info"
                    title="Comparar cursos e turnos"
                    description="Notas de corte (PAS/Vestibular) e indicadores DPO lado a lado."
                />
            ),
            simulador_ira: (!user || user.level === 'Graduação') && show('simulador_ira') && (
                <MenuCard
                    link={user ? { to: '/perfil/simulador' } : { to: '/login' }}
                    icon={<Calculator className="size-5" aria-hidden="true" />}
                    tone="bg-flow-6/15 text-flow-6"
                    title="Simular IRA e MP"
                    description={
                        user
                            ? 'Simule suas menções e veja o impacto no IRA e no MP.'
                            : 'Entre com o SIGAA para simular seu IRA e MP.'
                    }
                />
            ),
            simulador_pas: show('simulador_pas') && config?.flags?.pas_simulator !== false && (
                <MenuCard
                    link={{ to: '/simulador-pas' }}
                    icon={<Compass className="size-5" aria-hidden="true" />}
                    tone="bg-warning/10 text-warning"
                    title="Simulador de nota do PAS"
                    description="Calcule seu argumento final e compare com os cortes do Cebraspe."
                />
            ),
            notas_pas: show('notas_pas') && (
                <MenuCard
                    link={{ to: '/buscar', search: { category: 'courses' } }}
                    icon={<Award className="size-5" aria-hidden="true" />}
                    tone="bg-flow-5/15 text-flow-5"
                    title="Notas de corte e indicadores"
                    description="PAS, evasão e dados públicos dos cursos."
                />
            ),
            equivalencias: show('equivalencias') && (
                <MenuCard
                    link={user ? { to: '/equivalencias' } : { to: '/login' }}
                    icon={<Network className="size-5" aria-hidden="true" />}
                    tone="bg-info/10 text-info"
                    title="Mapa de equivalências"
                    description={
                        user
                            ? 'O que o seu histórico vale em outras matérias e cursos.'
                            : 'Entre com o SIGAA para ver suas equivalências.'
                    }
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
                    description="WhatsApp, Telegram, Teams e Aprender 3 de cada turma."
                />
            ),
            avaliacoes: show('avaliacoes') && (
                <MenuCard
                    link={{ to: '/avaliacoes' }}
                    icon={<Star className="size-5" aria-hidden="true" />}
                    tone="bg-warning/10 text-warning"
                    title="Avaliações de professores"
                    description="Notas anônimas, ranking e busca por matéria."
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
                    description="Pergunte e converse com outros alunos, anonimamente."
                />
            ),
            achados: show('achados') && (
                <MenuCard
                    link={{ to: '/achados-e-perdidos' }}
                    icon={<Search className="size-5" aria-hidden="true" />}
                    tone="bg-flow-3/15 text-flow-3"
                    title="Achados e perdidos"
                    description="Consulte ou publique avisos de objetos no campus."
                />
            ),
            guias: show('guias') && (
                <MenuCard
                    link={{ to: '/guias' }}
                    icon={<BookOpenText className="size-5" aria-hidden="true" />}
                    tone="bg-flow-1/15 text-flow-1"
                    title="Guias da UnB"
                    description="Estágio, matrícula, documentos e mais, pela comunidade."
                />
            ),
            estagios: show('estagios') && (
                <MenuCard
                    link={{ to: '/estagios' }}
                    icon={<BriefcaseBusiness className="size-5" aria-hidden="true" />}
                    tone="bg-flow-4/15 text-flow-4"
                    title="Estágios"
                    description="Vagas do mural do SIGAA, com filtros e bolsa."
                />
            ),
            mural_unb: show('mural_unb') && (
                <MenuCard
                    link={{ to: '/mural-unb' }}
                    icon={<University className="size-5" aria-hidden="true" />}
                    tone="bg-info/10 text-info"
                    title="Mural UnB"
                    description="Transporte, mapas, bolsas e serviços oficiais da universidade."
                />
            )
        },
        Ferramentas: {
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
            ),
            monitor: show('monitor') && (
                <MenuCard
                    link={{ to: '/monitor-de-vagas' }}
                    icon={<BellRing className="size-5" aria-hidden="true" />}
                    tone="bg-info/10 text-info"
                    title="Monitor de vagas (Extraordinária)"
                    description="Aviso no celular ou computador quando abrir vaga."
                />
            )
        },
        Ajuda: {
            suporte: show('suporte') && (
                <MenuCard
                    link={{ to: '/suporte' }}
                    icon={<CircleHelp className="size-5" aria-hidden="true" />}
                    tone="bg-destructive/10 text-destructive"
                    title="Suporte e ajuda"
                    description="Envie sugestões, relate problemas e acompanhe seus pedidos."
                />
            ),
            contribua: show('contribua') && <ContributeCard />
        }
    };

    return (
        <div className="flex flex-col gap-5 pb-8">
            {Object.entries(groups).map(([title, cards]) => (
                <MenuGroup
                    key={title}
                    title={title}
                    cards={cards}
                    order={config?.menu_order?.[title]}
                />
            ))}
            {/* quem não entrou não tem perfil: o ajuste de tamanho fica aqui */}
            {!user && (
                <Card className="px-4 py-1">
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
                    description="Sugira melhorias ou relate um problema no GitHub."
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
