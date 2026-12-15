import { useQuery } from '@tanstack/react-query';
import { createFileRoute } from '@tanstack/react-router';
import { CheckCircle2, ExternalLink, Search } from 'lucide-react';
import { useState } from 'react';

import { BackHeader } from '#/components/HeaderBar';
import { CARD_CLASS, CardBody, useCardGrid } from '#/components/MenuCard';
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
import { type AppConfig, appConfigQueryOptions, menuVisible } from '#/queries/app-config';
import { loadQuery } from '#/queries/load';

export const Route = createFileRoute('/_app/mural-unb')({
    head: () => ({ meta: [{ title: 'Mural UnB | Followw' }] }),
    staticData: { header: () => <BackHeader to="/mais" title="Mural UnB" /> },
    loader: ({ context }) =>
        loadQuery(context.queryClient, appConfigQueryOptions).catch(() => undefined),
    component: MuralPage
});

type CardKey = keyof typeof MURAL_CARDS;
export type { CardKey as MuralCardKey };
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

export type ResolvedDestination = { label: string; url: URL };

export function resolveDestinations(
    config: AppConfig | undefined,
    selected: CardKey | undefined
): ResolvedDestination[] {
    if (!selected || selected === 'unb_canais') return [];
    const options = config?.unb_link_options?.[selected];
    if (options && options.length > 0) {
        const resolved = options
            .map((item) => {
                const url = externalUrl(item.url);
                return url ? { label: item.label, url } : null;
            })
            .filter((item): item is ResolvedDestination => item !== null)
            .filter(
                (item, index, list) =>
                    list.findIndex((other) => other.url.href === item.url.href) === index
            );
        if (resolved.length > 0) return resolved;
    }
    const single = externalUrl(config?.unb_links?.[selected]);
    return single ? [{ label: MURAL_CARDS[selected].title, url: single }] : [];
}

