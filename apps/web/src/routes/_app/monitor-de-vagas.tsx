import { useQuery, useQueryClient, useSuspenseQuery } from '@tanstack/react-query';
import { createFileRoute, useNavigate } from '@tanstack/react-router';
import { BellRing, CalendarRange, Search, Trash2 } from 'lucide-react';
import { useEffect, useState, useSyncExternalStore } from 'react';

import { ErrorState } from '#/components/ErrorState';
import { BackHeader } from '#/components/HeaderBar';
import { HowItWorks, PlatformGuides } from '#/components/seat-monitor/Explanations';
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
import { newKey, validAuthor } from '#/lib/author';
import { useDebounced } from '#/lib/debounce';
import { schedulePlans } from '#/lib/planned-schedule';
import {
    createTicket,
    forgetMonitor,
    installed,
    MonitorError,
    platform,
    pushSupported,
    request,
    savedMonitor,
    type Alert,
    type MonitorState,
    type SearchSubject,
    type Target
} from '#/lib/seat-monitor';
import { meQueryOptions } from '#/queries/me';

export const Route = createFileRoute('/_app/monitor-de-vagas')({
    head: () => ({ meta: [{ title: 'Monitor de vagas | Followw' }] }),
    staticData: { header: () => <BackHeader to="/mais" title="Monitor de vagas" /> },
    errorComponent: ErrorState,
    component: SeatMonitorPage
});

const when = (iso: string) =>
    new Date(iso).toLocaleString('pt-BR', { dateStyle: 'long', timeStyle: 'short' });

const keyOf = (target: { code: string; number: string }) => `${target.code}|${target.number}`;

function useSaved() {
    return useSyncExternalStore(
        savedMonitor.subscribe,
        savedMonitor.getSnapshot,
        savedMonitor.getServerSnapshot
    );
}

function SeatMonitorPage() {
    const state = useQuery({
        queryKey: ['seat-monitor', 'state'],
        queryFn: () => request<MonitorState>(''),
        refetchInterval: 60_000
    });
    if (state.isError)
        return (
            <p role="alert" className="p-4 text-sm">
                Não foi possível abrir o monitor agora. Tente de novo em instantes.
            </p>
        );
    if (!state.data) return <p className="p-4 text-sm text-muted-foreground">Carregando…</p>;
    return state.data.open && state.data.visible ? (
        <Monitor state={state.data} />
    ) : (
        <Closed state={state.data} />
    );
}

function Closed({ state }: { state: MonitorState }) {
    const navigate = useNavigate();
    const leave = () => void navigate({ to: '/' });
    const [openedAt] = useState(() => Date.now());
    const next = state.starts_at && Date.parse(state.starts_at) > openedAt;

    // A matrícula acabou: o que ficou neste aparelho também sai.
    useEffect(() => {
        if (savedMonitor.getSnapshot().code) void forgetMonitor();
    }, []);

    return (
        <Dialog open onOpenChange={(open) => !open && leave()}>
            <DialogContent>
                <DialogHeader>
                    <DialogTitle>Monitor fechado</DialogTitle>
                    <DialogDescription>
                        O monitor só funciona durante o período da matrícula extraordinária.
                    </DialogDescription>
                </DialogHeader>
                {next ? (
                    <p className="text-sm">
                        Volte em <strong>{when(state.starts_at!)}</strong>.
                        {state.ends_at && <> O período vai até {when(state.ends_at)}.</>}
                    </p>
                ) : (
                    <p className="text-sm">A data da próxima ainda não foi divulgada aqui.</p>
                )}
                <DialogFooter>
                    <Button onClick={leave}>Continuar</Button>
                </DialogFooter>
            </DialogContent>
        </Dialog>
    );
}

