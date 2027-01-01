import type { UseQueryResult } from '@tanstack/react-query';

import { useQuery, useQueryClient } from '@tanstack/react-query';
import { QrCode, RefreshCw } from 'lucide-react';
import { QRCodeSVG } from 'qrcode.react';
import { useEffect, useRef, useState } from 'react';

import type { RestaurantSettings } from '#/lib/restaurant';
import type { Day } from '#/lib/schedule';
import type { RestaurantCredentials, RestaurantStatement } from '#/queries/restaurant-account';

import { LoadingText } from '#/components/LoadingText';
import { StatementHistory } from '#/components/ru/StatementHistory';
import {
    Accordion,
    AccordionContent,
    AccordionItem,
    AccordionTrigger
} from '#/components/ui/accordion';
import { Button } from '#/components/ui/button';
import { Card, CardContent } from '#/components/ui/card';
import {
    Drawer,
    DrawerClose,
    DrawerContent,
    DrawerDescription,
    DrawerFooter,
    DrawerHeader,
    DrawerTitle,
    DrawerTrigger
} from '#/components/ui/drawer';
import { Spinner } from '#/components/ui/spinner';
import { useDesktop } from '#/lib/media';
import { useFailureMessage, useOnline } from '#/lib/online';
import { cardIsExpired, insufficientMealBalance } from '#/lib/restaurant';
import { statementLines } from '#/lib/restaurant-statement';
import { nowInBrasilia } from '#/lib/schedule';
import { cn } from '#/lib/shadcn';
import { useRestaurantSettings } from '#/lib/use-restaurant-settings';
import { documentRefusal } from '#/queries/documents';
import { refreshQuery } from '#/queries/refresh';
import {
    credentialsQueryOptions,
    statementQueryOptions,
    statementRefusal
} from '#/queries/restaurant-account';
import { useStudentCard } from '#/queries/student-card';

const currency = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' });
const dateTime = new Intl.DateTimeFormat('pt-BR', {
    timeZone: 'America/Sao_Paulo',
    dateStyle: 'short',
    timeStyle: 'short'
});
const validity = new Intl.DateTimeFormat('pt-BR', {
    timeZone: 'UTC',
    month: 'long',
    year: 'numeric'
});

