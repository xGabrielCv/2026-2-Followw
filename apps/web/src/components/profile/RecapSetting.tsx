import { CalendarDays } from 'lucide-react';

import { RecapList } from '#/components/profile/RecapList';
import { SettingBlock } from '#/components/profile/SettingRow';
import { monthLabel } from '#/lib/recap/build';
import { useRecapHistory } from '#/lib/recap/use-recap';

/** O recap do mês aberto agora e os dos meses anteriores, como no Wrapped. */
export function RecapSetting() {
    const { available, current, past, loading, failed } = useRecapHistory(true);
    return (
        <SettingBlock
            icon={CalendarDays}
            title="Recap do mês"
            description={
                available ? 'Reveja os meses em que você teve aula.' : 'O resumo do mês em aberto.'
            }
        >
            <RecapList
                label="Seus recaps"
                loading={loading}
                failed={failed}
                empty="Ainda não há um mês com aulas suas para rever."
                entries={[...(current ? [current] : []), ...past].map((month) => ({
                    key: month,
                    title: monthLabel(month),
                    current: month === current,
                    link:
                        month === current
                            ? { to: '/recap' }
                            : { to: '/recap', search: { mes: month } }
                }))}
            />
        </SettingBlock>
    );
}
