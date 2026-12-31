import { useQuery } from '@tanstack/react-query';
import { useHydrated } from '@tanstack/react-router';
import {
    Check,
    HandHelping,
    Hourglass,
    Plus,
    Search,
    TriangleAlert,
    Upload,
    X
} from 'lucide-react';
import { useId, useState } from 'react';

import type { RequestItem, SubjectRequests } from '#/queries/community';

import { ReportButton } from '#/components/community/ReportButton';
import { Disclosure } from '#/components/Disclosure';
import { ErrorCard } from '#/components/ErrorState';
import { LoadingText } from '#/components/LoadingText';
import { UploadMaterialDialog } from '#/components/materials/UploadMaterialDialog';
import { MinHint } from '#/components/MinHint';
import { TabFilter } from '#/components/TabFilter';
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
import { Label } from '#/components/ui/label';
import { useIsOwn } from '#/lib/author';
import { useDebounced } from '#/lib/debounce';
import {
    materialSemesters,
    normalizeSubjectQuery,
    rankSubjects,
    REQUEST_KIND_LABELS,
    REQUEST_KINDS,
    REQUEST_NEED_LABELS,
    REQUEST_NEEDS,
    REQUEST_RESOLVED,
    REQUEST_RESOLVED_LABELS,
    type RequestKind,
    type RequestNeed,
    type RequestResolved
} from '#/lib/materials';
import { useOnline } from '#/lib/online';
import { titleCase } from '#/lib/profile';
import { reviewMonth } from '#/lib/reviews';
import { nowInBrasilia } from '#/lib/schedule';
import { cn } from '#/lib/shadcn';
import { useFeaturePaused } from '#/queries/app-config';
import { allClassroomsQueryOptions } from '#/queries/classrooms';
import {
    apiMessage,
    subjectMaterialsQueryOptions,
    subjectRequestsQueryOptions,
    useCloseRequest,
    useCreateRequest
} from '#/queries/community';
import { meQueryOptions } from '#/queries/me';
import { nameKey } from '#/queries/outcomes';
import { searchQueryOptions } from '#/queries/search';

const selectClass =
    'h-10 w-full min-w-0 rounded-lg border bg-background px-2 text-sm font-normal text-foreground';

/** Resumo do pedido em uma linha: tipo (ou o texto de "outra atividade"), semestre, docente e estado. */
export function requestSummary(
    item: Pick<RequestItem, 'kind' | 'semester' | 'professor' | 'resolved' | 'detail'>
) {
    return [
        item.kind === 'outro' && item.detail ? item.detail : REQUEST_KIND_LABELS[item.kind],
        item.semester && `semestre ${item.semester}`,
        item.professor && `prof. ${titleCase(item.professor)}`,
        item.resolved !== 'qualquer' && REQUEST_RESOLVED_LABELS[item.resolved].toLowerCase()
    ]
        .filter(Boolean)
        .join(' · ');
}

