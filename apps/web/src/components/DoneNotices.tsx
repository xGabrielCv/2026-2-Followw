import { useEffect } from 'react';

import { toast } from '#/components/ui/toast';
import { onDone } from '#/lib/done-notice';
import { useAppConfig } from '#/queries/app-config';

/** Confirma na tela (e para o leitor de tela) o que foi publicado, alterado ou apagado. */
export function DoneNotices() {
    const { doneNotice } = useAppConfig();
    useEffect(
        () =>
            doneNotice ? onDone((notice) => toast.add({ type: 'success', ...notice })) : undefined,
        [doneNotice]
    );
    return null;
}
