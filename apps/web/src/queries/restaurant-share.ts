import type { RestaurantSettings } from '#/lib/restaurant';
import type { RestaurantSelection } from '#/lib/restaurant-share';
import type { AppConfig } from '#/queries/app-config';
import type { DailyMenu } from '#/queries/restaurant';

// A prévia é pública: não encaminha cookies nem consulta dados da conta do RU.
async function publicApi(request: Request, path: string, query?: Record<string, string>) {
    const { clientIpHeaders } = await import('#/queries/client-ip.server');
    const { serverApiUrl } = await import('#/queries/api-origin.server');
    const url = serverApiUrl(path);
    if (query) url.search = new URLSearchParams(query).toString();
    return globalThis.fetch(url, {
        headers: clientIpHeaders(request),
        signal: AbortSignal.timeout(10_000)
    });
}

/** Horários e fechamentos definidos no painel; sem resposta, vale o padrão. */
export async function loadRestaurantSettings(
    request: Request
): Promise<RestaurantSettings | undefined> {
    try {
        const response = await publicApi(request, '/api/public/config');
        if (!response.ok) return undefined;
        const config: AppConfig = await response.json();
        return config.restaurant;
    } catch {
        return undefined;
    }
}

export async function loadSharedMenu(request: Request, selection: RestaurantSelection) {
    const response = await publicApi(request, '/api/public/restaurant', {
        campus: selection.campus,
        start_date: selection.date,
        end_date: selection.date
    });
    if (!response.ok) throw new Error('O site do RU não respondeu.');
    const menus: DailyMenu[] = await response.json();
    return menus.find(({ date }) => date === selection.date)?.[selection.meal] ?? [];
}
