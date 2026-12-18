import { WrappedCard } from '#/components/home/WrappedCard';
import { configuredPeriod } from '#/lib/wrapped/model';
import { useWrappedOpen } from '#/lib/wrapped/use-wrapped-open';
import { useAppConfig } from '#/queries/app-config';

/** Para quem ainda não entrou: o convite do Wrapped leva ao login, sem ler nada de ninguém. */
export function WrappedGuestCard() {
    const { wrappedPeriod } = useAppConfig();
    const inWindow = useWrappedOpen();
    if (!inWindow) return null;
    return <WrappedCard year={configuredPeriod(wrappedPeriod).year} loggedIn={false} />;
}
