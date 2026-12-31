import { useQuery, useQueryClient } from '@tanstack/react-query';
import { createFileRoute, useNavigate, useRouterState } from '@tanstack/react-router';
import {
    BellRing,
    CalendarClock,
    ChevronDown,
    ChevronLeft,
    EyeOff,
    KeyRound,
    ListChecks,
    Plus,
    Smartphone,
    Trash2
} from 'lucide-react';
import { useEffect, useState, useSyncExternalStore } from 'react';

import { ErrorCard, ErrorState, StaleDataNotice } from '#/components/ErrorState';
import { BackHeader } from '#/components/HeaderBar';
import { LoadingText } from '#/components/LoadingText';
import { AddClasses } from '#/components/seat-monitor/AddClasses';
import { HowItWorks, PlatformGuide, SectionTitle } from '#/components/seat-monitor/Explanations';
import {
    AlertDialog,
    AlertDialogAction,
    AlertDialogCancel,
    AlertDialogContent,
    AlertDialogDescription,
    AlertDialogFooter,
    AlertDialogHeader,
    AlertDialogTitle
} from '#/components/ui/alert-dialog';
import { Button, buttonVariants } from '#/components/ui/button';
import { Card } from '#/components/ui/card';
import { Checkbox } from '#/components/ui/checkbox';
import {
    Dialog,
    DialogContent,
    DialogDescription,
    DialogFooter,
    DialogHeader,
    DialogTitle
} from '#/components/ui/dialog';
import { Input } from '#/components/ui/input';
import { validAuthor } from '#/lib/author';
import {
    MonitorError,
    SIGAA_URL,
    boxKey,
    classId,
    eraseMonitor,
    forgetMonitor,
    hasWorker,
    newCode,
    openVault,
    permission,
    platform,
    receivedNotices,
    request,
    saveVault,
    savedMonitor,
    sendTest,
    type MonitorState,
    type Seats,
    type Watched,
    unwatch,
    vaultKey,
    watch
} from '#/lib/seat-monitor';
import { cn } from '#/lib/shadcn';
import { meQueryOptions } from '#/queries/me';

const TITLE = 'Monitor de vagas (Extraordinária)';

export const Route = createFileRoute('/_app/monitor-de-vagas')({
    head: () => ({ meta: [{ title: `${TITLE} | Followw` }] }),
    staticData: { header: () => <BackHeader to="/mais" title="Monitor de vagas" /> },
    errorComponent: ErrorState,
    component: SeatMonitorPage
});

const day = (iso: string) => new Date(iso).toLocaleDateString('pt-BR', { dateStyle: 'short' });
// o fim é a meia-noite seguinte ao último dia
const lastDay = (iso: string) => day(new Date(Date.parse(iso) - 1000).toISOString());

function useSaved() {
    return useSyncExternalStore(
        savedMonitor.subscribe,
        savedMonitor.getSnapshot,
        savedMonitor.getServerSnapshot
    );
}

function update(patch: Partial<ReturnType<typeof savedMonitor.getSnapshot>>) {
    savedMonitor.set({ ...savedMonitor.getSnapshot(), ...patch });
}

function SeatMonitorPage() {
    // o que o painel muda precisa aparecer logo, inclusive ao voltar para o app
    const state = useQuery({
        queryKey: ['seat-monitor', 'state'],
        queryFn: () => request<MonitorState>(''),
        staleTime: 0,
        refetchInterval: 10_000,
        refetchOnMount: 'always',
        refetchOnWindowFocus: 'always'
    });
    const preview = useRouterState({
        select: (router) => new URLSearchParams(router.location.searchStr).has('previa')
    });
    const { data: user } = useQuery(meQueryOptions);
    const open = Boolean(state.data?.open && state.data.visible);
    const needsLogin = !preview && open && state.data!.require_login && user === null;
    const navigate = useNavigate();
    useEffect(() => {
        if (needsLogin) void navigate({ to: '/login', replace: true });
    }, [needsLogin, navigate]);
    // com o estado já carregado, uma consulta que falha não desmonta a tela: filtros e diálogos ficam
    if (state.isLoadingError)
        return (
            <ErrorCard
                message="Não foi possível abrir o monitor agora."
                onRetry={() => void state.refetch()}
            />
        );
    if (!state.data || (state.data.require_login && user === undefined) || needsLogin)
        return <LoadingText className="justify-center">Carregando...</LoadingText>;
    if (preview) return <Closed state={state.data} preview />;
    if (!open) return <Closed state={state.data} />;
    return (
        <>
            {state.isError && <StaleDataNotice subject="o monitor" className="mb-3" />}
            <Monitor state={state.data} />
        </>
    );
}

