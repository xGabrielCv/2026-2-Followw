import { useQuery } from '@tanstack/react-query';
import { createFileRoute, Link, useNavigate } from '@tanstack/react-router';
import { Copy, KeyRound, LifeBuoy, Plus, ShieldCheck } from 'lucide-react';
import { useQueryStates } from 'nuqs';
import { createStandardSchemaV1 } from 'nuqs/server';
import { useState, useSyncExternalStore } from 'react';

import { BackHeader } from '#/components/HeaderBar';
import { MinHint } from '#/components/MinHint';
import { TabFilter } from '#/components/TabFilter';
import { Badge } from '#/components/ui/badge';
import { Button } from '#/components/ui/button';
import { Card } from '#/components/ui/card';
import {
    Dialog,
    DialogContent,
    DialogDescription,
    DialogFooter,
    DialogHeader,
    DialogTitle
} from '#/components/ui/dialog';
import { Input } from '#/components/ui/input';
import { Label } from '#/components/ui/label';
import { Textarea } from '#/components/ui/textarea';
import { newKey } from '#/lib/author';
import { useOnline } from '#/lib/online';
import { AREA_LABELS, blockedReport, TYPE_LABELS, type PersonalBlock } from '#/lib/personal-block';
import {
    OPEN_STATUSES,
    TICKET_CATEGORIES,
    TICKET_CATEGORY_LABELS,
    TICKET_STATUS_LABELS,
    type TicketCategory
} from '#/lib/support';
import { parseSupportReference, supportAuthorProof, supportParsers } from '#/lib/support-reference';
import { apiMessage } from '#/queries/community';
import {
    supportContextOptions,
    rememberTicket,
    recoverTicketKey,
    ticketQueryOptions,
    useCreateTicket,
    useOwnTickets,
    type OwnTicket
} from '#/queries/support';

export const Route = createFileRoute('/_app/suporte')({
    validateSearch: createStandardSchemaV1(supportParsers, { partialOutput: true }),
    head: () => ({ meta: [{ title: 'Suporte e ajuda | Followw' }] }),
    staticData: {
        header: () => <BackHeader to="/mais" title="Suporte e ajuda" />
    },
    component: SupportPage
});

function SupportPage() {
    const navigate = useNavigate();
    const tickets = useOwnTickets();
    const [creating, setCreating] = useState(false);
    const [{ category, reference }, setReference] = useQueryStates(supportParsers, {
        history: 'replace',
        scroll: false
    });
    const [recovering, setRecovering] = useState(false);
    // o envio barrado que o aluno pediu para contestar
    const blocked = useSyncExternalStore(
        blockedReport.subscribe,
        blockedReport.snapshot,
        blockedReport.serverSnapshot
    );
    const [created, setCreated] = useState<{ id: string; number: number; code: string } | null>(
        null
    );

    return (
        <div className="flex flex-col gap-4 pb-8">
            <Card className="flex-row gap-3 bg-primary/5 p-3 text-sm ring-primary/20">
                <ShieldCheck className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden="true" />
                <p className="text-muted-foreground">
                    <strong className="font-semibold">Sem login e sem identificação.</strong> O
                    chamado não guarda matrícula, nome ou e-mail. Só este aparelho tem a chave para
                    acompanhá-lo; guarde o código de recuperação para abrir em outro.
                </p>
            </Card>
            <div className="flex gap-2">
                <Button className="flex-1" onClick={() => setCreating(true)}>
                    <Plus aria-hidden /> Novo chamado
                </Button>
                <Button variant="outline" onClick={() => setRecovering(true)}>
                    <KeyRound aria-hidden /> Recuperar
                </Button>
            </div>
            {tickets.length === 0 ? (
                <div className="flex flex-col items-center gap-2 rounded-2xl bg-card p-6 text-center">
                    <LifeBuoy className="size-8 text-primary" aria-hidden="true" />
                    <p className="text-sm font-semibold">Nenhum chamado neste aparelho</p>
                    <p className="text-sm text-muted-foreground">
                        Relate um problema, mande uma sugestão ou peça ajuda. Para denunciar um
                        conteúdo, use o botão de denúncia na própria publicação.
                    </p>
                </div>
            ) : (
                <ul className="flex flex-col gap-2">
                    {tickets.map((ticket) => (
                        <TicketRow key={ticket.id} ticket={ticket} />
                    ))}
                </ul>
            )}
            <NewTicketDialog
                key={reference ?? (blocked ? 'barrado' : 'novo')}
                open={creating || Boolean(reference) || Boolean(blocked)}
                blocked={blocked}
                onOpenChange={(open) => {
                    setCreating(open);
                    if (!open) blockedReport.set(null);
                    if (!open) void setReference({ reference: null, category: null });
                }}
                initialCategory={category}
                reference={reference}
                onCreated={(id, number, code) => setCreated({ id, number, code })}
            />
            <RecoverDialog open={recovering} onOpenChange={setRecovering} />
            <CodeDialog
                created={created}
                onClose={() => {
                    const id = created?.id;
                    setCreated(null);
                    if (id) void navigate({ to: '/suporte/$id', params: { id } });
                }}
            />
        </div>
    );
}