function MuralPage() {
    const grid = useCardGrid();
    const { data: config, isPending, isLoadingError } = useQuery(appConfigQueryOptions);
    const [selected, setSelected] = useState<CardKey>();
    const [selectedDestinationUrl, setSelectedDestinationUrl] = useState<string | null>(null);
    const [search, setSearch] = useState('');
    const order = [...new Set([...(config?.menu_order?.['Mural UnB'] ?? []), ...defaultOrder])];
    const keys = order.filter(isCard).filter((key) => menuVisible(config, key));
    const card = selected && keys.includes(selected) ? MURAL_CARDS[selected] : undefined;
    const terms = searchable(search).split(/\s+/).filter(Boolean);
    const results = keys.filter((key) => {
        const { title, description, details } = MURAL_CARDS[key];
        const text = searchable(`${title} ${description} ${details}`);
        return terms.every((term) => text.includes(term));
    });
    const destinations = resolveDestinations(config, selected);
    const chosenDestination =
        destinations.length === 1
            ? destinations[0]
            : (destinations.find((item) => item.url.href === selectedDestinationUrl) ?? null);

    function openCard(key: CardKey) {
        setSelected(key);
        setSelectedDestinationUrl(null);
    }

    function closeDialog() {
        setSelected(undefined);
        setSelectedDestinationUrl(null);
    }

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
                    <div {...grid}>
                        {results.map((key) => {
                            const { title, description, icon: CardIcon, tone } = MURAL_CARDS[key];
                            return (
                                <button
                                    key={key}
                                    type="button"
                                    className={CARD_CLASS}
                                    onClick={() => openCard(key)}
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
                    if (!open) closeDialog();
                }}
            >
                {selected && card && (
                    <DialogContent
                        className={selected === 'unb_canais' ? 'sm:max-w-lg' : undefined}
                    >
                        <MuralCardDialogBody
                            selected={selected}
                            config={config}
                            destinations={destinations}
                            chosenDestination={chosenDestination}
                            onSelectDestination={setSelectedDestinationUrl}
                            onClose={closeDialog}
                        />
                    </DialogContent>
                )}
            </Dialog>
        </div>
    );
}

export function MuralCardDialogBody({
    selected,
    config,
    destinations,
    chosenDestination,
    onSelectDestination,
    onClose
}: {
    selected: CardKey;
    config: AppConfig | undefined;
    destinations: ResolvedDestination[];
    chosenDestination: ResolvedDestination | null;
    onSelectDestination: (url: string) => void;
    onClose: () => void;
}) {
    const card = MURAL_CARDS[selected];
    const Icon = card.icon;
    const transport = config?.campus_transport;

    return (
        <>
            <DialogHeader className="pr-8">
                <span
                    className={cn('flex size-11 items-center justify-center rounded-xl', card.tone)}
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
                                Diurno <strong>{transport.daytime}</strong> · a cada hora
                            </p>
                            <p>
                                Noturno <strong>{transport.evening}</strong> · a cada hora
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
                                        <p className="wrap-anywhere">{channel.description}</p>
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
                                                Abrir canal <ExternalLink aria-hidden="true" />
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
                ) : destinations.length > 1 ? (
                    <fieldset
                        className="flex flex-col gap-2"
                        aria-label="Escolha qual site externo abrir"
                    >
                        <legend className="mb-1 text-xs font-medium text-foreground">
                            Escolha qual site externo abrir
                        </legend>
                        <div className="flex flex-col gap-2">
                            {destinations.map((option) => {
                                const active = chosenDestination?.url.href === option.url.href;
                                return (
                                    <label
                                        key={option.url.href}
                                        className={cn(
                                            'flex w-full min-w-0 cursor-pointer items-start gap-3 rounded-xl border p-3 text-left transition-colors focus-within:ring-2 focus-within:ring-ring',
                                            active
                                                ? 'border-primary bg-primary/8 ring-2 ring-primary/20'
                                                : 'border-border bg-muted/50 hover:bg-muted'
                                        )}
                                    >
                                        <input
                                            type="radio"
                                            name="mural-destination"
                                            value={option.url.href}
                                            checked={active}
                                            onChange={() => onSelectDestination(option.url.href)}
                                            className="sr-only"
                                        />
                                        <span
                                            className={cn(
                                                'mt-0.5 flex size-4 shrink-0 items-center justify-center rounded-full border',
                                                active
                                                    ? 'border-primary bg-primary text-primary-foreground'
                                                    : 'border-muted-foreground/50'
                                            )}
                                            aria-hidden="true"
                                        >
                                            {active && <CheckCircle2 className="size-3.5" />}
                                        </span>
                                        <div className="min-w-0 flex-1">
                                            <p className="font-semibold wrap-anywhere text-foreground">
                                                {option.label}
                                            </p>
                                            <p className="text-xs text-muted-foreground">
                                                Site externo · Abre em nova aba
                                            </p>
                                            <p className="font-medium wrap-anywhere text-foreground">
                                                {option.url.hostname}
                                            </p>
                                        </div>
                                    </label>
                                );
                            })}
                        </div>
                    </fieldset>
                ) : destinations.length === 1 ? (
                    <div className="flex min-w-0 items-start gap-2 rounded-xl bg-muted/60 p-3">
                        <ExternalLink className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
                        <div className="min-w-0">
                            <p className="text-xs">Site externo · Abre em nova aba</p>
                            <p className="font-medium wrap-anywhere text-foreground">
                                {destinations[0].url.hostname}
                            </p>
                        </div>
                    </div>
                ) : (
                    <p>Este cartão está sem endereço configurado.</p>
                )}
            </div>
            <DialogFooter>
                <Button variant="outline" onClick={onClose}>
                    Voltar
                </Button>
                {destinations.length > 0 &&
                    (chosenDestination ? (
                        <a
                            href={chosenDestination.url.href}
                            target="_blank"
                            rel="noopener noreferrer"
                            className={buttonVariants()}
                            onClick={onClose}
                        >
                            Abrir página externa <ExternalLink aria-hidden="true" />
                        </a>
                    ) : (
                        <Button disabled>
                            Abrir página externa <ExternalLink aria-hidden="true" />
                        </Button>
                    ))}
            </DialogFooter>
        </>
    );
}