function Closed({ state, preview = false }: { state: MonitorState; preview?: boolean }) {
    const navigate = useNavigate();
    const leave = () => void navigate({ to: preview ? '/monitor-de-vagas' : '/mais' });
    const [openedAt] = useState(() => Date.now());
    const { starts_at, ends_at, semester } = state.next;
    const next = starts_at && (!ends_at || Date.parse(ends_at) > openedAt);

    // A matrícula acabou: o que ficou neste aparelho também sai. Desligado só por um tempo,
    // o período é o mesmo e o cadastro espera.
    useEffect(() => {
        const value = savedMonitor.getSnapshot();
        if (!preview && value.period && value.period !== state.period) void forgetMonitor();
    }, [state.period, preview]);

    return (
        <Dialog open onOpenChange={(open) => !open && leave()}>
            <DialogContent>
                <DialogHeader>
                    <span className="mx-auto flex size-12 items-center justify-center rounded-2xl bg-info/10 text-info">
                        <CalendarClock className="size-6" aria-hidden="true" />
                    </span>
                    <DialogTitle className="text-center">{state.popup_title}</DialogTitle>
                    <DialogDescription className="text-center">
                        {state.popup_text}
                    </DialogDescription>
                </DialogHeader>
                {next ? (
                    <Card className="gap-1 bg-primary/5 p-4 text-center ring-primary/20">
                        <p className="text-xs text-muted-foreground">
                            Próximo período de matrícula extraordinária ({semester}):
                        </p>
                        <p className="text-base font-semibold">
                            {day(starts_at)}
                            {ends_at && ` a ${lastDay(ends_at)}`}
                        </p>
                    </Card>
                ) : (
                    <p className="text-center text-sm">
                        O próximo período ainda não foi divulgado.
                    </p>
                )}
                {preview && (
                    <p className="text-center text-xs text-muted-foreground">
                        Prévia do aviso: nada foi desligado.
                    </p>
                )}
                <DialogFooter>
                    <Button onClick={leave}>Continuar</Button>
                </DialogFooter>
            </DialogContent>
        </Dialog>
    );
}

