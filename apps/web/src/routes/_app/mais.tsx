import { useQuery, useSuspenseQuery } from '@tanstack/react-query';
import { createFileRoute, Link, type LinkProps } from '@tanstack/react-router';
import {
    Award,
    BellRing,
    BookOpenText,
    Bot,
    BriefcaseBusiness,
    Calculator,
    CircleHelp,
    CalendarRange,
    ChartColumn,
    ChevronRight,
    FolderOpen,
    GitFork,
    Search,
    MessagesSquare,
    Star
} from 'lucide-react';
import { Fragment, useState, type ReactNode } from 'react';

import { WhatsAppIcon } from '#/components/community/PlatformIcon';
import { GitHubIcon, REPOSITORY_URL } from '#/components/GitHubLink';
import { HeaderBar, HeaderTitle } from '#/components/HeaderBar';
import { TOOLS, ToolDialog, type ToolInfo } from '#/components/tools/ToolDialog';
import { buttonVariants } from '#/components/ui/button';
import {
    Dialog,
    DialogContent,
    DialogDescription,
    DialogFooter,
    DialogHeader,
    DialogTitle
} from '#/components/ui/dialog';
import { cn } from '#/lib/shadcn';
import { appConfigQueryOptions, menuVisible } from '#/queries/app-config';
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
    component: MaisPage
});

function MaisPage() {
    const { data: user } = useSuspenseQuery(meQueryOptions);
    const { data: config } = useQuery(appConfigQueryOptions);
    const courseId = user?.course?.id;
    const show = (key: string) => menuVisible(config, key);
    const tools = (['automatricula', 'monitor'] as const).filter(show);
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
            notas_pas: show('notas_pas') && (
                <MenuCard
                    link={{ to: '/buscar', search: { category: 'courses' } }}
                    icon={<Award className="size-5" aria-hidden="true" />}
                    tone="bg-flow-5/15 text-flow-5"
                    title="Notas de corte e indicadores"
                    description="PAS, evasão e dados públicos dos cursos."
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
            )
        },
        Ferramentas: Object.fromEntries(
            tools.map((key) => [
                key,
                <ToolCard
                    key={key}
                    tool={{
                        ...TOOLS[key],
                        href: config?.links[key] ?? null,
                        githubHref:
                            key === 'monitor' ? (config?.links.monitor_github ?? null) : undefined
                    }}
                    icon={
                        key === 'automatricula' ? (
                            <Bot className="size-5" aria-hidden="true" />
                        ) : (
                            <BellRing className="size-5" aria-hidden="true" />
                        )
                    }
                    tone={
                        key === 'automatricula'
                            ? 'bg-primary/10 text-primary'
                            : 'bg-info/10 text-info'
                    }
                    description={
                        key === 'automatricula'
                            ? 'Robô de matrícula extraordinária, no seu computador.'
                            : 'Receba avisos no Telegram quando abrir vaga nas turmas desejadas, sem login.'
                    }
                />
            ])
        ),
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
    if (visible.length === 0) return null;
    return (
        <section className="flex flex-col gap-2">
            <h2 className="px-1 text-sm font-semibold text-muted-foreground">{title}</h2>
            <nav aria-label={title} className="grid grid-cols-2 gap-3 desk:grid-cols-3">
                {visible.map((key) => (
                    <Fragment key={key}>{cards[key]}</Fragment>
                ))}
            </nav>
        </section>
    );
}

function MenuCard({
    link,
    icon,
    tone,
    title,
    description
}: {
    link: LinkProps;
    icon: React.ReactNode;
    tone: string;
    title: string;
    description: string;
}) {
    return (
        <Link {...link} className={CARD_CLASS}>
            <CardBody icon={icon} tone={tone} title={title} description={description} />
        </Link>
    );
}

const CARD_CLASS =
    'group flex flex-col gap-3 rounded-2xl bg-card p-4 text-left shadow-card ring-1 ring-foreground/8 transition-colors outline-none hover:ring-primary/40 focus-visible:ring-2 focus-visible:ring-ring';

function CardBody({
    icon,
    tone,
    title,
    description
}: {
    icon: React.ReactNode;
    tone: string;
    title: string;
    description: string;
}) {
    return (
        <>
            <span className="flex items-center justify-between">
                <span className={cn('flex size-10 items-center justify-center rounded-xl', tone)}>
                    {icon}
                </span>
                <ChevronRight
                    className="size-4 text-muted-foreground transition-transform group-hover:translate-x-0.5 group-hover:text-primary"
                    aria-hidden="true"
                />
            </span>
            <span className="flex flex-col gap-1">
                <span className="text-sm leading-tight font-semibold">{title}</span>
                <span className="text-xs text-muted-foreground">{description}</span>
            </span>
        </>
    );
}