export function RestaurantAccount({
    registration,
    openCard = false,
    onCardConsumed
}: {
    registration: string;
    openCard?: boolean;
    onCardConsumed?: () => void;
}) {
    const queryClient = useQueryClient();
    const settings = useRestaurantSettings();
    const statementOptions = statementQueryOptions(registration);
    const credentialsOptions = credentialsQueryOptions(registration);
    const statement = useQuery(statementOptions);
    const credentials = useStudentCard(registration);
    const [refreshing, setRefreshing] = useState(false);
    const [coolingDown, setCoolingDown] = useState(false);
    const [cardOpen, setCardOpen] = useState(false);
    const cardRequestHandled = useRef(false);
    const cooldownTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
    useEffect(() => {
        if (!openCard) {
            cardRequestHandled.current = false;
        } else if (!cardRequestHandled.current) {
            cardRequestHandled.current = true;
            setCardOpen(true);
            onCardConsumed?.();
        }
    }, [openCard, onCardConsumed]);

    useEffect(
        () => () => {
            if (cooldownTimer.current !== null) clearTimeout(cooldownTimer.current);
        },
        []
    );

    const refreshDisabled =
        coolingDown || refreshing || statement.isFetching || credentials.isFetching;
    const refresh = async (target: 'statement' | 'credentials' | 'all' = 'all') => {
        if (cooldownTimer.current !== null || refreshDisabled) return;
        cooldownTimer.current = setTimeout(() => {
            cooldownTimer.current = null;
            setCoolingDown(false);
        }, 10_000);
        setCoolingDown(true);
        setRefreshing(true);
        try {
            const pending: Promise<unknown>[] = [];
            if (target !== 'credentials') {
                pending.push(refreshQuery(queryClient, statementOptions, { retry: false }));
            }
            if (target !== 'statement') {
                pending.push(refreshQuery(queryClient, credentialsOptions, { retry: false }));
            }
            await Promise.allSettled(pending);
        } finally {
            setRefreshing(false);
        }
    };

    const cardDrawer = (
        <StudentCardDrawer
            credentials={credentials}
            open={cardOpen}
            onOpenChange={setCardOpen}
            onRetry={() => refresh('credentials')}
            retryDisabled={refreshDisabled}
        />
    );

    // o carregamento ocupa o lugar do rótulo do saldo
    const loadingStatement = statement.isPending && !statement.data;
    const statementStatus = (
        <AccountStatus
            query={statement}
            hasData={Boolean(statement.data)}
            label="o saldo e o extrato"
            failure={statementRefusal(statement.error)}
            onRetry={() => refresh('statement')}
            retryDisabled={refreshDisabled}
        />
    );

    return (
        <section className="mt-4 flex flex-col gap-3 desk:mt-0" aria-label="Minha conta">
            <div className="flex items-center justify-between px-1">
                <h2 className="text-lg font-extrabold text-foreground">Minha conta</h2>
                <Button
                    variant="ghost"
                    size="xs"
                    onClick={() => refresh()}
                    disabled={refreshDisabled}
                    className="text-primary"
                >
                    {refreshing ? (
                        <Spinner aria-hidden="true" />
                    ) : (
                        <RefreshCw className="size-4" aria-hidden="true" />
                    )}
                    {refreshing ? 'Atualizando...' : 'Atualizar'}
                </Button>
            </div>

            <Card>
                <CardContent>
                    <div
                        className={cn(
                            'flex items-center justify-between gap-2',
                            !loadingStatement && 'mb-2'
                        )}
                    >
                        {loadingStatement ? (
                            statementStatus
                        ) : (
                            <div className="flex items-center gap-2 text-xs font-semibold text-muted-foreground">
                                Saldo disponível
                            </div>
                        )}
                        {!statement.data && cardDrawer}
                    </div>
                    {statement.data && (
                        <StatementDetails
                            statement={statement.data}
                            action={cardDrawer}
                            settings={settings}
                        />
                    )}
                    {!loadingStatement && statementStatus}
                </CardContent>
            </Card>
        </section>
    );
}

function StudentCardDrawer({
    credentials,
    open,
    onOpenChange,
    onRetry,
    retryDisabled
}: {
    credentials: UseQueryResult<RestaurantCredentials>;
    open: boolean;
    onOpenChange: (open: boolean) => void;
    onRetry: () => Promise<void>;
    retryDisabled: boolean;
}) {
    return (
        <Drawer showSwipeHandle open={open} onOpenChange={onOpenChange}>
            <DrawerTrigger
                render={
                    <Button
                        variant="outline"
                        size="icon-sm"
                        className="size-10 rounded-xl"
                        aria-label="Ver QR code da carteirinha"
                        title="Ver QR code da carteirinha"
                    />
                }
            >
                <QrCode className="size-6" aria-hidden="true" />
            </DrawerTrigger>
            <DrawerContent className="mx-auto max-w-lg">
                <DrawerHeader className="md:text-center">
                    <DrawerTitle>Carteirinha estudantil</DrawerTitle>
                    <DrawerDescription>Apresente este QR code na entrada do RU.</DrawerDescription>
                </DrawerHeader>
                <div className="p-4">
                    {credentials.data && <StudentCard credentials={credentials.data} />}
                    <AccountStatus
                        query={credentials}
                        hasData={Boolean(credentials.data)}
                        label="a carteirinha"
                        failure={documentRefusal(credentials.error)}
                        showUpdatedAt={false}
                        onRetry={onRetry}
                        retryDisabled={retryDisabled}
                    />
                </div>
                <DrawerFooter>
                    <DrawerClose render={<Button variant="outline" />}>Fechar</DrawerClose>
                </DrawerFooter>
            </DrawerContent>
        </Drawer>
    );
}