/** Primeiro a explicação, depois como ligar as notificações neste aparelho. */
function Welcome({ state, onDone }: { state: MonitorState; onDone: () => void }) {
    const saved = useSaved();
    const navigate = useNavigate();
    const [picked, setPicked] = useState<'intro' | 'guide'>('intro');
    const [never, setNever] = useState(false);
    const [current] = useState(platform);
    // quem marcou "não ver novamente" vai direto ao guia, se ainda não o viu
    const step = picked === 'intro' && saved.hideIntro ? 'guide' : picked;
    if (step === 'guide' && saved.seenGuide) return null;

    const next = () => {
        if (step === 'guide') {
            update({ seenGuide: true });
            return onDone();
        }
        if (never) update({ hideIntro: true });
        if (saved.seenGuide) return onDone();
        setPicked('guide');
    };

    const points: [typeof BellRing, string, string][] = [
        [
            ListChecks,
            'Escolha as turmas',
            'Pela busca, pelas recomendadas ou puxando do simulador.'
        ],
        [
            BellRing,
            'Receba o aviso',
            `As vagas são conferidas a cada ${state.interval_minutes} min. Não fazemos a matrícula nem garantimos a vaga.`
        ],
        [EyeOff, 'Sem identificar você', 'Sem login. O servidor não sabe quem é nem junta turmas.'],
        [Trash2, 'Temporário', 'Quando a extraordinária acabar, tudo é apagado.']
    ];

    return (
        <Dialog open onOpenChange={(value) => !value && next()}>
            <DialogContent className="max-h-[90dvh] overflow-y-auto">
                {step === 'intro' ? (
                    <>
                        <DialogHeader>
                            <DialogTitle>{TITLE}</DialogTitle>
                            <DialogDescription>
                                Um aviso no seu aparelho quando abrir vaga em turma lotada.
                            </DialogDescription>
                        </DialogHeader>
                        <ul className="flex flex-col divide-y divide-border rounded-2xl bg-muted/40 px-3">
                            {points.map(([Icon, what, how]) => (
                                <li key={what} className="flex gap-3 py-3">
                                    <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary">
                                        <Icon className="size-4" aria-hidden="true" />
                                    </span>
                                    <span>
                                        <span className="block text-sm font-medium">{what}</span>
                                        <span className="block text-xs text-muted-foreground">
                                            {how}
                                        </span>
                                    </span>
                                </li>
                            ))}
                        </ul>
                        <div className="flex items-center gap-2 text-sm">
                            <Checkbox
                                id="monitor-hide-intro"
                                checked={never}
                                onCheckedChange={setNever}
                            />
                            <label htmlFor="monitor-hide-intro" className="cursor-pointer">
                                Não ver novamente
                            </label>
                        </div>
                        <DialogFooter>
                            <Button variant="ghost" onClick={() => void navigate({ to: '/' })}>
                                Não aceito
                            </Button>
                            <Button onClick={next}>Continuar</Button>
                        </DialogFooter>
                    </>
                ) : (
                    <>
                        <DialogHeader>
                            <DialogTitle>Ative as notificações</DialogTitle>
                            <DialogDescription>Qual é o seu aparelho?</DialogDescription>
                        </DialogHeader>
                        <PlatformGuide current={current} keys={state.keys} />
                        <DialogFooter>
                            <Button onClick={next}>Pronto, escolher turmas</Button>
                        </DialogFooter>
                    </>
                )}
            </DialogContent>
        </Dialog>
    );
}