function TicketRow({ ticket }: { ticket: OwnTicket }) {
    const { data } = useQuery(ticketQueryOptions(ticket.id, ticket.key));
    const unread = data ? data.message_count > ticket.seen : false;
    const open = !data || OPEN_STATUSES.includes(data.status);
    return (
        <li>
            <Link
                to="/suporte/$id"
                params={{ id: ticket.id }}
                className="flex items-center gap-3 rounded-2xl bg-card p-4 shadow-card ring-1 ring-foreground/8 hover:ring-primary/40"
            >
                <span className="flex min-w-0 flex-1 flex-col gap-1">
                    <span className="truncate text-sm font-semibold">{ticket.title}</span>
                    <span className="text-xs text-muted-foreground">
                        Chamado #{ticket.number} ·{' '}
                        {new Date(ticket.createdAt).toLocaleDateString('pt-BR', {
                            timeZone: 'America/Sao_Paulo'
                        })}
                    </span>
                </span>
                {unread && <Badge>Nova resposta</Badge>}
                <Badge variant={open ? 'secondary' : 'outline'}>
                    {data ? TICKET_STATUS_LABELS[data.status] : '…'}
                </Badge>
            </Link>
        </li>
    );
}

function NewTicketDialog({
    open,
    onOpenChange,
    onCreated,
    initialCategory,
    reference,
    blocked
}: {
    blocked: PersonalBlock | null;
    open: boolean;
    onOpenChange: (open: boolean) => void;
    onCreated: (id: string, number: number, code: string) => void;
    initialCategory: TicketCategory;
    reference: string | null;
}) {
    const [category, setCategory] = useState<TicketCategory>(initialCategory);
    const linked = reference ? parseSupportReference(reference) : null;
    const context = useQuery(supportContextOptions(linked?.type, linked?.id));
    const [editedTitle, setTitle] = useState<string | null>(null);
    const [editedBody, setBody] = useState<string | null>(null);
    const label = linked
        ? {
              notice: 'Aviso',
              material: 'Material',
              group: 'Grupo',
              review: 'Avaliação',
              post: 'Publicação',
              reply: 'Resposta',
              tutorial: 'Guia'
          }[linked.type]
        : '';
    const title =
        editedTitle ??
        (linked
            ? (label + ' · ' + (context.data ?? 'Solicitação de suporte')).slice(0, 120)
            : blocked
              ? `Barrado por engano em ${AREA_LABELS[blocked.area]}`
              : '');
    const body =
        editedBody ??
        (linked?.type === 'notice'
            ? 'Perdi a chave deste aviso e preciso de ajuda para corrigir ou excluir a publicação.'
            : blocked
              ? 'O sistema barrou meu texto como dado pessoal e acho que foi um engano.'
              : '');
    const [appealReference, setAppealReference] = useState(reference ?? '');
    const online = useOnline();
    const create = useCreateTicket();
    const parsedReference = parseSupportReference(reference ?? appealReference);
    const valid =
        title.trim().length >= 5 &&
        body.trim().length >= 5 &&
        (category !== 'moderation_review' || !!parsedReference);

    return (
        <Dialog open={open} onOpenChange={onOpenChange}>
            <DialogContent>
                <DialogHeader>
                    <DialogTitle>Novo chamado</DialogTitle>
                    <DialogDescription>
                        Não informe matrícula, CPF, e-mail ou senha.
                    </DialogDescription>
                </DialogHeader>
                {blocked && category === 'personal_data_error' && (
                    <div className="flex flex-col gap-1 rounded-xl border bg-primary/5 p-3 text-sm">
                        <strong>Envio barrado · vínculo automático</strong>
                        <span>
                            {AREA_LABELS[blocked.area]} ·{' '}
                            {blocked.types.map((type) => TYPE_LABELS[type]).join(', ')}
                        </span>
                        <span className="text-xs text-muted-foreground">
                            Seu texto não é enviado. Não repita o dado na mensagem.
                        </span>
                    </div>
                )}
                {linked && (
                    <div className="flex flex-col gap-1 rounded-xl border bg-primary/5 p-3 text-sm">
                        <strong>{label} · vínculo automático</strong>
                        {context.data && <span className="wrap-anywhere">{context.data}</span>}
                        <span className="text-xs text-muted-foreground">
                            {context.isFetching
                                ? 'Consultando conteúdo...'
                                : 'O suporte recebe a referência mesmo que você edite o título ou a mensagem.'}
                        </span>
                    </div>
                )}
                <form
                    className="flex flex-col gap-3"
                    onSubmit={(event) => {
                        event.preventDefault();
                        if (!valid || create.isPending) return;
                        create.mutate(
                            {
                                body: {
                                    credential: newKey(),
                                    category,
                                    title: title.trim(),
                                    body: body.trim(),
                                    ...(blocked && category === 'personal_data_error'
                                        ? {
                                              blocked: {
                                                  area: blocked.area,
                                                  formats: blocked.formats,
                                                  shapes: blocked.shapes
                                              }
                                          }
                                        : {}),
                                    ...(parsedReference
                                        ? {
                                              related_type: parsedReference.type,
                                              related_id: parsedReference.id,
                                              author_proof:
                                                  category === 'moderation_review'
                                                      ? supportAuthorProof(parsedReference)
                                                      : undefined
                                          }
                                        : {})
                                }
                            },
                            {
                                onSuccess: (data) => {
                                    rememberTicket({
                                        id: data.id,
                                        number: data.number,
                                        key: data.key,
                                        title: title.trim(),
                                        createdAt: new Date().toISOString(),
                                        seen: 1
                                    });
                                    onCreated(data.id, data.number, data.recovery_code);
                                    setTitle(null);
                                    setBody(null);
                                    onOpenChange(false);
                                }
                            }
                        );
                    }}
                >
                    {category === 'lost_item_problem' && (
                        <p className="rounded-xl bg-muted p-3 text-sm">
                            Descreva o que precisa corrigir ou remover. Se perdeu a chave de
                            autoria, informe isso aqui. Nunca envie a chave, dados de contato ou
                            documentos.
                        </p>
                    )}
                    {category === 'moderation_review' && !linked && (
                        <div className="flex flex-col gap-2">
                            <Label htmlFor="appeal-reference">Referência pública do conteúdo</Label>
                            <Input
                                id="appeal-reference"
                                value={reference ?? appealReference}
                                readOnly={!!reference}
                                onChange={(event) => setAppealReference(event.target.value)}
                                placeholder="post:identificador do conteúdo"
                            />
                            <p className="text-xs text-muted-foreground">
                                Use review, group, material, post, reply ou tutorial, seguido de
                                dois-pontos e do identificador UUID. A revisão é permitida sem
                                comprovar autoria. A decisão e a resposta ficam neste chamado.
                            </p>
                        </div>
                    )}
                    <div className="flex flex-col gap-1">
                        {linked ? (
                            <label className="flex flex-col gap-1 text-sm font-medium">
                                Assunto
                                <select
                                    className="h-10 min-w-0 rounded-lg border bg-background px-2 font-normal"
                                    value={category}
                                    onChange={(event) => {
                                        const next = TICKET_CATEGORIES.find(
                                            (option) => option === event.target.value
                                        );
                                        if (next) setCategory(next);
                                    }}
                                >
                                    {TICKET_CATEGORIES.map((option) => (
                                        <option key={option} value={option}>
                                            {TICKET_CATEGORY_LABELS[option]}
                                        </option>
                                    ))}
                                </select>
                            </label>
                        ) : (
                            <>
                                <span className="text-sm font-medium">Assunto</span>
                                <TabFilter
                                    label="Assunto"
                                    value={category}
                                    options={TICKET_CATEGORIES}
                                    labels={TICKET_CATEGORY_LABELS}
                                    onChange={setCategory}
                                    className="flex-wrap"
                                />
                            </>
                        )}
                    </div>
                    <div className="flex flex-col gap-2">
                        <Label htmlFor="ticket-title">Título</Label>
                        <Input
                            id="ticket-title"
                            value={title}
                            maxLength={120}
                            onChange={(event) => setTitle(event.target.value)}
                        />
                        <MinHint value={title} min={5} />
                    </div>
                    <div className="flex flex-col gap-2">
                        <Label htmlFor="ticket-body">Mensagem</Label>
                        <Textarea
                            id="ticket-body"
                            value={body}
                            rows={5}
                            maxLength={4000}
                            onChange={(event) => setBody(event.target.value)}
                        />
                        <MinHint value={body} min={5} />
                    </div>
                    {create.isError && (
                        <p role="alert" className="text-xs text-destructive">
                            {apiMessage(create.error, 'Não foi possível abrir o chamado agora.')}
                        </p>
                    )}
                    <DialogFooter>
                        <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
                            Voltar
                        </Button>
                        <Button type="submit" disabled={!valid || !online || create.isPending}>
                            {online ? 'Enviar' : 'Sem conexão'}
                        </Button>
                    </DialogFooter>
                </form>
            </DialogContent>
        </Dialog>
    );
}

