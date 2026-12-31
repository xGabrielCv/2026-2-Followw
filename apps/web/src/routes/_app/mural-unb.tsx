import { useQuery } from '@tanstack/react-query';
import { createFileRoute } from '@tanstack/react-router';
import { CheckCircle2, ExternalLink, Pin, PinOff, Search } from 'lucide-react';
import { useState } from 'react';

import { listSemesters } from '#/calendar';
import { ErrorCard } from '#/components/ErrorState';
import { BackHeader } from '#/components/HeaderBar';
import { LoadingText } from '#/components/LoadingText';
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
import { UnbContactsDirectory } from '#/components/UnbContactsDirectory';
import { STORAGE_KEYS, localStorageRepository } from '#/lib/local-storage';
import { MURAL_CARDS } from '#/lib/mural-unb';
import { currentSemesterPhase, prioritizeByPhase } from '#/lib/semester-phase';
import { cn } from '#/lib/shadcn';
import {
    type AppConfig,
    appConfigQueryOptions,
    menuVisible,
    useAppConfig
} from '#/queries/app-config';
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
const MAX_MURAL_FAVORITES = 4;

const DADOS_ABERTOS_KEYS = new Set<CardKey>([
    'unb_dados_abertos',
    'unb_repositorio_dpo',
    'unb_dpo',
    'unb_anuario',
    'unb_transparencia',
    'unb_em_numeros'
]);
const EXTENSAO_UNIDADES_KEYS = new Set<CardKey>([
    'unb_extensao',
    'unb_extensao_fazer',
    'unb_extensao_fcte',
    'unb_extensao_fce',
    'unb_complementares_fce',
    'unb_extensao_sigaa'
]);

const APOIO_ESTUDANTIL_KEYS = new Set<CardKey>([
    'unb_assistencia',
    'unb_moradia',
    'unb_auxilios',
    'unb_passe',
    'unb_transporte',
    'unb_circular',
    'unb_ru_unidades',
    'unb_acessibilidade',
    'unb_transporte_acessivel',
    'unb_saude',
    'unb_direitos',
    'unb_seguranca',
    'unb_perdidos_oficial',
    'unb_esporte',
    'unb_cultura'
]);
const VIDA_ACADEMICA_KEYS = new Set<CardKey>([
    'unb_matricula',
    'unb_trancamento',
    'unb_mudanca_curso',
    'unb_aproveitamento',
    'unb_aluno_especial',
    'unb_normas',
    'unb_formularios',
    'unb_documentos',
    'unb_conferir_documento',
    'unb_curriculos',
    'unb_calendario',
    'unb_estagio',
    'unb_estagio_documentos',
    'unb_tcc',
    'unb_enade',
    'unb_diplomas'
]);
const PESQUISA_BIBLIOTECA_KEYS = new Set<CardKey>([
    'unb_biblioteca',
    'unb_acervo',
    'unb_biblioteca_autosservico',
    'unb_revistas',
    'unb_pos_graduacao',
    'unb_repositorio',
    'unb_proic',
    'unb_pet',
    'unb_monitoria',
    'unb_inovacao',
    'unb_intercambio',
    'unb_mobilidade_nacional',
    'unb_idiomas'
]);

type SectionFilter = 'todos' | 'academico' | 'apoio' | 'pesquisa' | 'dados' | 'extensao';

const SECTION_SETS: Record<Exclude<SectionFilter, 'todos'>, Set<CardKey>> = {
    academico: VIDA_ACADEMICA_KEYS,
    apoio: APOIO_ESTUDANTIL_KEYS,
    pesquisa: PESQUISA_BIBLIOTECA_KEYS,
    dados: DADOS_ABERTOS_KEYS,
    extensao: EXTENSAO_UNIDADES_KEYS
};