function Monitor({ state }: { state: MonitorState }) {
    const saved = useSaved();
    const queryClient = useQueryClient();
    const [view, setView] = useState<'alerts' | 'add' | 'help'>('alerts');
    const [busy, setBusy] = useState(false);
    const [message, setMessage] = useState('');
    const [dialog, setDialog] = useState<'code' | 'guide' | 'erase' | null>(null);
    const [current] = useState(platform);
    // fica aqui para não reabrir ao voltar da escolha de turmas
    const [welcomed, setWelcomed] = useState(false);
    // turmas e código valem só para a matrícula (e semestre) em que foram escolhidos
    const stale = Boolean(saved.period && saved.period !== state.period);
    const code = stale ? undefined : saved.code;
    const classes = stale ? [] : (saved.classes ?? []);

    useEffect(() => {
        const value = savedMonitor.getSnapshot();
        if (value.period && value.period !== state.period) void forgetMonitor();
    }, [state.period]);

    // Cada turma é consultada com a própria chave: o servidor não as relaciona.
    const seats = useQuery({
        queryKey: ['seat-monitor', 'seats', classes.map(classId).join()],
        queryFn: async () => {
            const found: Record<string, Seats[]> = {};
            const stopped: string[] = [];
            /* oxlint-disable eslint/no-await-in-loop -- uma por vez, para não esbarrar no limite de pedidos */
            for (const item of savedMonitor.getSnapshot().classes ?? []) {
                if (!item.on) continue;
                try {
                    const data = await request<{ seats: Seats[] }>('/boxes', {
                        box: await boxKey(code!, item)
                    });
                    found[classId(item)] = data.seats;
                } catch (error) {
                    if (!(error instanceof MonitorError) || error.status !== 404) continue;
                    // Com a inscrição ainda aqui, foi o servidor que perdeu: recadastra.
                    // Sem ela, a pessoa parou pela notificação.
                    if (state.keys && (await hasWorker(classId(item)))) {
                        await watch(code!, item, state.keys);
                        await saveVault(code!, savedMonitor.getSnapshot().classes ?? []);
                        found[classId(item)] = [];
                    } else stopped.push(classId(item));
                }
            }
            /* oxlint-enable eslint/no-await-in-loop */
            if (stopped.length)
                update({
                    // oxlint-disable-next-line oxc/no-map-spread -- o estado salvo não pode ser alterado no lugar
                    classes: (savedMonitor.getSnapshot().classes ?? []).map((item) =>
                        stopped.includes(classId(item)) ? { ...item, on: false } : item
                    )
                });
            return found;
        },
        enabled: Boolean(code) && !busy,
        refetchInterval: 60_000,
        retry: false
    });

    const run = async (action: () => Promise<void>) => {
        setBusy(true);
        setMessage('');
        try {
            await action();
        } catch (error) {
            setMessage(error instanceof Error ? error.message : 'Não foi possível concluir.');
        } finally {
            setBusy(false);
            void queryClient.invalidateQueries({ queryKey: ['seat-monitor', 'seats'] });
        }
    };

    const keys = () => {
        if (!state.keys) throw new Error('O envio de avisos está indisponível agora.');
        return state.keys;
    };

    /** Liga, desliga, inclui ou tira uma turma; sem código ainda, fica só no aparelho. */
    const apply = (item: Watched, next: Watched[]) => {
        if (!code) return update({ classes: next, period: state.period! });
        void run(async () => {
            const kept = next.find((c) => classId(c) === classId(item));
            if (kept?.on) await watch(code, kept, keys());
            else await unwatch(code, item);
            update({ classes: next, period: state.period! });
            await saveVault(code, next);
        });
    };

    const toggle = (item: Watched) => {
        const known = classes.some((c) => classId(c) === classId(item));
        if (!known && classes.length >= state.max_targets)
            return setMessage(`Você pode acompanhar até ${state.max_targets} turmas.`);
        apply(
            item,
            known ? classes.filter((c) => classId(c) !== classId(item)) : [...classes, item]
        );
    };

    const activate = () =>
        run(async () => {
            const fresh = newCode();
            const vapid = keys();
            update({ period: state.period!, code: fresh });
            try {
                for (const item of classes) if (item.on) await watch(fresh, item, vapid);
                await saveVault(fresh, classes);
            } catch (error) {
                await eraseMonitor().catch(() => undefined);
                update({ classes, seenGuide: true, hideIntro: saved.hideIntro });
                throw error;
            }
            setView('alerts');
            setDialog('code');
        });

    const restore = (typed: string) =>
        run(async () => {
            const value = typed.trim().toLowerCase();
            if (!validAuthor(value)) throw new Error('O código tem 64 letras e números.');
            const vapid = keys();
            const { data } = await request<{ data: string }>('/vault', {
                vault: await vaultKey(value)
            });
            const list = await openVault(value, data);
            for (const item of list) if (item.on) await watch(value, item, vapid);
            update({ code: value, period: state.period!, classes: list });
            setMessage('Avisos religados neste aparelho.');
        });

    const test = (delay: number) =>
        run(async () => {
            await sendTest(keys(), delay);
            setMessage(
                delay
                    ? `O aviso sai em ${delay} s. Feche o navegador agora e espere.`
                    : 'Teste enviado. Se não aparecer em um minuto, abra "Como ativar" e confira o passo a passo.'
            );
        });

    const erase = () =>
        run(async () => {
            await eraseMonitor();
            setDialog(null);
            setMessage('Seus dados do monitor foram apagados.');
        });

    if (view !== 'alerts')
        return (
            <div className="flex flex-col gap-4 pb-10">
                <Button variant="ghost" className="self-start" onClick={() => setView('alerts')}>
                    <ChevronLeft aria-hidden="true" />
                    Meus avisos
                </Button>
                {view === 'help' ? (
                    <HowItWorks state={state} />
                ) : (
                    <>
                        <div className="px-1">
                            <h2 className="text-lg font-semibold">
                                Adicionar turmas de {state.semester}
                            </h2>
                            <p className="text-xs text-muted-foreground">
                                {classes.length} de {state.max_targets} escolhidas
                            </p>
                        </div>
                        {message && <Message text={message} />}
                        <AddClasses
                            semester={state.semester}
                            watched={classes}
                            max={state.max_targets}
                            onToggle={toggle}
                        />
                        {classes.length > 0 && (
                            <Button
                                className="sticky bottom-24 shadow-lg"
                                onClick={() => setView('alerts')}
                            >
                                Concluir ({classes.length})
                            </Button>
                        )}
                    </>
                )}
            </div>
        );

    const allowed = typeof window !== 'undefined' ? permission() : 'default';
    const nextCheck = state.last_check
        ? new Date(Date.parse(state.last_check) + state.interval_minutes * 60_000)
        : null;
    const on = classes.filter((item) => item.on).length;

    return (
        <div className="flex flex-col gap-5 pb-10">
            {!welcomed && <Welcome state={state} onDone={() => setWelcomed(true)} />}
            <Card className="gap-2 bg-primary/5 p-4 ring-primary/20">
                <h2 className="text-base font-semibold">{TITLE}</h2>
                <p className="text-sm text-muted-foreground">
                    Semestre <strong>{state.semester}</strong>
                    {state.testing
                        ? ' · modo de teste, com vagas simuladas'
                        : state.ends_at && ` · até ${lastDay(state.ends_at)}`}
                </p>
                <p className="text-xs text-muted-foreground">
                    Vagas conferidas a cada{' '}
                    {state.interval_minutes === 1 ? 'minuto' : `${state.interval_minutes} minutos`}
                    {state.last_check && `. Última leitura: ${clock(new Date(state.last_check))}`}
                    {nextCheck &&
                        nextCheck.getTime() > seats.dataUpdatedAt &&
                        `, próxima por volta de ${clock(nextCheck)}`}
                    .
                </p>
                <Button variant="outline" size="sm" onClick={() => setView('help')}>
                    Como funciona
                </Button>
            </Card>

            {message && <Message text={message} />}

            <section className="flex flex-col gap-2">
                <SectionTitle icon={Smartphone} tone="bg-info/10 text-info">
                    Notificações neste aparelho
                </SectionTitle>
                <Card className="gap-3 p-4">
                    <p className="flex items-center gap-2 text-sm">
                        <span
                            className={cn(
                                'size-2 rounded-full',
                                allowed === 'granted' ? 'bg-primary' : 'bg-warning'
                            )}
                            aria-hidden="true"
                        />
                        {allowed === 'granted'
                            ? 'Permitidas'
                            : allowed === 'denied'
                              ? 'Bloqueadas no navegador'
                              : allowed === 'unsupported'
                                ? 'Não disponíveis neste navegador'
                                : 'Ainda não permitidas'}
                    </p>
                    <div className="grid grid-cols-2 gap-2">
                        <Button size="sm" disabled={busy || !state.keys} onClick={() => test(0)}>
                            Enviar teste
                        </Button>
                        <Button size="sm" variant="outline" onClick={() => setDialog('guide')}>
                            Como ativar
                        </Button>
                    </div>
                    <Button
                        size="sm"
                        variant="ghost"
                        disabled={busy || !state.keys}
                        onClick={() => test(30)}
                    >
                        Testar com o navegador fechado (chega em 30 s)
                    </Button>
                </Card>
            </section>

            <section className="flex flex-col gap-2">
                <SectionTitle icon={BellRing} tone="bg-primary/10 text-primary">
                    Turmas acompanhadas
                    {classes.length > 0 && ` (${on}/${classes.length} ligadas)`}
                </SectionTitle>
                {classes.length === 0 ? (
                    <Card className="items-center gap-2 p-6 text-center">
                        <p className="text-sm font-medium">Nenhuma turma ainda</p>
                        <p className="text-xs text-muted-foreground">
                            Escolha as turmas lotadas que você quer vigiar em {state.semester}.
                        </p>
                    </Card>
                ) : (
                    <ul className="flex flex-col gap-2" aria-label="Turmas acompanhadas">
                        {classes.map((item) => (
                            <WatchedCard
                                key={classId(item)}
                                item={item}
                                seats={seats.data?.[classId(item)]}
                                busy={busy}
                                onSwitch={() =>
                                    apply(
                                        item,
                                        classes.map((c) =>
                                            classId(c) === classId(item) ? { ...c, on: !c.on } : c
                                        )
                                    )
                                }
                                onRemove={() => toggle(item)}
                            />
                        ))}
                    </ul>
                )}
                <Button variant="outline" onClick={() => setView('add')}>
                    <Plus aria-hidden="true" />
                    Adicionar turmas
                </Button>
            </section>

            {!code && (
                <Card className="gap-3 p-4">
                    {!state.registrations ? (
                        <p className="text-sm">{state.closed_message}</p>
                    ) : (
                        <>
                            <Button
                                disabled={busy || !classes.some((c) => c.on)}
                                onClick={activate}
                            >
                                <BellRing aria-hidden="true" />
                                Ativar avisos
                            </Button>
                            <p className="text-center text-xs text-muted-foreground">
                                {classes.length
                                    ? 'Você vai receber um código para guardar.'
                                    : 'Escolha ao menos uma turma primeiro.'}
                            </p>
                        </>
                    )}
                    <Restore busy={busy} onRestore={restore} />
                </Card>
            )}

            <History />

            <section className="flex flex-col gap-2">
                <SectionTitle icon={KeyRound}>Seu controle</SectionTitle>
                <Card className="gap-1 px-3 py-2">
                    {code && (
                        <Button
                            variant="ghost"
                            className="justify-start"
                            onClick={() => setDialog('code')}
                        >
                            <KeyRound aria-hidden="true" />
                            Ver meu código
                        </Button>
                    )}
                    <Button
                        variant="ghost"
                        className="justify-start text-destructive hover:bg-destructive/10 hover:text-destructive"
                        onClick={() => setDialog('erase')}
                    >
                        <Trash2 aria-hidden="true" />
                        Apagar meus dados
                    </Button>
                </Card>
            </section>

            <CodeDialog code={code} open={dialog === 'code'} onClose={() => setDialog(null)} />
            <Dialog open={dialog === 'guide'} onOpenChange={(open) => !open && setDialog(null)}>
                <DialogContent className="max-h-[90dvh] overflow-y-auto">
                    <DialogHeader>
                        <DialogTitle>Como ativar as notificações</DialogTitle>
                        <DialogDescription>Escolha o seu aparelho.</DialogDescription>
                    </DialogHeader>
                    <PlatformGuide current={current} keys={state.keys} />
                </DialogContent>
            </Dialog>
            <AlertDialog
                open={dialog === 'erase'}
                onOpenChange={(open) => !open && setDialog(null)}
            >
                <AlertDialogContent size="sm">
                    <AlertDialogHeader>
                        <AlertDialogTitle>Apagar os dados do monitor?</AlertDialogTitle>
                        <AlertDialogDescription>
                            Saem as turmas acompanhadas, o seu código, o cofre no servidor, a
                            inscrição de notificações e as preferências desta tela. É a mesma
                            limpeza do fim da extraordinária. Não dá para desfazer.
                        </AlertDialogDescription>
                    </AlertDialogHeader>
                    <AlertDialogFooter>
                        <AlertDialogCancel>Cancelar</AlertDialogCancel>
                        <AlertDialogAction variant="destructive" disabled={busy} onClick={erase}>
                            Apagar tudo
                        </AlertDialogAction>
                    </AlertDialogFooter>
                </AlertDialogContent>
            </AlertDialog>
        </div>
    );
}

