import { ChevronRight, Megaphone } from 'lucide-react';
import { useId } from 'react';

import { SETTING_ROW, SettingText, settingLabel } from '#/components/profile/SettingRow';
import { whatsNewRequest } from '#/lib/whats-new';
import { useAppConfig } from '#/queries/app-config';

/** Reabre o aviso de novidades, mesmo com o pop-up desligado ou já dispensado. */
export function WhatsNewLink({ label, description }: { label: string; description: string }) {
    const id = useId();
    const { whatsNew } = useAppConfig();
    if (!whatsNew) return null;
    return (
        <button
            type="button"
            aria-haspopup="dialog"
            className={SETTING_ROW}
            onClick={() => whatsNewRequest.request()}
            {...settingLabel(id)}
        >
            <SettingText
                id={id}
                icon={Megaphone}
                title={label}
                description={
                    description ||
                    (whatsNew.version
                        ? `Versão ${whatsNew.version}: veja as atualizações`
                        : 'Veja as atualizações do Followw')
                }
                trailing={
                    <ChevronRight aria-hidden="true" className="size-4 text-muted-foreground" />
                }
            />
        </button>
    );
}
