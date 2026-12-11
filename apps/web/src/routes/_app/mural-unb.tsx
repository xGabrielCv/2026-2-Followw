import { useQuery } from '@tanstack/react-query';
import { createFileRoute } from '@tanstack/react-router';
import {
    Accessibility,
    BookOpen,
    Bus,
    ExternalLink,
    FileText,
    Globe,
    GraduationCap,
    HandHeart,
    Landmark,
    MapPin,
    Presentation,
    Tickets,
    University
} from 'lucide-react';
import { useState } from 'react';

import { BackHeader } from '#/components/HeaderBar';
import { CARD_CLASS, CardBody } from '#/components/MenuCard';
import { Button, buttonVariants } from '#/components/ui/button';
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

export const Route = createFileRoute('/_app/mural-unb')({
    head: () => ({ meta: [{ title: 'Mural UnB | Followw' }] }),
    staticData: { header: () => <BackHeader to="/mais" title="Mural UnB" /> },
    loader: ({ context }) =>
        loadQuery(context.queryClient, appConfigQueryOptions).catch(() => undefined),
    component: MuralPage
});

const CARDS = {
    unb_transporte: [
        'Transporte intercampi',
        'Orientações e canais oficiais para se deslocar entre campi.',
        Bus
    ],
    unb_circular: [
        'Circular Darcy Ribeiro',
        'Confira os horários publicados pela Prefeitura da UnB.',
        Bus
    ],
    unb_mapas: [
        'Mapas dos campi',
        'Endereços e mapas de Darcy Ribeiro, Gama, Ceilândia e Planaltina.',
        MapPin
    ],
    unb_extensao: [
        'Extensão e bolsas',
        'Editais, atividades e oportunidades no Decanato de Extensão.',
        University
    ],
    unb_monitoria: [
        'Monitoria',
        'Regras e orientações sobre seleções no portal permanente do DEG.',
        Presentation
    ],
    unb_biblioteca: [
        'Biblioteca e espaços de estudo',
        'Salões e espaços da Biblioteca Central.',
        BookOpen
    ],
    unb_assistencia: [
        'Assistência estudantil',
        'Programas, orientações e canais de atendimento.',
        HandHeart
    ],
    unb_eventos: [
        'Apoio para eventos',
        'Informações do DEG sobre auxílio para participação em eventos.',
        Tickets
    ],
    unb_regras: [
        'Manual e serviços da UnB',
        'Orientações para estudantes e serviços dos campi.',
        FileText
    ],
    unb_intercambio: [
        'Intercâmbio',
        'Editais e orientações de mobilidade acadêmica da INT.',
        Globe
    ],
    unb_acessibilidade: [
        'Acessibilidade',
        'Serviços e recursos oferecidos pela DACES.',
        Accessibility
    ],
    unb_vestibular: [
        'Vestibular UnB',
        'Publicações oficiais e boletins por edição no Cebraspe.',
        GraduationCap
    ],
    unb_transparencia: [
        'Portal da Transparência',
        'Acesso à página oficial da Fundação Universidade de Brasília.',
        Landmark
    ]
} as const;

type CardKey = keyof typeof CARDS;
const defaultOrder = Object.keys(CARDS).filter(isCard);

function isCard(key: string): key is CardKey {
    return Object.hasOwn(CARDS, key);
}

function externalUrl(value: string | undefined) {
    try {
        const url = new URL(value ?? '');
        return url.protocol === 'https:' && !url.username && !url.password ? url : null;
    } catch {
        return null;
    }
}

