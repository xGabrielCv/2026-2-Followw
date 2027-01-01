import { useQueryClient } from '@tanstack/react-query';
import { CalendarClock } from 'lucide-react';

import { ChoiceSetting } from '#/components/profile/ChoiceSetting';
import { SettingBlock } from '#/components/profile/SettingRow';
import {
    DPO_PRELIMINARY_DESCRIPTIONS,
    DPO_PRELIMINARY_LABELS,
    DPO_PRELIMINARY_MODES,
    saveDpoPreliminaryMode,
    useDpoPreliminaryMode
} from '#/lib/dpo-preliminary';
import { useAppConfig } from '#/queries/app-config';

const INDICATOR_QUERY_PATHS = [
    '/public/subjects/comparison',
    '/public/courses/indicators',
    '/public/courses/{course_id}/indicators'
] as const;
const TITLE = 'Prévia do Anuário DPO';

/** Mostrar ou não a edição preliminar do Anuário Estatístico da UnB. */
export function DpoPreliminarySetting() {
    const queryClient = useQueryClient();
    const { dpoPreliminaryEnabled, dpoPreliminaryDefault } = useAppConfig();
    const mode = useDpoPreliminaryMode();
    if (!dpoPreliminaryEnabled)
        return (
            <SettingBlock
                icon={CalendarClock}
                title={TITLE}
                description="A prévia está desligada por enquanto: só anos já fechados aparecem."
            />
        );
    const standard =
        dpoPreliminaryDefault === 'incluir'
            ? 'Hoje o padrão inclui a prévia do ano mais novo, com um selo.'
            : 'Hoje o padrão mostra só anos já fechados.';
    return (
        <ChoiceSetting
            icon={CalendarClock}
            title={TITLE}
            value={mode}
            options={DPO_PRELIMINARY_MODES}
            labels={DPO_PRELIMINARY_LABELS}
            description={mode === 'padrao' ? standard : DPO_PRELIMINARY_DESCRIPTIONS[mode]}
            onChange={(next) => {
                saveDpoPreliminaryMode(next);
                for (const path of INDICATOR_QUERY_PATHS)
                    void queryClient.invalidateQueries({ queryKey: ['get', path] });
            }}
        />
    );
}