const clock = (date: Date) => date.toLocaleTimeString('pt-BR', { timeStyle: 'short' });

/** Avisos que já chegaram neste aparelho; nada disso vai ao servidor. */
function History() {
    const received = useQuery({
        queryKey: ['seat-monitor', 'history'],
        queryFn: receivedNotices,
        refetchInterval: 15_000,
        refetchOnMount: 'always'
    });
    if (!received.data?.length) return null;
    return (
        <section className="flex flex-col gap-2">
            <SectionTitle icon={ListChecks}>Avisos recebidos neste aparelho</SectionTitle>
            <ul className="flex flex-col divide-y divide-border rounded-2xl bg-card px-4 ring-1 ring-foreground/8">
                {received.data.slice(0, 10).map((item) => (
                    <li key={item.at} className="py-2 text-xs">
                        <span className="block text-sm font-medium">{item.title}</span>
                        <span className="block text-muted-foreground">{item.body}</span>
                        <span className="block text-muted-foreground">
                            {new Date(item.at).toLocaleString('pt-BR', {
                                dateStyle: 'short',
                                timeStyle: 'short'
                            })}
                        </span>
                    </li>
                ))}
            </ul>
        </section>
    );
}

function Message({ text }: { text: string }) {
    return (
        <output className="block rounded-2xl bg-card p-3 text-sm ring-1 ring-primary/30">
            {text}
        </output>
    );
}

