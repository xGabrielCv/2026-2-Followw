import { useQuery } from '@tanstack/react-query';
import { Check, HandHelping, Hourglass, Plus, Search, Upload, X } from 'lucide-react';
import { useId, useState } from 'react';

import type { RequestItem, SubjectRequests } from '#/queries/community';

import { LoadingText } from '#/components/LoadingText';
import { UploadMaterialDialog } from '#/components/materials/UploadMaterialDialog';
import { MinHint } from '#/components/MinHint';
import { Button } from '#/components/ui/button';
import {
    Dialog,
    DialogContent,
    DialogDescription,
    DialogFooter,
    DialogHeader,
    DialogTitle
} from '#/components/ui/dialog';
import { Input } from '#/components/ui/input';
import { useIsOwn } from '#/lib/author';
import { useDebounced } from '#/lib/debounce';
import {
    materialSemesters,
    normalizeSubjectQuery,
    REQUEST_KIND_LABELS,
    REQUEST_KINDS
} from '#/lib/materials';
import { useOnline } from '#/lib/online';
import { titleCase } from '#/lib/profile';
import { reviewMonth } from '#/lib/reviews';
import { nowInBrasilia } from '#/lib/schedule';
import { cn } from '#/lib/shadcn';
import {
    apiMessage,
    subjectMaterialsQueryOptions,
    subjectRequestsQueryOptions,
    useCloseRequest,
    useCreateRequest
} from '#/queries/community';
import { meQueryOptions } from '#/queries/me';
import { searchQueryOptions } from '#/queries/search';

const selectClass =
    'h-10 w-full min-w-0 rounded-lg border bg-background px-2 text-sm font-normal text-foreground';

/** Resumo do pedido em uma linha: tipo, semestre e docente, só o que foi escolhido. */
export function requestSummary(item: Pick<RequestItem, 'kind' | 'semester' | 'professor'>) {
    return [
        REQUEST_KIND_LABELS[item.kind],
        item.semester && `semestre ${item.semester}`,
        item.professor && `prof. ${titleCase(item.professor)}`
    ]
        .filter(Boolean)
        .join(' · ');
}

/** Pedidos de material de uma matéria, com a opção de pedir mais um e de atender os abertos. */
export function SubjectRequestsSection({ code }: { code: string }) {
    const query = useQuery(subjectRequestsQueryOptions(code));
    const { data: user } = useQuery(meQueryOptions);
    const [asking, setAsking] = useState(false);
    const open = query.data?.items.filter((item) => item.status === 'open') ?? [];
    const done = query.data?.items.filter((item) => item.status === 'fulfilled') ?? [];

    return (
        <section
            aria-label="Pedidos de material"
            className="flex flex-col gap-3 rounded-2xl bg-card p-4 shadow-card ring-1 ring-foreground/8"
        >
            <div className="flex items-start justify-between gap-3">
                <div className="flex min-w-0 flex-col gap-0.5">
                    <h3 className="text-sm font-semibold">Pedidos de material</h3>
                    <p className="text-xs text-muted-foreground">
                        Falta uma prova ou lista de {code}? Peça aqui e quem tiver pode enviar. O
                        envio entra direto no material da matéria.
                    </p>
                </div>
                {user && (
                    <Button size="sm" variant="outline" onClick={() => setAsking(true)}>
                        <Plus aria-hidden="true" />
                        Pedir
                    </Button>
                )}
            </div>
            {query.isPending && <LoadingText>Carregando pedidos...</LoadingText>}
            {query.isLoadingError && (
                <p className="text-xs text-muted-foreground">
                    Não foi possível carregar os pedidos.
                </p>
            )}
            {query.data && (
                <RequestList
                    open={open}
                    done={done}
                    canAct={Boolean(user)}
                    emptyText="Nenhum pedido aberto para esta matéria."
                />
            )}
            {user && <RequestMaterialDialog open={asking} onOpenChange={setAsking} code={code} />}
        </section>
    );
}

