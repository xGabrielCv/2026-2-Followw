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

/** O recap está ligado, com o cartão ativo e dentro da janela do painel. */
export function useRecapCardOpen() {
    const { recap, recapConfig } = useAppConfig();
    if (!recap || !recapConfig || !recapConfig.home_card) return false;
    return recapWindow(recapConfig, nowInBrasilia().date, recapTerms()).open;
}
