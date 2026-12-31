import { useIsRestoring, useQueryClient } from '@tanstack/react-query';
import { FileDown } from 'lucide-react';
import { useState } from 'react';

import { Button } from '#/components/ui/button';
import { buildDeviceExport, deviceExportFilename } from '#/lib/device-export';
import { saveFile } from '#/lib/download';

/** Baixa uma cópia legível do que o Followw tem sobre o aluno (tudo neste aparelho). */
export function DataExportSetting({ registration }: { registration: string }) {
    const client = useQueryClient();
    const restoring = useIsRestoring();
    const [message, setMessage] = useState<{ error: boolean; text: string } | null>(null);

    const download = () => {
        try {
            const data = buildDeviceExport(client, registration);
            saveFile(
                new Blob([JSON.stringify(data, null, 2)], {
                    type: 'application/json;charset=utf-8'
                }),
                deviceExportFilename()
            );
            setMessage({
                error: false,
                text: 'Arquivo baixado. Ele tem dados pessoais em texto aberto: guarde com cuidado.'
            });
        } catch {
            setMessage({ error: true, text: 'Não foi possível gerar o arquivo. Tente novamente.' });
        }
    };

    return (
        <>
            <Button
                variant="ghost"
                disabled={restoring}
                onClick={download}
                className="-mx-3 h-auto min-h-12 max-w-none justify-start gap-3 rounded-none px-3 py-2.5"
            >
                <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-info/10 text-info">
                    <FileDown className="size-4" aria-hidden="true" />
                </span>
                <span className="min-w-0 flex-1 text-left">
                    <span className="block">Exportar meus dados</span>
                    <span className="block text-xs whitespace-normal text-muted-foreground">
                        Uma cópia do que está neste aparelho, sem passar pelo servidor
                    </span>
                </span>
            </Button>
            {message && (
                <p
                    role={message.error ? 'alert' : 'status'}
                    className={
                        message.error ? 'text-xs text-destructive' : 'text-xs text-muted-foreground'
                    }
                >
                    {message.text}
                </p>
            )}
        </>
    );
}
