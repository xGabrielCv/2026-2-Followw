import { listSemesters } from '#/calendar';
import { recapWindow, type Term } from '#/lib/recap/window';
import { nowInBrasilia } from '#/lib/schedule';
import { useAppConfig } from '#/queries/app-config';

export const recapTerms = (): Term[] =>
    listSemesters().map(({ semester, classes }) => ({
        semester,
        start: classes.start,
        end: classes.end
    }));

/** O mês do recap aberto agora pelo painel, ou `null` fora da janela. */
export function useRecapMonth(): string | null {
    const { recap, recapConfig } = useAppConfig();
    if (!recap || !recapConfig) return null;
    const { open, month } = recapWindow(recapConfig, nowInBrasilia().date, recapTerms());
    return open ? month : null;
}

/** Além de aberto, o recap tem o cartão da Início ligado. */
export function useRecapCardOpen() {
    const { recapConfig } = useAppConfig();
    const month = useRecapMonth();
    return month !== null && recapConfig?.home_card === true;
}