function MuralPage() {
    const { data: config, isPending, isLoadingError } = useQuery(appConfigQueryOptions);
    const [selected, setSelected] = useState<CardKey>();
    const order = [...new Set([...(config?.menu_order?.['Mural UnB'] ?? []), ...defaultOrder])];
    const keys = order.filter(isCard).filter((key) => menuVisible(config, key));
    const card = selected && keys.includes(selected) ? CARDS[selected] : undefined;
    const link = selected ? externalUrl(config?.unb_links?.[selected]) : null;
    const transport = config?.campus_transport;

    if (!menuVisible(config, 'mural_unb')) {
        return (
            <p className="text-sm text-muted-foreground">
                O Mural UnB está indisponível no momento.
            </p>
        );
    }

    return (
        <div className="flex flex-col gap-4 pb-8">
            <p className="text-sm text-muted-foreground">
                Encontre serviços, orientações e oportunidades da Universidade de Brasília.
            </p>
            {isPending && <output>Carregando o mural…</output>}
            {isLoadingError && <output>Não foi possível carregar o mural agora.</output>}
            {config && keys.length === 0 && <p>Nenhum cartão disponível no momento.</p>}
            {config && (
                <div className="grid grid-cols-2 gap-3 desk:grid-cols-3">
                    {keys.map((key) => {
                        const [title, description, Icon] = CARDS[key];
                        return (
                            <button
                                key={key}
                                type="button"
                                className={CARD_CLASS}
                                onClick={() => setSelected(key)}
                            >
                                <CardBody
                                    icon={<Icon className="size-5" aria-hidden="true" />}
                                    tone="bg-primary/10 text-primary"
                                    title={title}
                                    description={description}
                                />
                            </button>
                        );
                    })}
                </div>
            )}
            <Dialog
                open={Boolean(card)}
                onOpenChange={(open) => {
                    if (!open) setSelected(undefined);
                }}
            >
                {card && (
                    <DialogContent>
                        <DialogHeader>
                            <DialogTitle>{card[0]}</DialogTitle>
                            <DialogDescription>{card[1]}</DialogDescription>
                        </DialogHeader>
                        <div className="flex flex-col gap-3 text-sm text-muted-foreground">
                            {selected === 'unb_circular' &&
                                (transport ? (
                                    <div className="flex flex-col gap-1 rounded-xl bg-primary/5 p-3">
                                        <p>
                                            Diurno <strong>{transport.daytime}</strong> · a cada
                                            hora
                                        </p>
                                        <p>
                                            Noturno <strong>{transport.evening}</strong> · a cada
                                            hora
                                        </p>
                                        <p>
                                            Última consulta bem-sucedida:{' '}
                                            <time dateTime={transport.checked_at}>
                                                {new Intl.DateTimeFormat('pt-BR', {
                                                    timeZone: 'America/Sao_Paulo'
                                                }).format(new Date(transport.checked_at))}
                                            </time>
                                            . Confira mudanças no site oficial antes de sair.
                                        </p>
                                    </div>
                                ) : (
                                    <p>O Followw ainda não tem uma cópia dos horários.</p>
                                ))}
                            {selected === 'unb_transporte' && (
                                <p>
                                    Não foi possível confirmar os horários vigentes do intercampi.
                                    Consulte o canal oficial antes de planejar a viagem.
                                </p>
                            )}
                            {selected === 'unb_transparencia' && (
                                <p>
                                    O portal da Controladoria-Geral da União oferece consultas
                                    públicas sobre gastos, orçamento e remuneração de docentes da
                                    UnB. O Followw funciona como um atalho, como um resultado de
                                    busca, e não coleta, importa ou exibe esses dados. O acesso, a
                                    consulta e o uso dos dados são de sua responsabilidade, conforme
                                    as regras do portal.
                                </p>
                            )}
                            {link ? (
                                <p>
                                    Você vai sair do Followw e abrir{' '}
                                    <strong className="wrap-anywhere">{link.hostname}</strong> em
                                    uma nova aba.
                                </p>
                            ) : (
                                <p>Este cartão está sem endereço configurado.</p>
                            )}
                        </div>
                        <DialogFooter>
                            <Button variant="outline" onClick={() => setSelected(undefined)}>
                                Voltar
                            </Button>
                            {link && (
                                <a
                                    href={link.href}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className={buttonVariants()}
                                    onClick={() => setSelected(undefined)}
                                >
                                    Abrir página externa <ExternalLink aria-hidden="true" />
                                </a>
                            )}
                        </DialogFooter>
                    </DialogContent>
                )}
            </Dialog>
        </div>
    );
}
