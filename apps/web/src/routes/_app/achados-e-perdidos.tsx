import { useQuery } from '@tanstack/react-query';
import { createFileRoute, Link, useHydrated } from '@tanstack/react-router';
import {
    CheckCircle2,
    MapPin,
    PackageCheck,
    Search,
    ChevronRight,
    Archive,
    RotateCcw,
    Trash2,
    Clock3
} from 'lucide-react';
import { useQueryStates } from 'nuqs';
import { createStandardSchemaV1, parseAsStringLiteral, parseAsInteger } from 'nuqs/server';
import { useState } from 'react';

import {
    CustomField,
    LostItemDialog,
    Options,
    Guidance,
    handoffs
} from '#/components/community/LostItemDialog';
import { LostItemPhotos } from '#/components/community/LostItemPhotos';
import { PausedNotice } from '#/components/community/PausedNotice';
import { ReportButton, CommunitySupport } from '#/components/community/ReportButton';
import { Disclosure } from '#/components/Disclosure';
import { BackHeader } from '#/components/HeaderBar';
import { QueryState } from '#/components/QueryState';
import { TabFilter } from '#/components/TabFilter';
import { Button } from '#/components/ui/button';
import {
    Dialog,
    DialogContent,
    DialogDescription,
    DialogHeader,
    DialogTitle
} from '#/components/ui/dialog';
import { useIsOwn } from '#/lib/author';
import { siteLabels, sites } from '#/lib/lost-item-sites';
import { menuVisible, appConfigQueryOptions, useFeaturePaused } from '#/queries/app-config';
import { stillComing } from '#/queries/load';
import {
    type Notice,
    type Submission,
    lostItemsOptions,
    useNoticeActions
} from '#/queries/lost-items';
import { meQueryOptions } from '#/queries/me';

const kinds = ['all', 'lost', 'found', 'archived'] as const;
const filters = {
    kind: parseAsStringLiteral(kinds).withDefault('all'),
    site: parseAsStringLiteral(sites),
    page: parseAsInteger.withDefault(1)
};
const campusOptions = ['all', ...sites] as const;
type Kind = Submission['kind'];

export const Route = createFileRoute('/_app/achados-e-perdidos')({
    validateSearch: createStandardSchemaV1(filters, { partialOutput: true }),
    head: () => ({ meta: [{ title: 'Achados e perdidos | Followw' }] }),
    staticData: { header: () => <BackHeader to="/mais" title="Achados e perdidos" /> },
    component: Board
});

