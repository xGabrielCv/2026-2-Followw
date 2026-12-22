import { useQuery } from '@tanstack/react-query';
import { ArrowLeftRight } from 'lucide-react';

import { LinkChooser, linksFrom } from '#/components/auth/LinkChooser';
import { Button } from '#/components/ui/button';
import { useOnline } from '#/lib/online';
import { useAppConfig } from '#/queries/app-config';
import { linkStateQueryOptions, useSwitchLink } from '#/queries/auth';

/** Só para quem tem dois ou mais vínculos utilizáveis: volta à mesma tela de escolha. */
export function LinkSetting() {
    const { config } = useAppConfig();
    const enabled = config?.flags?.multiple_links === true;
    const { data } = useQuery({ ...linkStateQueryOptions, enabled });
    const change = useSwitchLink();
    const online = useOnline();
    if (!enabled || !data?.switchable) return null;
    const links = linksFrom(change.error);
    return (
        <div className="-mx-3">
            <Button
                type="button"
                variant="ghost"
                className="h-auto min-h-12 w-full justify-start gap-3 rounded-none px-3 py-2.5"
                disabled={change.isPending || !online}
                onClick={() => change.mutate({ body: {} })}
            >
                <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary">
                    <ArrowLeftRight className="size-4" aria-hidden="true" />
                </span>
                <span className="flex-1 text-left">
                    {change.isPending ? 'Consultando...' : 'Trocar de vínculo'}
                </span>
            </Button>
            {change.error && !links && (
                <p role="alert" className="px-3 text-xs text-destructive">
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