/** Pedidos de material de uma matéria, com a opção de pedir mais um e de atender os abertos. */
export function SubjectRequestsSection({ code }: { code: string }) {
    const query = useQuery(subjectRequestsQueryOptions(code));
    const hydrated = useHydrated();
    const { data: user } = useQuery(meQueryOptions);
    const [asking, setAsking] = useState(false);
    const paused = useFeaturePaused('materials');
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
                {user && !paused && (
                    <Button size="sm" variant="outline" onClick={() => setAsking(true)}>
                        <Plus aria-hidden="true" />
                        Pedir
                    </Button>
                )}
            </div>
            {(!hydrated || query.isPending) && <LoadingText>Carregando pedidos...</LoadingText>}
            {query.isLoadingError && (
                <p className="text-xs text-muted-foreground">
                    Não foi possível carregar os pedidos.
                </p>
            )}
            {hydrated && query.data && (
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
                <Disclosure
                    className="rounded-xl bg-muted/50 px-3 py-2 ring-0"
                    summaryClassName="text-xs text-muted-foreground"
                    summary={
                        <>
                            {done.length}{' '}
                            {done.length === 1 ? 'pedido atendido' : 'pedidos atendidos'}
                        </>
                    }
                >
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
                </Disclosure>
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
    const paused = useFeaturePaused('materials');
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
                <span className="text-sm font-semibold wrap-anywhere">{requestSummary(item)}</span>
                <span className="text-xs text-muted-foreground">
                    {fulfilled ? 'Atendido' : 'Aberto'} · pedido em {reviewMonth(item.month)}
                    {mine && ' · seu pedido'}
                </span>
                {!fulfilled && item.need !== 'sem_pressa' && (
                    <span
                        className={cn(
                            'w-fit rounded-full px-2 py-0.5 text-xs font-medium',
                            item.need === 'prova'
                                ? 'bg-destructive/10 text-destructive'
                                : 'bg-warning/10 text-warning'
                        )}
                    >
                        {REQUEST_NEED_LABELS[item.need]}
                    </span>
                )}
                <div className="mt-1 flex flex-wrap items-center gap-1">
                    {!fulfilled && canAct && !paused && (
                        <Button size="sm" onClick={() => setSending(true)}>
                            <Upload aria-hidden="true" />
                            Enviar este material
                        </Button>
                    )}
                    {!mine && (
                        <ReportButton
                            target="material_request"
                            id={item.id}
                            what="este pedido de material"
                        />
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
 * Pedido só com escolhas: matéria (das que você cursa ou por busca), tipo, estado do material, prazo
 * e, se quiser, semestre e docente. O único campo de texto é o de "outra atividade", com aviso e
 * confirmação de que não leva dado pessoal; o servidor ainda confere o texto.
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
                        Escolha a matéria e o que você procura. O pedido é anônimo e quem tiver o
                        material pode enviar.
                    </DialogDescription>
                </DialogHeader>
                {open && <RequestForm initialCode={code} onDone={() => onOpenChange(false)} />}
            </DialogContent>
        </Dialog>
    );
}

interface PickedSubject {
    code: string;
    name: string;
    // vindo de "matérias que estou cursando": já traz o semestre e os docentes da turma
    current?: { semester: string; professors: string[] };
}

function RequestForm({ initialCode, onDone }: { initialCode?: string; onDone: () => void }) {
    const [subject, setSubject] = useState<PickedSubject | null>(
        initialCode ? { code: initialCode, name: '' } : null
    );
    const [kind, setKind] = useState<RequestKind>('prova1');
    const [detail, setDetail] = useState('');
    const [confirmed, setConfirmed] = useState(false);
    const [resolved, setResolved] = useState<RequestResolved>('qualquer');
    const [need, setNeed] = useState<RequestNeed>('sem_pressa');
    const [semester, setSemester] = useState('');
    const [professor, setProfessor] = useState('');
    const requests = useQuery({
        ...subjectRequestsQueryOptions(subject?.code ?? 'AAA'),
        enabled: Boolean(subject)
    });
    const create = useCreateRequest(subject?.code ?? '');
    const online = useOnline();
    const semesters = materialSemesters('2000.1', nowInBrasilia().date).slice(0, 6);
    const professors: SubjectRequests['professors'] = requests.data?.professors ?? [];
    const manual = kind === 'outro';
    const valid =
        Boolean(subject) && (!manual || (detail.trim().length >= 3 && confirmed)) && online;

    // escolher uma matéria que cursa já traz o semestre e, se houver um só docente, o docente
    const pick = (next: PickedSubject | null) => {
        setSubject(next);
        setProfessor('');
        setSemester(next?.current?.semester ?? '');
    };
    const professorChoice =
        professor ||
        (subject?.current?.professors.length === 1
            ? (professors.find(
                  (name) => nameKey(name) === nameKey(subject.current?.professors[0] ?? '')
              ) ?? '')
            : '');

    return (
        <form
            className="flex flex-col gap-5"
            onSubmit={(event) => {
                event.preventDefault();
                if (!valid || create.isPending) return;
                create.mutate(
                    {
                        kind,
                        resolved,
                        need,
                        semester: semester || null,
                        professor: professorChoice || null,
                        detail: manual ? detail.trim() : null
                    },
                    { onSuccess: onDone }
                );
            }}
        >
            <SubjectPicker value={subject} onChange={pick} locked={Boolean(initialCode)} />
            <div className="flex flex-col gap-1">
                <span className="text-sm font-medium">O que você procura</span>
                <TabFilter
                    label="O que você procura"
                    value={kind}
                    options={REQUEST_KINDS}
                    labels={REQUEST_KIND_LABELS}
                    onChange={setKind}
                    className="flex-wrap"
                />
            </div>
            {manual && (
                <div className="flex flex-col gap-2">
                    <Label htmlFor="request-detail">Descreva a atividade</Label>
                    <Input
                        id="request-detail"
                        value={detail}
                        maxLength={60}
                        autoComplete="off"
                        placeholder="Ex.: Seminário do módulo 3"
                        onChange={(event) => setDetail(event.target.value)}
                    />
                    <MinHint value={detail} min={3} />
                    <p className="flex gap-1.5 text-xs text-warning">
                        <TriangleAlert className="mt-px size-3.5 shrink-0" aria-hidden="true" />
                        <span>
                            Você escolheu um campo de escrita manual. Seu nome não vai junto, mas o
                            que você escreve pode te identificar: não cite nome, matrícula, contato,
                            nota, datas ou situações que só você viveu. Se aparecer CPF, matrícula,
                            e-mail ou telefone, o envio é barrado.
                        </span>
                    </p>
                    <label className="flex items-start gap-2 text-sm">
                        <input
                            type="checkbox"
                            className="mt-0.5 size-4 accent-primary"
                            checked={confirmed}
                            onChange={(event) => setConfirmed(event.target.checked)}
                        />
                        <span>
                            Confirmo que o texto não tem nome, matrícula, contato nem outro dado
                            pessoal.
                        </span>
                    </label>
                </div>
            )}
            <div className="flex flex-col gap-1">
                <span className="text-sm font-medium">Como você quer o material</span>
                <TabFilter
                    label="Como você quer o material"
                    value={resolved}
                    options={REQUEST_RESOLVED}
                    labels={REQUEST_RESOLVED_LABELS}
                    onChange={setResolved}
                    className="flex-wrap"
                />
            </div>
            <div className="flex flex-col gap-1">
                <span className="text-sm font-medium">Para quando</span>
                <TabFilter
                    label="Para quando"
                    value={need}
                    options={REQUEST_NEEDS}
                    labels={REQUEST_NEED_LABELS}
                    onChange={setNeed}
                    className="flex-wrap"
                />
            </div>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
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
                        value={professorChoice}
                        disabled={!subject || professors.length === 0}
                        onChange={(event) => setProfessor(event.target.value)}
                    >
                        <option value="">
                            {subject && professors.length === 0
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
            </div>
            {subject && (
                <p className="rounded-xl bg-muted p-3 text-xs" aria-live="polite">
                    <span className="font-semibold">Seu pedido: </span>
                    {subject.code} ·{' '}
                    {requestSummary({
                        kind,
                        semester: semester || null,
                        professor: professorChoice || null,
                        resolved,
                        detail: manual ? detail.trim() || null : null
                    })}{' '}
                    · {REQUEST_NEED_LABELS[need].toLowerCase()}
                </p>
            )}
            {create.isError && (
                <p role="alert" className="text-xs text-destructive">
                    {apiMessage(create.error, 'Não foi possível pedir. Tente de novo.')}
                </p>
            )}
            <DialogFooter>
                <Button type="button" variant="ghost" onClick={onDone}>
                    Cancelar
                </Button>
                <Button type="submit" disabled={!valid || create.isPending}>
                    <HandHelping aria-hidden="true" />
                    {create.isPending ? 'Pedindo...' : 'Fazer o pedido'}
                </Button>
            </DialogFooter>
        </form>
    );
}

/** Matérias que você cursa agora (um toque) ou busca por código ou nome, com os melhores resultados primeiro. */
function SubjectPicker({
    value,
    onChange,
    locked
}: {
    value: PickedSubject | null;
    onChange: (value: PickedSubject | null) => void;
    locked: boolean;
}) {
    const [text, setText] = useState('');
    const query = useDebounced(normalizeSubjectQuery(text));
    const enabled = !value && query.length >= 3;
    const search = useQuery({ ...searchQueryOptions(query, ['subjects']), enabled });
    const { data: user } = useQuery(meQueryOptions);
    const classrooms = useQuery({ ...allClassroomsQueryOptions, enabled: Boolean(user) && !value });
    const listId = useId();
    const results = rankSubjects(search.data?.subjects ?? [], query).slice(0, 8);
    const mine = [
        ...new Map(
            (classrooms.data ?? [])
                .filter((item) => item.current)
                .map((item) => [
                    item.subject.code,
                    {
                        code: item.subject.code,
                        name: item.subject.name,
                        current: {
                            semester: item.semester,
                            professors: item.professors.map(({ name }) => name)
                        }
                    }
                ])
        ).values()
    ];

    if (value)
        return (
            <div className="flex flex-col gap-1 text-sm font-medium">
                Matéria
                <div className="flex items-center justify-between gap-2 rounded-lg border bg-background px-3 py-2">
                    <span className="min-w-0 font-normal">
                        <span className="font-semibold text-primary">{value.code}</span>
                        {value.name && ` ${titleCase(value.name)}`}
                        {value.current && (
                            <span className="block text-xs text-muted-foreground">
                                Você cursa em {value.current.semester}
                            </span>
                        )}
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
        <div className="flex flex-col gap-3">
            {mine.length > 0 && (
                <div className="flex flex-col gap-1.5">
                    <span className="text-sm font-medium">Matérias que estou cursando</span>
                    <ul className="flex flex-wrap gap-2" aria-label="Matérias que estou cursando">
                        {mine.map((subject) => (
                            <li key={subject.code}>
                                <button
                                    type="button"
                                    className="rounded-full bg-card px-3 py-1.5 text-xs font-medium shadow-card ring-1 ring-foreground/8 hover:ring-primary/40"
                                    onClick={() => onChange(subject)}
                                >
                                    <span className="font-semibold text-primary">
                                        {subject.code}
                                    </span>{' '}
                                    {titleCase(subject.name)}
                                </button>
                            </li>
                        ))}
                    </ul>
                </div>
            )}
            <div className="flex flex-col gap-1">
                <label htmlFor={`${listId}-input`} className="text-sm font-medium">
                    {mine.length > 0 ? 'Ou busque outra matéria' : 'Matéria (código ou nome)'}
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
                {enabled && search.isLoadingError && (
                    <ErrorCard
                        message="Não foi possível buscar as disciplinas."
                        onRetry={() => void search.refetch()}
                    />
                )}
                {enabled && search.data && results.length === 0 && (
                    <p className="text-xs text-muted-foreground">
                        Nenhuma matéria combina com todas as palavras. Tente menos palavras ou o
                        código.
                    </p>
                )}
                {results.length > 0 && (
                    <ul
                        aria-label="Sugestões de matéria"
                        className="max-h-56 overflow-y-auto rounded-lg border bg-background"
                    >
                        {results.map((subject) => (
                            <li key={subject.code}>
                                <button
                                    type="button"
                                    className="flex w-full flex-col items-start px-3 py-2 text-left text-sm hover:bg-muted"
                                    onClick={() =>
                                        onChange({ code: subject.code, name: subject.name })
                                    }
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
        </div>
    );
}
