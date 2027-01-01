import type { RestaurantSettings } from '#/lib/restaurant';

import { DEFAULT_RESTAURANT } from '#/lib/restaurant';
import { useAppConfig } from '#/queries/app-config';

/** Horários, preços e dias do RU. `loaded` é o que veio pronto do servidor com a página. */
export function useRestaurantSettings(loaded?: RestaurantSettings): RestaurantSettings {
    const { config } = useAppConfig();
    return config?.restaurant ?? loaded ?? DEFAULT_RESTAURANT;
}