function readFavorites(valid: CardKey[]): CardKey[] {
    const raw = localStorageRepository.get<string[]>(STORAGE_KEYS.MURAL_FAVORITES);
    if (!Array.isArray(raw)) return [];
    const allow = new Set<string>(valid);
    return raw
        .filter((item): item is CardKey => isCard(item) && allow.has(item))
        .slice(0, MAX_MURAL_FAVORITES);
}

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
    const { data: config, isPending, isLoadingError, refetch } = useQuery(appConfigQueryOptions);
    const { muralFavorites, semesterQuickActions, unbContacts } = useAppConfig();
    const [selected, setSelected] = useState<CardKey>();
    const [selectedDestinationUrl, setSelectedDestinationUrl] = useState<string | null>(null);
    const [search, setSearch] = useState('');
    const [sectionFilter, setSectionFilter] = useState<SectionFilter>('todos');
    const order = [...new Set([...(config?.menu_order?.['Mural UnB'] ?? []), ...defaultOrder])];
    const keys = order.filter(isCard).filter((key) => menuVisible(config, key));
    const [favorites, setFavorites] = useState<CardKey[]>(() => readFavorites(keys));
    const card = selected && keys.includes(selected) ? MURAL_CARDS[selected] : undefined;
    const terms = searchable(search).split(/\s+/).filter(Boolean);
    const filteredBySection = keys.filter((key) => {
        return sectionFilter === 'todos' || SECTION_SETS[sectionFilter].has(key);
    });
    const results = filteredBySection.filter((key) => {
        const { title, description, details } = MURAL_CARDS[key];
        const text = searchable(`${title} ${description} ${details}`);
        return terms.every((term) => text.includes(term));
    });
    const pinnedSet = new Set(muralFavorites ? favorites.filter((key) => keys.includes(key)) : []);
    const pinnedKeys = [...pinnedSet].filter((key) => results.includes(key));
    const [todayIso] = useState(() =>
        new Date().toLocaleDateString('en-CA', { timeZone: 'America/Sao_Paulo' })
    );
    const phase =
        semesterQuickActions && sectionFilter === 'todos' && terms.length === 0
            ? currentSemesterPhase(todayIso, listSemesters(config?.calendar))
            : undefined;
    const unpinned = results.filter((key) => !pinnedSet.has(key));
    const unpinnedKeys = phase ? prioritizeByPhase(unpinned, phase) : unpinned;

    function toggleFavorite(key: CardKey) {
        if (!muralFavorites) return;
        setFavorites((prev) => {
            const current = prev.filter((item) => keys.includes(item));
            const next = current.includes(key)
                ? current.filter((item) => item !== key)
                : [key, ...current].slice(0, MAX_MURAL_FAVORITES);
            localStorageRepository.set(STORAGE_KEYS.MURAL_FAVORITES, next);
            return next;
        });
    }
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
            {isPending && <LoadingText>Carregando o mural...</LoadingText>}
            {isLoadingError && (
                <ErrorCard
                    message="Não foi possível carregar o mural."
                    onRetry={() => void refetch()}
                />
            )}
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
                    <fieldset className="m-0 flex flex-wrap gap-1.5 border-0 p-0">
                        <legend className="sr-only">Seções do Mural UnB</legend>
                        {(
                            [
                                ['todos', 'Todos os serviços'],
                                ['academico', 'Vida acadêmica'],
                                ['apoio', 'Apoio e vida no campus'],
                                ['pesquisa', 'Pesquisa e bibliotecas'],
                                ['dados', 'Dados abertos e transparência'],
                                ['extensao', 'Extensão e complementares']
                            ] as const
                        ).map(([id, label]) => (
                            <Button
                                key={id}
                                type="button"
                                size="sm"
                                aria-pressed={sectionFilter === id}
                                variant={sectionFilter === id ? 'default' : 'outline'}
                                onClick={() => setSectionFilter(id)}
                            >
                                {label}
                            </Button>
                        ))}
                    </fieldset>
                    {results.length === 0 && (
                        <output className="text-sm text-muted-foreground">
                            Nenhum cartão corresponde à busca.
                        </output>
                    )}
                    {muralFavorites && pinnedKeys.length > 0 && (
                        <section aria-label="Favoritos fixados" className="flex flex-col gap-2">
                            <p className="px-1 text-xs font-semibold text-muted-foreground">
                                Fixados localmente ({pinnedKeys.length}/{MAX_MURAL_FAVORITES})
                            </p>
                            <div {...grid}>
                                {pinnedKeys.map((key) => {
                                    const {
                                        title,
                                        description,
                                        icon: CardIcon,
                                        tone
                                    } = MURAL_CARDS[key];
                                    return (
                                        <div key={`pin-${key}`} className="relative flex min-w-0">
                                            <button
                                                type="button"
                                                aria-label={title}
                                                aria-describedby={`mural-description-${key}`}
                                                className={cn(CARD_CLASS, 'w-full')}
                                                onClick={() => openCard(key)}
                                            >
                                                <CardBody
                                                    icon={
                                                        <CardIcon
                                                            className="size-5"
                                                            aria-hidden="true"
                                                        />
                                                    }
                                                    tone={tone}
                                                    title={title}
                                                    description={description}
                                                    showChevron={false}
                                                    descriptionId={`mural-description-${key}`}
                                                />
                                            </button>
                                            <button
                                                type="button"
                                                aria-pressed={favorites.includes(key)}
                                                aria-label={`Desafixar ${title}`}
                                                onClick={() => toggleFavorite(key)}
                                                className="absolute top-2 right-2 flex size-10 items-center justify-center rounded-lg text-primary hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring"
                                            >
                                                <PinOff className="size-3.5" aria-hidden="true" />
                                            </button>
                                        </div>
                                    );
                                })}
                            </div>
                        </section>
                    )}
                    {phase && (
                        <p className="px-1 text-xs text-muted-foreground">
                            Agora: <strong className="text-foreground">{phase.label}</strong>. Os
                            primeiros cartões são os que mais ajudam nesta fase do calendário.
                        </p>
                    )}
                    <div {...grid}>
                        {unpinnedKeys.map((key) => {
                            const { title, description, icon: CardIcon, tone } = MURAL_CARDS[key];
                            return (
                                <div key={key} className="relative flex min-w-0">
                                    <button
                                        type="button"
                                        aria-label={title}
                                        aria-describedby={`mural-description-${key}`}
                                        className={cn(CARD_CLASS, 'w-full')}
                                        onClick={() => openCard(key)}
                                    >
                                        <CardBody
                                            icon={
                                                <CardIcon className="size-5" aria-hidden="true" />
                                            }
                                            tone={tone}
                                            title={title}
                                            description={description}
                                            showChevron={false}
                                            descriptionId={`mural-description-${key}`}
                                        />
                                    </button>
                                    {muralFavorites && (
                                        <button
                                            type="button"
                                            aria-pressed={favorites.includes(key)}
                                            aria-label={`Fixar ${title}`}
                                            onClick={() => toggleFavorite(key)}
                                            className="absolute top-2 right-2 flex size-10 items-center justify-center rounded-lg text-muted-foreground hover:bg-muted hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
                                        >
                                            <Pin className="size-3.5" aria-hidden="true" />
                                        </button>
                                    )}
                                </div>
                            );
                        })}
                    </div>
                    {unbContacts && sectionFilter === 'todos' && terms.length === 0 && (
                        <UnbContactsDirectory />
                    )}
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
