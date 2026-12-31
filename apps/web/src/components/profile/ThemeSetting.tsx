import { SunMoon } from 'lucide-react';
import { useRef, useSyncExternalStore } from 'react';

import { TabFilter } from '#/components/TabFilter';
import { THEMES, THEME_LABELS, readTheme, subscribeTheme } from '#/lib/theme';
import { changeTheme } from '#/lib/theme-change';

/** As três opções à vista; o botão do cabeçalho do perfil só alterna entre elas. */
export function ThemeSetting() {
    // No SSR não há localStorage: renderiza o do sistema e o cliente corrige ao hidratar.
    const theme = useSyncExternalStore(subscribeTheme, readTheme, () => 'system' as const);
    const row = useRef<HTMLDivElement>(null);

    return (
        <div ref={row} className="-mx-3 flex flex-col gap-2 px-3 py-2.5">
            <div className="flex items-center gap-3">
                <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary">
                    <SunMoon className="size-4" aria-hidden="true" />
                </span>
                <div className="flex min-w-0 flex-col">
                    <span className="text-sm font-medium">Tema</span>
                    <span className="text-xs text-muted-foreground">
                        {theme === 'system'
                            ? 'Acompanha o tema do aparelho.'
                            : `Sempre ${THEME_LABELS[theme].toLowerCase()} neste aparelho.`}
                    </span>
                </div>
            </div>
            <TabFilter
                label="Tema do aplicativo"
                value={theme}
                options={THEMES}
                labels={THEME_LABELS}
                onChange={(next) => changeTheme(next, row.current)}
            />
        </div>
    );
}