function Intro({ state }: { state: MonitorState }) {
    const saved = useSaved();
    const [seen, setSeen] = useState(false);
    const [never, setNever] = useState(false);
    const close = () => {
        setSeen(true);
        if (never) savedMonitor.set({ ...savedMonitor.getSnapshot(), hideIntro: true });
    };
    return (
        <Dialog open={!seen && !saved.hideIntro} onOpenChange={(open) => !open && close()}>
            <DialogContent>
                <DialogHeader>
                    <DialogTitle>Monitor de vagas — extraordinária</DialogTitle>
                    <DialogDescription>
                        Um aviso no seu aparelho quando abrir vaga em uma turma lotada.
                    </DialogDescription>
                </DialogHeader>
                <ol className="list-decimal space-y-2 pl-5 text-sm">
                    <li>Escolha as turmas pela busca ou puxe do simulador de grade.</li>
                    <li>Ative as notificações e guarde o código que vai aparecer.</li>
                    <li>
                        O Followw olha as vagas na busca pública a cada {state.interval_minutes}{' '}
                        min. Ele não faz matrícula e não garante a vaga.
                    </li>
                    <li>
                        Sem login e sem dados seus: o servidor não guarda nada que identifique você
                        ou o aparelho.
                    </li>
                    <li>Quando a matrícula extraordinária terminar, tudo é apagado.</li>
                </ol>
                <label className="flex items-center gap-2 text-sm">
                    <input
                        type="checkbox"
                        checked={never}
                        onChange={(event) => setNever(event.target.checked)}
                    />
                    Não ver novamente
                </label>
                <DialogFooter>
                    <Button onClick={close}>Continuar</Button>
                </DialogFooter>
            </DialogContent>
        </Dialog>
    );
}

