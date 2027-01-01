import { useState } from 'react';

import { ListCard } from '#/components/ListCard';
import { AccountRow } from '#/components/profile/AccountSection';
import { AccountWindow } from '#/components/profile/AccountWindow';
import { SettingTone } from '#/components/profile/SettingRow';
import { useAccountGroups } from '#/components/profile/use-account-groups';
import { ACCOUNT_TONES } from '#/lib/account-menu';

/** Quem não entrou não tem Perfil: tema, visualização e tamanho da tela ficam no Mais. */
export function DeviceSettings() {
    const groups = useAccountGroups({ signedIn: false });
    const [open, setOpen] = useState(false);
    const [last, setLast] = useState<string>();
    const shown = groups.find((group) => group.key === last);
    if (groups.length === 0) return null;
    return (
        <ListCard>
            {groups.map((group) => (
                <SettingTone key={group.key} value={ACCOUNT_TONES[group.color]}>
                    <div className="-mx-3">
                        <AccountRow
                            group={group}
                            onOpen={() => {
                                setLast(group.key);
                                setOpen(true);
                            }}
                        />
                    </div>
                </SettingTone>
            ))}
            {shown && <AccountWindow group={shown} open={open} onClose={() => setOpen(false)} />}
        </ListCard>
    );
}