/** Abertos primeiro; os atendidos ficam recolhidos para não poluir. */
export function RequestList({
    open,
    done,
    canAct,
    emptyText,
    showSubject = false
}: {
    open: RequestItem[];
    done: RequestItem[];
    canAct: boolean;
    emptyText: string;
    showSubject?: boolean;
}) {
    return (
        <div className="flex flex-col gap-2">
            {open.length === 0 ? (
                <p className="text-xs text-muted-foreground">{emptyText}</p>
            ) : (
                <ul className="flex flex-col gap-2" aria-label="Pedidos abertos">
                    {open.map((item) => (
                        <RequestRow
                            key={item.id}
                            item={item}
                            canAct={canAct}
                            showSubject={showSubject}
                        />
                    ))}
                </ul>
            )}
            {done.length > 0 && (
                <details className="rounded-xl bg-muted/50 px-3 py-2 text-sm">
                    <summary className="cursor-pointer text-xs font-medium text-muted-foreground">
                        {done.length} {done.length === 1 ? 'pedido atendido' : 'pedidos atendidos'}
                    </summary>
                    <ul className="mt-2 flex flex-col gap-2" aria-label="Pedidos atendidos">
                        {done.map((item) => (
                            <RequestRow
                                key={item.id}
                                item={item}
                                canAct={canAct}
                                showSubject={showSubject}
                            />
                        ))}
                    </ul>
                </details>
            )}
        </div>
    );
}

function RequestRow({
    item,
    canAct,
    showSubject
}: {
    item: RequestItem;
    canAct: boolean;
    showSubject: boolean;
}) {
    const isOwn = useIsOwn();
    const mine = isOwn('request', item.id, item.mine);
    const close = useCloseRequest(item.subject.code);
    const [sending, setSending] = useState(false);
    const fulfilled = item.status === 'fulfilled';

    return (
        <li className="flex items-start gap-3 rounded-xl bg-background p-3 ring-1 ring-foreground/8">
            <span
                className={cn(
                    'flex size-8 shrink-0 items-center justify-center rounded-lg',
                    fulfilled ? 'bg-success/10 text-success' : 'bg-warning/10 text-warning'
                )}
            >
                {fulfilled ? (
                    <Check className="size-4" aria-hidden="true" />
                ) : (
                    <Hourglass className="size-4" aria-hidden="true" />
                )}
            </span>
            <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                {showSubject && (
                    <span className="text-xs font-semibold text-primary">
                        {item.subject.code}{' '}
                        <span className="font-normal text-muted-foreground">
                            {titleCase(item.subject.name)}
                        </span>
                    </span>
                )}
                <span className="text-sm font-semibold">{requestSummary(item)}</span>
                <span className="text-xs text-muted-foreground">
                    {fulfilled ? 'Atendido' : 'Aberto'} · pedido em {reviewMonth(item.month)}
                    {mine && ' · seu pedido'}
                </span>
                <div className="mt-1 flex flex-wrap items-center gap-1">
                    {!fulfilled && canAct && (
                        <Button size="sm" onClick={() => setSending(true)}>
                            <Upload aria-hidden="true" />
                            Enviar este material
                        </Button>
                    )}
                    {mine && (
                        <Button
                            size="sm"
                            variant="ghost"
                            disabled={close.isPending}
                            aria-label={`Fechar o pedido: ${requestSummary(item)}`}
                            onClick={() => close.mutate(item.id)}
                        >
                            <X aria-hidden="true" />
                            {fulfilled ? 'Remover' : 'Fechar pedido'}
                        </Button>
                    )}
                </div>
            </div>
            {sending && (
                <FulfillRequestDialog item={item} open={sending} onOpenChange={setSending} />
            )}
        </li>
    );
}

