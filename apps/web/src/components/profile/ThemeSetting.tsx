import { SunMoon } from 'lucide-react';
import { useRef, useSyncExternalStore } from 'react';

import { SettingBlock, SettingOptions } from '#/components/profile/SettingRow';
import { THEMES, THEME_LABELS, readTheme, subscribeTheme } from '#/lib/theme';
import { changeTheme } from '#/lib/theme-change';

/** As três opções à vista; o botão do cabeçalho do perfil só alterna entre elas. */
export function ThemeSetting() {
    // No SSR não há localStorage: renderiza o do sistema e o cliente corrige ao hidratar.
    const theme = useSyncExternalStore(subscribeTheme, readTheme, () => 'system' as const);
    const row = useRef<HTMLDivElement>(null);

    return (
        <SettingBlock
            icon={SunMoon}
            title="Tema"
            description={
                theme === 'system'
                    ? 'Acompanha o tema do aparelho.'
                    : `Sempre ${THEME_LABELS[theme].toLowerCase()} neste aparelho.`
            }
        >
            <div ref={row}>
                <SettingOptions
                    label="Tema do aplicativo"
                    value={theme}
                    options={THEMES}
                    text={(option) => THEME_LABELS[option]}
                    onChange={(next) => changeTheme(next, row.current)}
                />
            </div>
        </SettingBlock>
    );
}
