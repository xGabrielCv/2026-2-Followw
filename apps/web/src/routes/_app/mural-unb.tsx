import { useQuery } from '@tanstack/react-query';
import { createFileRoute } from '@tanstack/react-router';
import { ExternalLink, Search } from 'lucide-react';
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
import { Input } from '#/components/ui/input';
import { MURAL_CARDS } from '#/lib/mural-unb';
import { cn } from '#/lib/shadcn';
import { appConfigQueryOptions, menuVisible } from '#/queries/app-config';
import { loadQuery } from '#/queries/load';

export const Route = createFileRoute('/_app/mural-unb')({
    head: () => ({ meta: [{ title: 'Mural UnB | Followw' }] }),
    staticData: { header: () => <BackHeader to="/mais" title="Mural UnB" /> },
    loader: ({ context }) =>
        loadQuery(context.queryClient, appConfigQueryOptions).catch(() => undefined),
    component: MuralPage
});

type CardKey = keyof typeof MURAL_CARDS;
const defaultOrder = Object.keys(MURAL_CARDS).filter(isCard);

function isCard(key: string): key is CardKey {
    return Object.hasOwn(MURAL_CARDS, key);
}

function searchable(text: string) {
    return text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().trim();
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
    const [search, setSearch] = useState('');
    const order = [...new Set([...(config?.menu_order?.['Mural UnB'] ?? []), ...defaultOrder])];
    const keys = order.filter(isCard).filter((key) => menuVisible(config, key));
    const card = selected && keys.includes(selected) ? MURAL_CARDS[selected] : undefined;
    const Icon = card?.icon;
    const terms = searchable(search).split(/\s+/).filter(Boolean);
    const results = keys.filter((key) => {
        const { title, description, details } = MURAL_CARDS[key];
        const text = searchable(`${title} ${description} ${details}`);
        return terms.every((term) => text.includes(term));
    });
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
            {config && keys.length > 0 && (
                <>
                    <div className="flex min-w-0 items-center gap-2 rounded-lg border border-input bg-card px-3 focus-within:border-ring focus-within:ring-3 focus-within:ring-ring/50">
                        <label className="sr-only" htmlFor="mural-search">
                            Buscar no Mural UnB
                        </label>
                        <Search
                            className="size-4 shrink-0 text-muted-foreground"
                            aria-hidden="true"
                        />
                        <Input
                            id="mural-search"
                            type="search"
                            className="h-10 border-0 bg-transparent px-0 focus-visible:ring-0 dark:bg-transparent"
                            placeholder="Buscar serviços e orientações"
                            value={search}
                            onChange={(event) => setSearch(event.target.value)}
                        />
                    </div>
                    {results.length === 0 && (
                        <output className="text-sm text-muted-foreground">
                            Nenhum cartão corresponde à busca.
                        </output>
                    )}
                    <div className="grid grid-cols-2 gap-3 desk:grid-cols-3">
                        {results.map((key) => {
                            const { title, description, icon: CardIcon, tone } = MURAL_CARDS[key];
                            return (
                                <button
                                    key={key}
                                    type="button"
                                    className={CARD_CLASS}
                                    onClick={() => setSelected(key)}
                                >
                                    <CardBody
                                        icon={<CardIcon className="size-5" aria-hidden="true" />}
                                        tone={tone}
                                        title={title}
                                        description={description}
                                    />
                                </button>
                            );
                        })}
                    </div>
                </>
            )}
            <Dialog
                open={Boolean(card)}
                onOpenChange={(open) => {
                    if (!open) setSelected(undefined);
                }}
            >
                {card && Icon && (
                    <DialogContent
                        className={selected === 'unb_canais' ? 'sm:max-w-lg' : undefined}
                    >
                        <DialogHeader className="pr-8">
                            <span
                                className={cn(
                                    'flex size-11 items-center justify-center rounded-xl',
                                    card.tone
                                )}
                            >
                                <Icon className="size-5" aria-hidden="true" />
                            </span>
                            <DialogTitle>{card.title}</DialogTitle>
                            <DialogDescription>{card.description}</DialogDescription>
                        </DialogHeader>
                        <div className="flex flex-col gap-3 text-sm text-muted-foreground">
                            <p>{card.details}</p>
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
                            {selected === 'unb_canais' ? (
                                <ul className="flex flex-col gap-2">
                                    {(config?.unb_channels ?? []).map((channel) => {
                                        const destination = externalUrl(channel.url);
                                        const source = externalUrl(channel.source);
                                        return (
                                            <li
                                                key={channel.url}
                                                className="flex min-w-0 flex-col gap-2 rounded-xl border p-3"
                                            >
                                                <strong className="wrap-anywhere text-foreground">
                                                    {channel.name}
                                                </strong>
                                                {channel.description && (
                                                    <p className="wrap-anywhere">
                                                        {channel.description}
                                                    </p>
                                                )}
                                                <div className="flex flex-wrap items-center gap-2">
                                                    {destination && (
                                                        <a
                                                            href={destination.href}
                                                            target="_blank"
                                                            rel="noopener noreferrer"
                                                            className={buttonVariants({
                                                                size: 'sm'
                                                            })}
                                                        >
                                                            Abrir canal{' '}
                                                            <ExternalLink aria-hidden="true" />
                                                        </a>
                                                    )}
                                                    {source && (
                                                        <a
                                                            href={source.href}
                                                            target="_blank"
                                                            rel="noopener noreferrer"
                                                            className={buttonVariants({
                                                                variant: 'outline',
                                                                size: 'sm'
                                                            })}
                                                        >
                                                            Fonte oficial
                                                        </a>
                                                    )}
                                                </div>
                                            </li>
                                        );
                                    })}
                                    {!config?.unb_channels?.length && (
                                        <li>Nenhum canal oficial está cadastrado.</li>
                                    )}
                                </ul>
                            ) : link ? (
                                <div className="flex min-w-0 items-start gap-2 rounded-xl bg-muted/60 p-3">
                                    <ExternalLink
                                        className="mt-0.5 size-4 shrink-0"
                                        aria-hidden="true"
                                    />
                                    <div className="min-w-0">
                                        <p className="text-xs">Site externo · Abre em nova aba</p>
                                        <p className="font-medium wrap-anywhere text-foreground">
                                            {link.hostname}
                                        </p>
                                    </div>
                                </div>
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