function Monitor({ state }: { state: MonitorState }) {
    const saved = useSaved();
    const queryClient = useQueryClient();
    const [tab, setTab] = useState<'alerts' | 'help'>('alerts');
    const [busy, setBusy] = useState(false);
    const [message, setMessage] = useState('');
    const [showCode, setShowCode] = useState(false);
    const [current] = useState(platform);
    const code = saved.period === state.period ? saved.code : undefined;

    // Cadastro de uma matrícula anterior não vale nesta.
    useEffect(() => {
        const value = savedMonitor.getSnapshot();
        if (value.code && value.period !== state.period) void forgetMonitor();
    }, [state.period]);

    const alert = useQuery({
        queryKey: ['seat-monitor', 'alert', code],
        queryFn: async () => {
            try {
                return await request<Alert>('/alerts/me', { code });
            } catch (error) {
                // O servidor não tem mais este aviso: o que ficou no aparelho também sai.
                if (error instanceof MonitorError && error.status === 404) {
                    await forgetMonitor();
                    setMessage('Este aviso não existe mais no servidor. Cadastre de novo.');
                }
                throw error;
            }
        },
        enabled: Boolean(code),
        refetchInterval: 60_000,
        retry: false
    });

    const targets: Target[] = code ? (alert.data?.targets ?? []) : (saved.draft ?? []);

    const run = async (action: () => Promise<void>) => {
        setBusy(true);
        setMessage('');
        try {
            await action();
        } catch (error) {
            setMessage(error instanceof Error ? error.message : 'Não foi possível concluir.');
        } finally {
            setBusy(false);
        }
    };

    const send = async (body: unknown) => {
        const data = await request<Alert>('/alerts/me', { method: 'PATCH', code, body });
        queryClient.setQueryData(['seat-monitor', 'alert', code], data);
    };

    const change = (next: Target[]) => {
        if (next.length > state.max_targets) {
            setMessage(`Você pode acompanhar até ${state.max_targets} turmas.`);
            return;
        }
        setMessage('');
        if (!code) savedMonitor.set({ ...savedMonitor.getSnapshot(), draft: next });
        else
            void run(() =>
                send({
                    targets: next.map((t) => ({
                        code: t.code,
                        number: t.number,
                        enabled: t.enabled
                    }))
                })
            );
    };

    const add = (items: Target[]) => {
        const known = new Set(targets.map(keyOf));
        change([...targets, ...items.filter((item) => !known.has(keyOf(item)))]);
    };

    const activate = () =>
        run(async () => {
            if (!state.keys) throw new Error('O envio de avisos está indisponível agora.');
            const ticket = await createTicket(state.keys);
            const fresh = newKey();
            await request<Alert>('/alerts', {
                method: 'POST',
                code: fresh,
                body: {
                    ticket,
                    targets: targets.map((t) => ({
                        code: t.code,
                        number: t.number,
                        enabled: t.enabled
                    }))
                }
            });
            savedMonitor.set({
                hideIntro: savedMonitor.getSnapshot().hideIntro,
                code: fresh,
                period: state.period!
            });
            setShowCode(true);
        });

    const restore = (typed: string) =>
        run(async () => {
            const value = typed.trim().toLowerCase();
            if (!validAuthor(value)) throw new Error('O código tem 64 letras e números.');
            if (!state.keys) throw new Error('O envio de avisos está indisponível agora.');
            await request<Alert>('/alerts/me', { code: value });
            const ticket = await createTicket(state.keys);
            await request<Alert>('/alerts/me', { method: 'PATCH', code: value, body: { ticket } });
            savedMonitor.set({
                hideIntro: savedMonitor.getSnapshot().hideIntro,
                code: value,
                period: state.period!
            });
            setMessage('Avisos religados neste aparelho.');
        });

    const test = () =>
        run(async () => {
            const { status } = await request<{ status: string }>('/alerts/me/test', {
                method: 'POST',
                code
            });
            setMessage(
                status === 'sent'
                    ? 'Teste enviado. Se não aparecer em um minuto, veja o passo a passo abaixo.'
                    : 'O teste não pôde ser entregue. Desative e ative as notificações de novo.'
            );
        });

    const remove = () =>
        run(async () => {
            if (!window.confirm('Apagar o seu aviso e as turmas acompanhadas?')) return;
            await request('/alerts/me', { method: 'DELETE', code });
            await forgetMonitor();
            setMessage('Aviso apagado.');
        });

    const needsInstall = current === 'ios' && !installed();
    const supported = typeof window !== 'undefined' && pushSupported();

    return (
        <div className="flex flex-col gap-4 pb-8">
            <Intro state={state} />
            <div className="px-1">
                <h1 className="text-xl font-semibold tracking-tight">
                    Monitor de vagas — extraordinária
                </h1>
                <p className="text-sm text-muted-foreground">
                    {state.testing
                        ? 'Modo de teste: as vagas são simuladas.'
                        : `Matrícula extraordinária até ${when(state.ends_at!)}.`}
                    {state.last_check && ` Última leitura: ${when(state.last_check)}.`}
                </p>
            </div>

            <div role="tablist" className="grid grid-cols-2 gap-1 rounded-lg bg-muted p-1">
                {(
                    [
                        ['alerts', 'Meus avisos'],
                        ['help', 'Como funciona']
                    ] as const
                ).map(([key, label]) => (
                    <button
                        key={key}
                        type="button"
                        role="tab"
                        aria-selected={tab === key}
                        onClick={() => setTab(key)}
                        className="rounded-md py-1.5 text-sm font-medium aria-selected:bg-background aria-selected:shadow-sm"
                    >
                        {label}
                    </button>
                ))}
            </div>

            {message && (
                <output className="block rounded-lg border border-border bg-card p-3 text-sm">
                    {message}
                </output>
            )}

            {tab === 'help' ? (
                <HowItWorks state={state} current={current} />
            ) : (
                <>
                    {targets.length > 0 && (
                        <Targets targets={targets} busy={busy} onChange={change} />
                    )}

                    {code ? (
                        <section className="flex flex-col gap-2 rounded-lg border border-border bg-card p-3">
                            <p className="flex items-center gap-2 text-sm font-medium">
                                <BellRing className="size-4" aria-hidden="true" />
                                {alert.data?.paused
                                    ? 'Avisos pausados'
                                    : 'Avisos ativos neste aparelho'}
                            </p>
                            <div className="flex flex-wrap gap-2">
                                <Button size="sm" disabled={busy} onClick={test}>
                                    Enviar um teste
                                </Button>
                                <Button
                                    size="sm"
                                    variant="outline"
                                    disabled={busy}
                                    onClick={() =>
                                        void run(() => send({ paused: !alert.data?.paused }))
                                    }
                                >
                                    {alert.data?.paused ? 'Retomar' : 'Pausar tudo'}
                                </Button>
                                <Button
                                    size="sm"
                                    variant="outline"
                                    onClick={() => setShowCode(true)}
                                >
                                    Ver meu código
                                </Button>
                                <Button size="sm" variant="ghost" disabled={busy} onClick={remove}>
                                    Apagar meu aviso
                                </Button>
                            </div>
                        </section>
                    ) : (
                        <section className="flex flex-col gap-2 rounded-lg border border-border bg-card p-3">
                            {!state.registrations ? (
                                <p className="text-sm">{state.closed_message}</p>
                            ) : needsInstall || !supported ? (
                                <p className="text-sm">
                                    {needsInstall
                                        ? 'No iPhone, adicione o Followw à tela de início antes de ativar.'
                                        : 'Este navegador não oferece notificações. Use Chrome, Edge, Firefox ou Safari atualizados.'}
                                </p>
                            ) : (
                                <>
                                    <p className="text-sm text-muted-foreground">
                                        {targets.length
                                            ? 'Turmas escolhidas. Falta ativar as notificações.'
                                            : 'Escolha ao menos uma turma para ativar as notificações.'}
                                    </p>
                                    <Button disabled={busy || !targets.length} onClick={activate}>
                                        Ativar notificações
                                    </Button>
                                </>
                            )}
                            <Restore busy={busy} onRestore={restore} />
                        </section>
                    )}

                    <FindClasses state={state} targets={targets} busy={busy} onAdd={add} />
                    <PlatformGuides current={current} />
                </>
            )}

            <CodeDialog code={code} open={showCode} onClose={() => setShowCode(false)} />
        </div>
    );
}