/** Envio de quem atende o pedido: já vem com tipo, semestre e o vínculo ao pedido. */
function FulfillRequestDialog({
    item,
    open,
    onOpenChange
}: {
    item: RequestItem;
    open: boolean;
    onOpenChange: (open: boolean) => void;
}) {
    const materials = useQuery(subjectMaterialsQueryOptions(item.subject.code));
    if (!materials.data)
        return (
            <Dialog open={open} onOpenChange={onOpenChange}>
                <DialogContent>
                    <DialogHeader>
                        <DialogTitle>Enviar material</DialogTitle>
                        <DialogDescription>
                            {materials.isError
                                ? 'Não foi possível abrir o envio. Tente de novo.'
                                : 'Carregando...'}
                        </DialogDescription>
                    </DialogHeader>
                </DialogContent>
            </Dialog>
        );
    return (
        <UploadMaterialDialog
            open={open}
            onOpenChange={onOpenChange}
            code={item.subject.code}
            data={materials.data}
            request={item}
        />
    );
}

/**
 * Pedido só com escolhas: matéria (busca por código ou nome), tipo, e opcionalmente semestre e
 * docente de uma lista. Nada de texto livre, para não haver nome ou dado pessoal no pedido.
 */
export function RequestMaterialDialog({
    open,
    onOpenChange,
    code
}: {
    open: boolean;
    onOpenChange: (open: boolean) => void;
    code?: string;
}) {
    return (
        <Dialog open={open} onOpenChange={onOpenChange}>
            <DialogContent className="viewport-dialog overflow-y-auto">
                <DialogHeader>
                    <DialogTitle>Pedir material</DialogTitle>
                    <DialogDescription>
                        Escolha a matéria e o que você procura. O pedido é anônimo e só tem opções
                        da lista.
                    </DialogDescription>
                </DialogHeader>
                {open && <RequestForm initialCode={code} onDone={() => onOpenChange(false)} />}
            </DialogContent>
        </Dialog>
    );
}

function RequestForm({ initialCode, onDone }: { initialCode?: string; onDone: () => void }) {
    const [code, setCode] = useState<{ code: string; name: string } | null>(
        initialCode ? { code: initialCode, name: '' } : null
    );
    const [kind, setKind] = useState<(typeof REQUEST_KINDS)[number]>('prova1');
    const [semester, setSemester] = useState('');
    const [professor, setProfessor] = useState('');
    const requests = useQuery({
        ...subjectRequestsQueryOptions(code?.code ?? 'AAA'),
        enabled: Boolean(code)
    });
    const create = useCreateRequest(code?.code ?? '');
    const online = useOnline();
    const semesters = materialSemesters('2000.1', nowInBrasilia().date).slice(0, 6);
    const professors: SubjectRequests['professors'] = requests.data?.professors ?? [];

    return (
        <form
            className="flex flex-col gap-4"
            onSubmit={(event) => {
                event.preventDefault();
                if (!code || create.isPending) return;
                create.mutate(
                    {
                        kind,
                        semester: semester || null,
                        professor: professor || null
                    },
                    { onSuccess: onDone }
                );
            }}
        >
            <SubjectPicker value={code} onChange={setCode} locked={Boolean(initialCode)} />
            <label className="flex flex-col gap-1 text-sm font-medium">
                O que você procura
                <select
                    className={selectClass}
                    value={kind}
                    onChange={(event) => {
                        const next = REQUEST_KINDS.find((item) => item === event.target.value);
                        if (next) setKind(next);
                    }}
                >
                    {REQUEST_KINDS.map((item) => (
                        <option key={item} value={item}>
                            {REQUEST_KIND_LABELS[item]}
                        </option>
                    ))}
                </select>
            </label>
            <label className="flex flex-col gap-1 text-sm font-medium">
                Semestre (opcional)
                <select
                    className={selectClass}
                    value={semester}
                    onChange={(event) => setSemester(event.target.value)}
                >
                    <option value="">Qualquer semestre</option>
                    {semesters.map((item) => (
                        <option key={item} value={item}>
                            {item}
                        </option>
                    ))}
                </select>
            </label>
            <label className="flex flex-col gap-1 text-sm font-medium">
                Docente (opcional)
                <select
                    className={selectClass}
                    value={professor}
                    disabled={!code || professors.length === 0}
                    onChange={(event) => setProfessor(event.target.value)}
                >
                    <option value="">
                        {code && professors.length === 0
                            ? 'Sem docentes cadastrados'
                            : 'Qualquer docente'}
                    </option>
                    {professors.map((name) => (
                        <option key={name} value={name}>
                            {titleCase(name)}
                        </option>
                    ))}
                </select>
            </label>
            {create.isError && (
                <p role="alert" className="text-xs text-destructive">
                    {apiMessage(create.error, 'Não foi possível pedir. Tente de novo.')}
                </p>
            )}
            <DialogFooter>
                <Button type="button" variant="ghost" onClick={onDone}>
                    Cancelar
                </Button>
                <Button type="submit" disabled={!code || create.isPending || !online}>
                    <HandHelping aria-hidden="true" />
                    {create.isPending ? 'Pedindo...' : 'Fazer o pedido'}
                </Button>
            </DialogFooter>
        </form>
    );
}