function CodeDialog({
    created,
    onClose
}: {
    created: { id: string; number: number; code: string } | null;
    onClose: () => void;
}) {
    const [copied, setCopied] = useState<boolean | null>(null);
    const copy = async () => {
        try {
            await navigator.clipboard.writeText(created?.code ?? '');
            setCopied(true);
        } catch {
            // negado pelo navegador, ou página sem HTTPS (clipboard nem existe)
            setCopied(false);
        }
    };
    return (
        <Dialog open={created !== null} onOpenChange={(open) => !open && onClose()}>
            <DialogContent>
                <DialogHeader>
                    <DialogTitle>Chamado #{created?.number} aberto</DialogTitle>
                    <DialogDescription>
                        Guarde este código. Ele aparece só agora e é a única forma de abrir o
                        chamado em outro aparelho ou depois de limpar os dados do navegador. Não
                        existe recuperação por matrícula.
                    </DialogDescription>
                </DialogHeader>
                <p className="rounded-xl bg-muted p-3 text-center font-mono text-lg tracking-wider select-all">
                    {created?.code}
                </p>
                {copied === false && (
                    <p role="alert" className="text-sm text-destructive">
                        Não foi possível copiar. Selecione o código e copie à mão.
                    </p>
                )}
                <DialogFooter>
                    <Button variant="outline" onClick={() => void copy()}>
                        <Copy aria-hidden /> {copied ? 'Copiado' : 'Copiar'}
                    </Button>
                    <Button onClick={onClose}>Já guardei</Button>
                </DialogFooter>
            </DialogContent>
        </Dialog>
    );
}

