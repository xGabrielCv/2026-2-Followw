import { MonitorSmartphone } from 'lucide-react';
import { useSyncExternalStore } from 'react';

import type { LayoutMode } from '#/lib/layout';

import { SettingBlock, SettingOptions } from '#/components/profile/SettingRow';
import { LAYOUT_LABELS, readLayoutMode, saveLayoutMode, subscribeLayoutMode } from '#/lib/layout';

const MODES: LayoutMode[] = ['auto', 'mobile', 'desktop'];

/** Força o layout de celular ou de computador, para ver como fica em outro aparelho. */
export function LayoutModeSetting() {
    // No SSR não há localStorage: renderiza o automático e o cliente corrige ao hidratar.
    const mode = useSyncExternalStore(subscribeLayoutMode, readLayoutMode, () => 'auto' as const);

    return (
        <SettingBlock
            icon={MonitorSmartphone}
            title="Visualização"
            description={
                mode === 'auto'
                    ? 'Escolhida pelo tamanho da tela.'
                    : `Layout de ${LAYOUT_LABELS[mode].toLowerCase()} neste aparelho.`
            }
        >
            <SettingOptions
                label="Visualização do aplicativo"
                value={mode}
                options={MODES}
                text={(option) => LAYOUT_LABELS[option]}
                onChange={saveLayoutMode}
            />
        </SettingBlock>
    );
}