/** Busca com sugestões: digite o código ("FGA 0030") ou parte do nome e toque na matéria. */
function SubjectPicker({
    value,
    onChange,
    locked
}: {
    value: { code: string; name: string } | null;
    onChange: (value: { code: string; name: string } | null) => void;
    locked: boolean;
}) {
    const [text, setText] = useState('');
    const query = useDebounced(normalizeSubjectQuery(text));
    const enabled = !value && query.length >= 3;
    const search = useQuery({ ...searchQueryOptions(query, ['subjects']), enabled });
    const listId = useId();
    const results = (search.data?.subjects ?? []).slice(0, 8);

    if (value)
        return (
            <div className="flex flex-col gap-1 text-sm font-medium">
                Matéria
                <div className="flex items-center justify-between gap-2 rounded-lg border bg-background px-3 py-2">
                    <span className="min-w-0 font-normal">
                        <span className="font-semibold text-primary">{value.code}</span>
                        {value.name && ` ${titleCase(value.name)}`}
                    </span>
                    {!locked && (
                        <Button
                            type="button"
                            size="sm"
                            variant="ghost"
                            onClick={() => onChange(null)}
                        >
                            Trocar
                        </Button>
                    )}
                </div>
            </div>
        );

    return (
        <div className="flex flex-col gap-1">
            <label htmlFor={`${listId}-input`} className="text-sm font-medium">
                Matéria (código ou nome)
            </label>
            <div className="relative">
                <Search
                    className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground"
                    aria-hidden="true"
                />
                <Input
                    id={`${listId}-input`}
                    value={text}
                    maxLength={32}
                    autoComplete="off"
                    placeholder="Ex.: FGA 0030 ou estrutura de dados 2"
                    className="pl-9"
                    onChange={(event) => setText(event.target.value)}
                />
            </div>
            <MinHint value={text} min={3} />
            {enabled && search.isPending && <LoadingText>Buscando...</LoadingText>}
            {enabled && !search.isPending && results.length === 0 && (
                <p className="text-xs text-muted-foreground">Nenhuma matéria encontrada.</p>
            )}
            {results.length > 0 && (
                <ul
                    aria-label="Sugestões de matéria"
                    className="max-h-52 overflow-y-auto rounded-lg border bg-background"
                >
                    {results.map((subject) => (
                        <li key={subject.code}>
                            <button
                                type="button"
                                className="flex w-full flex-col items-start px-3 py-2 text-left text-sm hover:bg-muted"
                                onClick={() => onChange({ code: subject.code, name: subject.name })}
                            >
                                <span className="text-xs font-semibold text-primary">
                                    {subject.code}
                                </span>
                                <span>{titleCase(subject.name)}</span>
                            </button>
                        </li>
                    ))}
                </ul>
            )}
        </div>
    );
}
