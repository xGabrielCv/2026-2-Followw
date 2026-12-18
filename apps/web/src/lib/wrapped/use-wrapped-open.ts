import { listSemesters } from '#/calendar';
import { nowInBrasilia } from '#/lib/schedule';
import { configuredPeriod } from '#/lib/wrapped/period';
import { wrappedIsOpen } from '#/lib/wrapped/window';
import { useAppConfig } from '#/queries/app-config';

/** O Wrapped do período configurado no painel está dentro da janela de abertura e fechamento. */
export function useWrappedOpen() {
    const { wrapped, wrappedPeriod, wrappedOpens, wrappedCloses, calendar } = useAppConfig();
    if (!wrapped) return false;
    return wrappedIsOpen({
        opens: wrappedOpens,
        closes: wrappedCloses,
        period: configuredPeriod(wrappedPeriod),
        semesters: listSemesters(calendar),
        today: nowInBrasilia().date
    });
}
