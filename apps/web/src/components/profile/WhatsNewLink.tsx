import { Sparkles } from 'lucide-react';

import { buttonVariants } from '#/components/ui/button';
import { cn } from '#/lib/shadcn';
import { whatsNewRequest } from '#/lib/whats-new';
import { useAppConfig } from '#/queries/app-config';

/** Reabre o aviso de novidades, mesmo com o pop-up desligado ou já dispensado. */
export function WhatsNewLink() {
    const { whatsNew } = useAppConfig();
    if (!whatsNew) return null;
    return (
        <div className="-mx-3">
            <button
                type="button"
                onClick={() => whatsNewRequest.request()}
                className={cn(
                    buttonVariants({ variant: 'ghost' }),
                    'h-auto min-h-12 w-full justify-start gap-3 rounded-none px-3 py-2.5'
                )}
            >
                <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary">
                    <Sparkles className="size-4" aria-hidden="true" />
                </span>
                <span className="min-w-0 flex-1 text-left">
                    <span className="block">O que há de novo</span>
                    <span className="block truncate text-xs text-muted-foreground">
                        {whatsNew.version
                            ? `Versão ${whatsNew.version}: veja as atualizações`
                            : 'Veja as atualizações do Followw'}
                    </span>
                </span>
            </button>
        </div>
    );
}