function Targets({
    targets,
    busy,
    onChange
}: {
    targets: Target[];
    busy: boolean;
    onChange: (next: Target[]) => void;
}) {
    return (
        <ul className="flex flex-col gap-2" aria-label="Turmas acompanhadas">
            {targets.map((target) => {
                const label = `${target.code} ${target.number ? `turma ${target.number}` : '(qualquer turma)'}`;
                const open = target.seats?.filter((seat) => seat.open) ?? [];
                return (
                    <li
                        key={keyOf(target)}
                        className="flex items-center gap-3 rounded-lg border border-border bg-card p-3"
                    >
                        <div className="min-w-0 flex-1">
                            <p className="truncate text-sm font-medium">{target.name}</p>
                            <p className="text-xs text-muted-foreground">
                                {label}
                                {target.seats?.length
                                    ? open.length
                                        ? ' · com vaga na última leitura'
                                        : ' · lotada na última leitura'
                                    : ''}
                            </p>
                        </div>
                        <button
                            type="button"
                            role="switch"
                            aria-checked={target.enabled}
                            aria-label={`Avisar sobre ${label}`}
                            disabled={busy}
                            onClick={() =>
                                onChange(
                                    targets.map((item) =>
                                        keyOf(item) === keyOf(target)
                                            ? { ...item, enabled: !item.enabled }
                                            : item
                                    )
                                )
                            }
                            className="group relative h-6 w-11 shrink-0 rounded-full bg-muted-foreground/40 transition-colors aria-checked:bg-primary"
                        >
                            <span className="absolute top-0.5 left-0.5 size-5 rounded-full bg-background shadow transition-transform group-aria-checked:translate-x-5" />
                        </button>
                        <Button
                            size="icon"
                            variant="ghost"
                            disabled={busy}
                            aria-label={`Remover ${label}`}
                            onClick={() =>
                                onChange(targets.filter((item) => keyOf(item) !== keyOf(target)))
                            }
                        >
                            <Trash2 className="size-4" aria-hidden="true" />
                        </Button>
                    </li>
                );
            })}
        </ul>
    );
}