function dateLabel(day: string) {
    return day.split('-').toReversed().join('/');
}
function stateLabel(row: Notice) {
    if (row.status === 'resolved') return row.kind === 'lost' ? 'Recuperado' : 'Devolvido';
    if (row.status === 'closed') return 'Encerrado';
    if (row.archived) return 'Arquivado por inatividade';
    return row.kind === 'lost' ? 'Perdido' : 'Encontrado';
}
function PhotoWarning() {
    return (
        <p className="rounded-lg bg-muted p-2 text-xs text-muted-foreground">
            O espaço reservado às fotos atingiu o limite ou passou por limpeza. Uma ou mais fotos
            antigas foram removidas. O aviso continua disponível.
        </p>
    );
}
function Details({ row, close, manage }: { row: Notice; close: () => void; manage?: () => void }) {
    const name = row.other_item ?? row.item;
    const fields = [
        ['Cor predominante', row.other_color ?? row.color],
        ['Campus', row.other_campus ?? siteLabels[row.campus]],
        [row.kind === 'lost' ? 'Onde perdeu' : 'Onde encontrou', row.other_place ?? row.place],
        ['Data do ocorrido', dateLabel(row.day)],
        ['Entrega informada', row.handoff ? (row.other_handoff ?? handoffs[row.handoff]) : null],
        ['Publicado em', dateLabel(row.published_on)],
        ['Última atualização', dateLabel(row.updated_on)],
        [
            row.archived ? 'Arquivado em' : 'Arquivamento previsto',
            !row.archived && row.archive_on >= row.expires_on ? null : dateLabel(row.archive_on)
        ],
        ['Exclusão automática', dateLabel(row.expires_on)]
    ] as const;
    return (
        <Dialog
            open
            onOpenChange={(open) => {
                if (!open) close();
            }}
        >
            <DialogContent className="overflow-y-auto">
                <DialogHeader>
                    <DialogTitle className="wrap-anywhere">{name}</DialogTitle>
                    <DialogDescription>
                        {row.kind === 'lost' ? 'Perda informada' : 'Objeto encontrado'} ·{' '}
                        {stateLabel(row)}
                    </DialogDescription>
                </DialogHeader>
                {row.photo_count > 0 && (
                    <LostItemPhotos
                        key={row.photo_count}
                        name={name}
                        id={row.id}
                        count={row.photo_count}
                    />
                )}
                {row.photos_removed && <PhotoWarning />}
                {row.description && <p className="text-sm wrap-anywhere">{row.description}</p>}
                <dl className="grid grid-cols-2 gap-3 rounded-xl bg-muted/50 p-3">
                    {fields.map(
                        ([label, value]) =>
                            value && (
                                <div className="min-w-0" key={label}>
                                    <dt className="text-xs text-muted-foreground">{label}</dt>
                                    <dd className="text-sm font-medium wrap-anywhere">{value}</dd>
                                </div>
                            )
                    )}
                </dl>
                {row.status === 'open' && (
                    <p className="text-sm">
                        Procure a segurança do campus. Não marque encontros nem divulgue detalhes
                        que comprovem a posse.
                    </p>
                )}
                {manage ? (
                    <Button onClick={manage}>Gerenciar aviso</Button>
                ) : (
                    <div className="flex flex-col gap-1 rounded-xl border p-3 text-sm">
                        <strong>Publicou este aviso e perdeu o acesso?</strong>
                        <p className="text-muted-foreground">
                            A chave de autoria fica no navegador de origem. Sem ela, você pode pedir
                            à equipe que analise uma correção ou remoção. Não envie documentos ou
                            dados pessoais.
                        </p>
                        <CommunitySupport target="notice" id={row.id} />
                    </div>
                )}
                <ReportButton target="notice" id={row.id} what="este aviso" />
            </DialogContent>
        </Dialog>
    );
}
function duration(days: number, months: number) {
    return days ? days + (days === 1 ? ' dia' : ' dias') : months + ' meses';
}
function Board() {
    const { data: user } = useQuery(meQueryOptions);
    const { data: config } = useQuery(appConfigQueryOptions);
    const visible = menuVisible(config, 'achados');
    const [search, setSearch] = useQueryStates(filters, { history: 'replace', scroll: false });
    const page = Math.min(10000, Math.max(1, search.page));
    const hydrated = useHydrated();
    const query = useQuery({
        ...lostItemsOptions({
            kind: search.kind === 'lost' || search.kind === 'found' ? search.kind : undefined,
            archived: search.kind === 'archived',
            campus: search.site ?? undefined,
            page
        }),
        enabled: visible
    });
    const [creating, setCreating] = useState<Kind | null>(null);
    const paused = useFeaturePaused('lost_items');
    const [selected, setSelected] = useState<string | null>(null);
    const detail = query.data?.items.find((item) => item.id === selected);
    const [managing, setClosing] = useState<string | null>(null);
    const closing = query.data?.items.find((item) => item.id === managing);
    const archiveDays = query.data?.archive_days ?? 0;
    const expiryDays = query.data?.expiry_days ?? 0;
    const archive = duration(archiveDays, 3);
    const expiry = duration(expiryDays, 6);
    const [status, setStatus] = useState('');
    const own = useIsOwn();
    const { remove, change } = useNoticeActions();
    const [deleting, setDeleting] = useState(false);
    const [handoff, setHandoff] = useState<NonNullable<Notice['handoff']>>('portaria');
    const [destination, setDestination] = useState('');
    const [confirmed, setConfirmed] = useState(false);
    const pending = remove.isPending || change.isPending;
    function manage(row: Notice) {
        if (!user || !own('notice', row.id)) return;
        setSelected(null);
        remove.reset();
        change.reset();
        setDeleting(false);
        setClosing(row.id);
        setHandoff(row.handoff ?? 'portaria');
        setDestination(row.other_handoff ?? '');
        setConfirmed(false);
    }
    function update(action: 'close' | 'resolve' | 'renew', correct = false) {
        if (!closing || !user || !own('notice', closing.id)) return;
        change.mutate(
            {
                params: { path: { item_id: closing.id } },
                body: {
                    action,
                    ...(correct
                        ? {
                              handoff,
                              other_handoff: handoff === 'other' ? destination.trim() : null,
                              privacy_confirmed: confirmed
                          }
                        : { privacy_confirmed: false })
                }
            },
            {
                onSuccess: () => {
                    setClosing(null);
                    setStatus(
                        action === 'renew'
                            ? 'Aviso ativo novamente.'
                            : action === 'resolve'
                              ? 'Aviso resolvido e arquivado.'
                              : 'Aviso encerrado e arquivado.'
                    );
                    void setSearch({ page: null, kind: action === 'renew' ? null : 'archived' });
                }
            }
        );
    }
    if (!visible) return <p>Este mural está indisponível.</p>;
    return (
        <div className="flex flex-col gap-4 pb-6">
            <div className="flex flex-col gap-3 rounded-2xl border bg-card p-4">
                <h2 className="font-semibold">Mural da comunidade</h2>
                <p className="text-sm text-muted-foreground">
                    {(query.data || stillComing(query)) && (
                        // os prazos vêm com a lista; até lá o texto só guarda o lugar
                        <span className={hydrated && query.data ? undefined : 'invisible'}>
                            O aviso passa para Arquivados após {archive} sem atualização e continua
                            público até a exclusão. O aviso e as fotos são excluídos {expiry} após a
                            publicação, mesmo que você renove. Se esse prazo vencer primeiro, a
                            exclusão é direta.{' '}
                        </span>
                    )}{' '}
                    Não divulgue nomes, documentos, matrículas, contatos ou detalhes que comprovem a
                    posse.
                </p>
                {user && paused ? (
                    <PausedNotice feature="lost_items" />
                ) : user ? (
                    <div className="grid grid-cols-2 gap-2">
                        <Button
                            className="min-h-11"
                            variant="outline"
                            onClick={() => setCreating('lost')}
                        >
                            <Search />
                            Perdi um objeto
                        </Button>
                        <Button className="min-h-11" onClick={() => setCreating('found')}>
                            <PackageCheck />
                            Encontrei um objeto
                        </Button>
                    </div>
                ) : (
                    <Link to="/login" className="text-sm font-semibold text-primary">
                        Entre com o SIGAA para publicar um aviso
                    </Link>
                )}
            </div>
            <Guidance />
            <div className="flex flex-col gap-2 desk:flex-row desk:items-end desk:justify-between">
                <TabFilter
                    label="Tipo de aviso"
                    options={kinds}
                    value={search.kind}
                    labels={{
                        all: 'Todos',
                        lost: 'Perdidos',
                        found: 'Encontrados',
                        archived: 'Arquivados'
                    }}
                    onChange={(kind) => {
                        setStatus('');
                        void setSearch({ kind, page: null });
                    }}
                    className="grid grid-cols-2 sm:flex sm:flex-wrap"
                />
                <Options
                    label="Campus"
                    values={campusOptions}
                    labels={{ all: 'Todos os campi', ...siteLabels }}
                    value={search.site ?? 'all'}
                    onChange={(campus) =>
                        void setSearch({ site: campus === 'all' ? null : campus, page: null })
                    }
                />
            </div>
            {status && <output className="text-sm text-primary">{status}</output>}
            <QueryState
                query={query}
                loading="Buscando avisos..."
                error="Não foi possível carregar os avisos."
                stale="Os avisos podem estar desatualizados."
            >
                {(data) => (
                    <>
                        {data.items.length === 0 && (
                            <div className="flex flex-col items-center gap-2 rounded-2xl border border-dashed p-6 text-center">
                                <Search className="size-6 text-muted-foreground" />
                                <h2 className="font-semibold">Nenhum aviso por aqui</h2>
                                <p className="text-sm text-muted-foreground">
                                    Consulte também a portaria. O mural é colaborativo e não
                                    substitui o serviço da UnB.
                                </p>
                            </div>
                        )}
                        <div className="grid gap-3 desk:grid-cols-2">
                            {data.items.map((row) => (
                                <article
                                    key={row.id}
                                    className="relative flex min-w-0 flex-col gap-2 rounded-2xl border bg-card p-4 transition-colors focus-within:border-primary hover:border-primary/60"
                                >
                                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                                        <span
                                            className={
                                                row.kind === 'found'
                                                    ? 'rounded-full bg-primary/10 px-2 py-1 font-semibold text-primary'
                                                    : 'rounded-full bg-secondary px-2 py-1 font-semibold'
                                            }
                                        >
                                            {row.kind === 'found' ? 'Encontrado' : 'Perdido'}
                                        </span>
                                        {row.archived && (
                                            <span className="rounded-full bg-muted px-2 py-1 font-medium">
                                                {stateLabel(row)}
                                            </span>
                                        )}
                                        <time dateTime={row.day}>
                                            {row.day.split('-').toReversed().join('/')}
                                        </time>
                                    </div>
                                    <h2 className="font-semibold">
                                        {row.other_item ?? row.item}
                                        {row.color !== 'Não informada' &&
                                            ' · ' + (row.other_color ?? row.color)}
                                    </h2>
                                    <p className="text-sm text-muted-foreground">
                                        <MapPin className="mr-1 inline size-4" />
                                        {row.other_campus ?? siteLabels[row.campus]} ·{' '}
                                        {row.other_place ?? row.place}
                                    </p>
                                    {row.photos_removed && <PhotoWarning />}
                                    {row.photo_count > 0 && (
                                        <LostItemPhotos
                                            preview
                                            id={row.id}
                                            count={row.photo_count}
                                            name={row.other_item ?? row.item}
                                        />
                                    )}
                                    {row.handoff && (
                                        <p className="text-sm">
                                            <CheckCircle2 className="mr-1 inline size-4 text-primary" />
                                            Entrega informada ·{' '}
                                            {row.other_handoff ?? handoffs[row.handoff]}
                                        </p>
                                    )}
                                    <button
                                        type="button"
                                        onClick={() => setSelected(row.id)}
                                        aria-label={
                                            'Ver detalhes de ' + (row.other_item ?? row.item)
                                        }
                                        className="mt-auto flex items-center gap-1 self-start py-1 text-sm font-medium text-primary after:absolute after:inset-0 after:rounded-2xl"
                                    >
                                        Ver detalhes <ChevronRight className="size-4" />
                                    </button>
                                    <div className="relative flex flex-wrap items-center justify-between gap-2 border-t pt-2">
                                        <ReportButton
                                            target="notice"
                                            id={row.id}
                                            what="este aviso"
                                        />
                                        {user && own('notice', row.id) && (
                                            <Button variant="outline" onClick={() => manage(row)}>
                                                Gerenciar aviso
                                            </Button>
                                        )}
                                    </div>
                                </article>
                            ))}
                        </div>
                        {(page > 1 || data.has_more) && (
                            <nav className="flex flex-wrap items-center justify-between gap-2 text-sm">
                                <Button
                                    variant="outline"
                                    disabled={page === 1}
                                    onClick={() =>
                                        void setSearch({ page: page - 1 }, { scroll: true })
                                    }
                                >
                                    Anterior
                                </Button>
                                Página {page}
                                <Button
                                    variant="outline"
                                    disabled={!data.has_more}
                                    onClick={() =>
                                        void setSearch({ page: page + 1 }, { scroll: true })
                                    }
                                >
                                    Próxima
                                </Button>
                            </nav>
                        )}
                    </>
                )}
            </QueryState>
            {user && creating && (
                <LostItemDialog
                    kind={creating}
                    close={() => setCreating(null)}
                    done={() => {
                        setCreating(null);
                        void setSearch({ page: null, kind: null, site: null });
                        setStatus('Aviso publicado. Gerencie o aviso neste navegador.');
                    }}
                />
            )}
            {detail && (
                <Details
                    row={detail}
                    close={() => setSelected(null)}
                    manage={user && own('notice', detail.id) ? () => manage(detail) : undefined}
                />
            )}
            {closing && user && own('notice', closing.id) && (
                <Dialog
                    open
                    onOpenChange={(open) => {
                        if (!open && !pending) setClosing(null);
                    }}
                >
                    <DialogContent>
                        <DialogHeader>
                            <DialogTitle>
                                {deleting ? 'Excluir aviso?' : 'Gerenciar aviso'} ·{' '}
                                {closing.other_item ?? closing.item}
                            </DialogTitle>
                            <DialogDescription>
                                {deleting ? (
                                    'O aviso e as fotos serão excluídos definitivamente.'
                                ) : (
                                    <>
                                        {stateLabel(closing)} · Exclusão automática em{' '}
                                        {closing.expires_on.split('-').toReversed().join('/')}.
                                    </>
                                )}
                            </DialogDescription>
                        </DialogHeader>
                        {!deleting && (
                            <div className="flex items-start gap-2 rounded-xl bg-muted p-3 text-sm">
                                <Clock3 className="size-4 shrink-0" />
                                <p>
                                    {closing.archived
                                        ? 'Reabrir devolve o aviso ao mural.'
                                        : 'Resolver ou encerrar envia o aviso para Arquivados.'}{' '}
                                    Renovar reinicia o prazo de {archive} para arquivar. A exclusão
                                    após {expiry} da publicação tem prioridade e não muda.
                                </p>
                            </div>
                        )}
                        {(remove.isError || change.isError) && (
                            <p role="alert">Não foi possível atualizar o aviso. Tente novamente.</p>
                        )}
                        {deleting ? (
                            <>
                                <Button
                                    disabled={pending}
                                    variant="destructive"
                                    onClick={() =>
                                        remove.mutate(
                                            { params: { path: { item_id: closing.id } } },
                                            {
                                                onSuccess: () => {
                                                    setClosing(null);
                                                    setStatus('Aviso excluído.');
                                                    void setSearch({ page: null });
                                                }
                                            }
                                        )
                                    }
                                >
                                    Confirmar exclusão
                                </Button>
                                <Button
                                    variant="outline"
                                    disabled={pending}
                                    onClick={() => setDeleting(false)}
                                >
                                    Voltar
                                </Button>
                            </>
                        ) : (
                            <>
                                {closing.status === 'open' && (
                                    <Button disabled={pending} onClick={() => update('resolve')}>
                                        <CheckCircle2 />
                                        {closing.kind === 'lost'
                                            ? 'Recuperei meu objeto'
                                            : 'Objeto devolvido ao dono'}
                                    </Button>
                                )}
                                <Button
                                    disabled={pending}
                                    variant="outline"
                                    onClick={() => update('renew')}
                                >
                                    <RotateCcw />
                                    {closing.archived ? 'Reabrir aviso' : 'Renovar aviso'}
                                </Button>
                                {closing.status === 'open' && (
                                    <Button
                                        disabled={pending}
                                        variant="outline"
                                        onClick={() => update('close')}
                                    >
                                        <Archive /> Encerrar sem resolução
                                    </Button>
                                )}
                                {closing.kind === 'found' && (
                                    <Disclosure
                                        className="rounded-xl"
                                        summary="Corrigir local de entrega"
                                    >
                                        <div className="mt-3 flex flex-col gap-3">
                                            <Options
                                                label="Onde entregou?"
                                                labels={handoffs}
                                                values={
                                                    closing.campus === 'darcy'
                                                        ? ([
                                                              'portaria',
                                                              'central',
                                                              'other'
                                                          ] as const)
                                                        : (['portaria', 'other'] as const)
                                                }
                                                value={handoff}
                                                onChange={(next) => {
                                                    setHandoff(next);
                                                    setConfirmed(false);
                                                }}
                                            />
                                            {handoff === 'other' && (
                                                <CustomField
                                                    label="Local de entrega"
                                                    value={destination}
                                                    change={(value) => {
                                                        setDestination(value);
                                                        setConfirmed(false);
                                                    }}
                                                />
                                            )}
                                            <label className="flex items-start gap-2 text-sm">
                                                <input
                                                    type="checkbox"
                                                    className="mt-1 size-4 shrink-0 accent-primary"
                                                    checked={confirmed}
                                                    onChange={(event) =>
                                                        setConfirmed(event.target.checked)
                                                    }
                                                />
                                                Confirmo a entrega à unidade indicada e não incluí
                                                dados pessoais.
                                            </label>
                                            <Button
                                                disabled={
                                                    pending ||
                                                    !confirmed ||
                                                    (handoff === 'other' &&
                                                        destination.trim().length < 2)
                                                }
                                                onClick={() => update('renew', true)}
                                            >
                                                {closing.archived
                                                    ? 'Corrigir e reabrir'
                                                    : 'Corrigir e renovar'}
                                            </Button>
                                        </div>
                                    </Disclosure>
                                )}
                                <CommunitySupport target="notice" id={closing.id} />
                                <Button
                                    variant="ghost"
                                    className="text-destructive"
                                    disabled={pending}
                                    onClick={() => setDeleting(true)}
                                >
                                    <Trash2 /> Excluir definitivamente
                                </Button>
                            </>
                        )}
                    </DialogContent>
                </Dialog>
            )}
        </div>
    );
}