export function StatementDetails({
    statement,
    action,
    settings,
    now = nowInBrasilia()
}: {
    statement: RestaurantStatement;
    action?: React.ReactNode;
    settings?: RestaurantSettings;
    now?: Day & { time: string };
}) {
    const insufficient = insufficientMealBalance(statement.balance, statement.group, now, settings);
    const desktop = useDesktop();
    const history = <StatementHistory lines={statementLines(statement)} today={now.date} />;
    return (
        <>
            <div className="flex items-center justify-between gap-3">
                <p
                    className={cn(
                        'ph-no-capture text-4xl font-extrabold text-primary tabular-nums',
                        insufficient && 'text-destructive'
                    )}
                >
                    {currency.format(Number(statement.balance))}
                </p>
                {action}
            </div>
            {insufficient && (
                <p className="mt-1 text-sm text-destructive">
                    Falta saldo para o {insufficient.meal.label.toLowerCase()} (
                    {currency.format(insufficient.price)}).
                </p>
            )}
            {desktop ? (
                <section aria-label="Extrato do RU" className="mt-4 border-t border-border pt-3">
                    <h3 className="mb-3 text-sm font-medium text-primary">Extrato do RU</h3>
                    {history}
                </section>
            ) : (
                <Accordion className="mt-4 border-t border-border pt-3">
                    <AccordionItem value="statement">
                        <AccordionTrigger className="mb-2 py-0 text-primary">
                            Extrato do RU
                        </AccordionTrigger>
                        <AccordionContent className="pb-0" keepMounted>
                            {history}
                        </AccordionContent>
                    </AccordionItem>
                </Accordion>
            )}
        </>
    );
}

export function StudentCard({
    credentials,
    date = nowInBrasilia().date
}: {
    credentials: RestaurantCredentials;
    date?: string;
}) {
    const expired = cardIsExpired(credentials.valid_until, date);
    return (
        <div className="my-4 text-center">
            {expired ? (
                <p className="text-sm font-semibold text-destructive">
                    Carteirinha vencida. Atualize para consultar uma nova carteirinha no SIGAA.
                </p>
            ) : (
                <div
                    data-theme="light"
                    className="mx-auto w-fit max-w-full overflow-hidden rounded-2xl"
                >
                    <QRCodeSVG
                        value={credentials.token}
                        size={256}
                        marginSize={3}
                        level="M"
                        fgColor="var(--foreground)"
                        bgColor="var(--background)"
                        title="QR code da carteirinha estudantil"
                        className="ph-no-capture block h-auto w-60 max-w-full"
                    />
                </div>
            )}
            <p className="mt-2 text-xs font-bold text-muted-foreground">
                Validade: {validity.format(new Date(`${credentials.valid_until}T00:00:00Z`))}
            </p>
        </div>
    );
}

function AccountStatus({
    query,
    hasData,
    label,
    failure,
    showUpdatedAt = true,
    onRetry,
    retryDisabled
}: {
    query: Pick<UseQueryResult, 'isPending' | 'isError' | 'dataUpdatedAt'>;
    hasData: boolean;
    label: string;
    failure?: string | null;
    showUpdatedAt?: boolean;
    onRetry: () => Promise<void>;
    retryDisabled: boolean;
}) {
    const online = useOnline();
    const failureMessage = useFailureMessage(
        hasData ? 'Não foi possível atualizar.' : `Não foi possível carregar ${label}.`
    );
    // offline com dado salvo já é dito pelo banner
    const showError = query.isError && (online || !hasData);

    return (
        <div className="text-xs text-muted-foreground" aria-live="polite">
            {query.isPending && !hasData && <LoadingText>Carregando {label}...</LoadingText>}
            {showError && (
                <p className="text-destructive">
                    {failure ?? failureMessage}{' '}
                    <Button
                        variant="link"
                        size="xs"
                        onClick={onRetry}
                        disabled={retryDisabled}
                        className="h-auto p-0"
                    >
                        Tentar novamente
                    </Button>
                </p>
            )}
            {showUpdatedAt && hasData && query.dataUpdatedAt > 0 && (
                <p>Atualizado em {dateTime.format(new Date(query.dataUpdatedAt))}</p>
            )}
        </div>
    );
}