function WatchedCard({
    item,
    seats,
    busy,
    onSwitch,
    onRemove
}: {
    item: Watched;
    seats?: Seats[];
    busy: boolean;
    onSwitch: () => void;
    onRemove: () => void;
}) {
    const label = `${item.code} ${item.number ? `turma ${item.number}` : '(qualquer turma)'}`;
    const free = seats?.filter((s) => s.occupied < s.vacancies) ?? [];
    return (
        <li className="flex items-center gap-3 rounded-2xl bg-card p-3 shadow-card ring-1 ring-foreground/8">
            <div className="min-w-0 flex-1">
                <p className="line-clamp-2 text-sm font-medium">{item.name}</p>
                <p className="text-xs text-muted-foreground">{label}</p>
                {seats?.map((s) => (
                    <p key={s.number} className="text-xs text-muted-foreground">
                        Turma {s.number}: {s.occupied}/{s.vacancies} ocupadas ·{' '}
                        {clock(new Date(s.seen_at))}
                    </p>
                ))}
                <p
                    className={cn(
                        'text-xs font-medium',
                        item.on && free.length ? 'text-primary' : 'text-muted-foreground'
                    )}
                >
                    {!item.on
                        ? 'Aviso desligado'
                        : free.length
                          ? `Com vaga agora: turma ${free.map((s) => s.number).join(', ')}`
                          : seats?.length
                            ? 'Lotada na última leitura'
                            : 'Aguardando leitura'}
                </p>
                {item.on && free.length > 0 && (
                    <a
                        href={SIGAA_URL}
                        target="_blank"
                        rel="noopener noreferrer"
                        className={cn(buttonVariants({ size: 'sm' }), 'mt-1')}
                    >
                        Abrir SIGAA
                    </a>
                )}
            </div>
            <button
                type="button"
                role="switch"
                aria-checked={item.on}
                aria-label={`Avisar sobre ${label}`}
                disabled={busy}
                onClick={onSwitch}
                className="group relative h-6 w-11 shrink-0 rounded-full bg-muted-foreground/40 transition-colors aria-checked:bg-primary"
            >
                <span className="absolute top-0.5 left-0.5 size-5 rounded-full bg-background shadow transition-transform group-aria-checked:translate-x-5" />
            </button>
            <Button
                size="icon"
                variant="ghost"
                disabled={busy}
                aria-label={`Remover ${label}`}
                onClick={onRemove}
            >
                <Trash2 className="size-4" aria-hidden="true" />
            </Button>
        </li>
    );
}

function Restore({ busy, onRestore }: { busy: boolean; onRestore: (code: string) => void }) {
    const [typed, setTyped] = useState('');
    return (
        <details className="group text-sm">
            <summary className="flex cursor-pointer list-none items-center justify-center gap-1 text-muted-foreground">
                Já tenho um código
                <ChevronDown
                    className="size-4 transition-transform group-open:rotate-180"
                    aria-hidden="true"
                />
            </summary>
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
                    Se você limpar os dados do navegador ou formatar o aparelho, não dá para
                    recuperar: você vai precisar cadastrar de novo, e as notificações não chegam. O
                    código é apagado no fim da matrícula extraordinária.
                </p>
                <DialogFooter>
                    <Button
                        variant="outline"
                        onClick={() => {
                            void navigator.clipboard
                                ?.writeText(code!)
                                .then(() => setCopied(true))
                                // sem permissão, o código continua na tela para copiar à mão
                                .catch(() => {});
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