function FindClasses({
    state,
    targets,
    busy,
    onAdd
}: {
    state: MonitorState;
    targets: Target[];
    busy: boolean;
    onAdd: (items: Target[]) => void;
}) {
    const { data: user } = useSuspenseQuery(meQueryOptions);
    const [query, setQuery] = useState('');
    const [note, setNote] = useState('');
    const text = useDebounced(query.trim());
    const course = user?.course?.id;
    const chosen = new Set(targets.map(keyOf));
    const results = useQuery({
        queryKey: ['seat-monitor', 'search', text, course, state.semester],
        queryFn: () =>
            request<SearchSubject[]>(
                `/search?${new URLSearchParams({ q: text, ...(course ? { course: String(course) } : {}) })}`
            ),
        enabled: text.length >= 2 || (!text && Boolean(course))
    });

    const importPlan = async () => {
        const planned = schedulePlans
            .getSnapshot()
            .plans.flatMap((plan) => plan.items)
            .filter((item) => item.semester === state.semester);
        if (!planned.length) {
            setNote(`O simulador não tem turmas de ${state.semester}.`);
            return;
        }
        const items = new Map(
            planned.map((item) => [
                `${item.code}|${item.number}`,
                { code: item.code, number: item.number, name: item.name, enabled: true }
            ])
        );
        setNote('');
        onAdd([...items.values()]);
    };

    return (
        <section className="flex flex-col gap-2">
            <h2 className="px-1 text-sm font-semibold">Adicionar turmas de {state.semester}</h2>
            <Button variant="outline" disabled={busy} onClick={() => void importPlan()}>
                <CalendarRange className="size-4" aria-hidden="true" />
                Puxar do simulador de grade
            </Button>
            {note && <p className="px-1 text-sm text-muted-foreground">{note}</p>}
            <div className="relative">
                <Search
                    className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground"
                    aria-hidden="true"
                />
                <Input
                    className="pl-9"
                    value={query}
                    maxLength={60}
                    onChange={(event) => setQuery(event.target.value)}
                    placeholder="Nome, código e turma (ex.: cálculo 1 ou MAT0025 3)"
                    aria-label="Buscar turma por nome, código ou número"
                />
            </div>
            {!text && course && results.data?.length ? (
                <p className="px-1 text-xs text-muted-foreground">Matérias do seu curso</p>
            ) : null}
            {results.isError && <p className="text-sm">A busca falhou. Tente de novo.</p>}
            {text.length >= 2 && results.data?.length === 0 && (
                <p className="px-1 text-sm text-muted-foreground">
                    Nenhuma turma encontrada em {state.semester}.
                </p>
            )}
            <ul className="flex flex-col gap-2">
                {results.data?.map((subject) => (
                    <li key={subject.code} className="rounded-lg border border-border bg-card p-3">
                        <details>
                            <summary className="cursor-pointer text-sm font-medium">
                                {subject.name}{' '}
                                <span className="font-normal text-muted-foreground">
                                    {subject.code} · {subject.classes.length} turma(s)
                                    {subject.in_course && ' · do seu curso'}
                                </span>
                            </summary>
                            <ul className="mt-2 flex flex-col gap-1">
                                {[
                                    { number: '', schedule: null, vacancies: null, occupied: null },
                                    ...subject.classes
                                ].map((item) => {
                                    const added = chosen.has(`${subject.code}|${item.number}`);
                                    return (
                                        <li
                                            key={item.number}
                                            className="flex items-center justify-between gap-2 text-sm"
                                        >
                                            <span>
                                                {item.number
                                                    ? `Turma ${item.number}`
                                                    : 'Qualquer turma'}
                                                <span className="text-muted-foreground">
                                                    {item.schedule && ` · ${item.schedule}`}
                                                    {item.vacancies != null &&
                                                        item.occupied != null &&
                                                        ` · ${item.occupied}/${item.vacancies}`}
                                                </span>
                                            </span>
                                            <Button
                                                size="sm"
                                                variant="outline"
                                                disabled={busy || added}
                                                onClick={() =>
                                                    onAdd([
                                                        {
                                                            code: subject.code,
                                                            name: subject.name,
                                                            number: item.number,
                                                            enabled: true
                                                        }
                                                    ])
                                                }
                                            >
                                                {added ? 'Adicionada' : 'Acompanhar'}
                                            </Button>
                                        </li>
                                    );
                                })}
                            </ul>
                        </details>
                    </li>
                ))}
            </ul>
        </section>
    );
}

function Restore({ busy, onRestore }: { busy: boolean; onRestore: (code: string) => void }) {
    const [typed, setTyped] = useState('');
    return (
        <details className="text-sm">
            <summary className="cursor-pointer text-muted-foreground">Já tenho um código</summary>
            <form
                className="mt-2 flex gap-2"
                onSubmit={(event) => {
                    event.preventDefault();
                    onRestore(typed);
                }}
            >
                <Input
                    value={typed}
                    onChange={(event) => setTyped(event.target.value)}
                    aria-label="Código do aviso"
                    autoComplete="off"
                />
                <Button type="submit" variant="outline" disabled={busy || !typed}>
                    Religar
                </Button>
            </form>
        </details>
    );
}

function CodeDialog({
    code,
    open,
    onClose
}: {
    code?: string;
    open: boolean;
    onClose: () => void;
}) {
    const [copied, setCopied] = useState(false);
    return (
        <Dialog open={open && Boolean(code)} onOpenChange={(value) => !value && onClose()}>
            <DialogContent>
                <DialogHeader>
                    <DialogTitle>Guarde o seu código</DialogTitle>
                    <DialogDescription>Este código liga o seu aviso ao servidor.</DialogDescription>
                </DialogHeader>
                <code className="block rounded-lg bg-muted p-3 text-sm break-all select-all">
                    {code}
                </code>
                <p className="text-sm">
                    Se você limpar os dados do navegador ou formatar o aparelho, o Followw não
                    consegue recuperar este código: você vai precisar cadastrar de novo, e as
                    notificações deixam de chegar. Ele é apagado no fim da matrícula extraordinária.
                </p>
                <DialogFooter>
                    <Button
                        variant="outline"
                        onClick={() => {
                            void navigator.clipboard?.writeText(code!).then(() => setCopied(true));
                        }}
                    >
                        {copied ? 'Copiado' : 'Copiar código'}
                    </Button>
                    <Button onClick={onClose}>Guardei o código</Button>
                </DialogFooter>
            </DialogContent>
        </Dialog>
    );
}