function RecoverDialog({
    open,
    onOpenChange
}: {
    open: boolean;
    onOpenChange: (open: boolean) => void;
}) {
    const [id, setId] = useState('');
    const [code, setCode] = useState('');
    const [error, setError] = useState<string | null>(null);
    const [pending, setPending] = useState(false);
    const navigate = useNavigate();

    return (
        <Dialog open={open} onOpenChange={onOpenChange}>
            <DialogContent>
                <DialogHeader>
                    <DialogTitle>Recuperar chamado</DialogTitle>
                    <DialogDescription>
                        Informe o identificador do chamado (a parte final do endereço da página) e o
                        código de recuperação.
                    </DialogDescription>
                </DialogHeader>
                <form
                    className="flex flex-col gap-3"
                    onSubmit={(event) => {
                        event.preventDefault();
                        setPending(true);
                        setError(null);
                        void (async () => {
                            try {
                                const key = await recoverTicketKey(id.trim(), code.trim());
                                if (!key) {
                                    setError('Chamado ou código inválido.');
                                    return;
                                }
                                rememberTicket({
                                    id: id.trim(),
                                    number: 0,
                                    key,
                                    title: 'Chamado recuperado',
                                    createdAt: new Date().toISOString(),
                                    seen: 0
                                });
                                onOpenChange(false);
                                await navigate({ to: '/suporte/$id', params: { id: id.trim() } });
                            } catch (failure) {
                                setError(apiMessage(failure, 'Chamado ou código inválido.'));
                            } finally {
                                setPending(false);
                            }
                        })();
                    }}
                >
                    <div className="flex flex-col gap-2">
                        <Label htmlFor="recover-id">Identificador</Label>
                        <Input
                            id="recover-id"
                            value={id}
                            onChange={(event) => setId(event.target.value)}
                        />
                    </div>
                    <div className="flex flex-col gap-2">
                        <Label htmlFor="recover-code">Código de recuperação</Label>
                        <Input
                            id="recover-code"
                            value={code}
                            placeholder="XXXX-XXXX-XXXX-XXXX"
                            onChange={(event) => setCode(event.target.value)}
                        />
                    </div>
                    {error && (
                        <p role="alert" className="text-xs text-destructive">
                            {error}
                        </p>
                    )}
                    <DialogFooter>
                        <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
                            Voltar
                        </Button>
                        <Button type="submit" disabled={pending || !id.trim() || !code.trim()}>
                            Recuperar
                        </Button>
                    </DialogFooter>
                </form>
            </DialogContent>
        </Dialog>
    );
}
