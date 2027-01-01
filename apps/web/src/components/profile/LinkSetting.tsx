import { useQuery } from '@tanstack/react-query';
import { ArrowLeftRight, ChevronRight } from 'lucide-react';
import { useId } from 'react';

import { LinkChooser, linksFrom } from '#/components/auth/LinkChooser';
import { SETTING_ROW, SettingText, settingLabel } from '#/components/profile/SettingRow';
import { Spinner } from '#/components/ui/spinner';
import { useOnline } from '#/lib/online';
import { useAppConfig } from '#/queries/app-config';
import { linkStateQueryOptions, useSwitchLink } from '#/queries/auth';

/** Só para quem tem dois ou mais vínculos utilizáveis, lido do cookie, sem ir ao SIGAA. */
export function useSwitchableLink(signedIn: boolean): boolean {
    const { config } = useAppConfig();
    const enabled = signedIn && config?.flags?.multiple_links === true;
    const { data } = useQuery({ ...linkStateQueryOptions, enabled });
    return enabled && data?.switchable === true;
}

/** Volta à mesma tela de escolha do login. */
export function LinkSetting() {
    const id = useId();
    const change = useSwitchLink();
    const online = useOnline();
    const links = linksFrom(change.error);
    let text = 'Escolha outro curso ou matrícula';
    if (!online) text = 'Conecte-se à internet para trocar';
    if (change.isPending) text = 'Consultando...';
    return (
        <div className="-mx-3">
            <button
                type="button"
                className={SETTING_ROW}
                disabled={change.isPending || !online}
                onClick={() => change.mutate({ body: {} })}
                {...settingLabel(id)}
            >
                <SettingText
                    id={id}
                    icon={ArrowLeftRight}
                    title="Trocar de vínculo"
                    description={text}
                    trailing={
                        change.isPending ? (
                            <Spinner aria-hidden="true" />
                        ) : (
                            <ChevronRight
                                aria-hidden="true"
                                className="size-4 text-muted-foreground"
                            />
                        )
                    }
                />
            </button>
            {change.error && !links && (
                <p role="alert" className="px-3 pb-2 text-xs text-destructive">
                    Não foi possível trocar de vínculo. Tente novamente.
                </p>
            )}
            <LinkChooser
                links={links}
                pending={change.isPending}
                onChoose={(link) => change.mutate({ body: { link } })}
                onClose={() => change.reset()}
            />
        </div>
    );
}
