import { HardDriveDownload } from 'lucide-react';
import { useRef, useState } from 'react';

import type { Backup } from '#/lib/backup';

import { Disclosure } from '#/components/Disclosure';
import { SettingBlock } from '#/components/profile/SettingRow';
import { Button } from '#/components/ui/button';
import {
    BACKUP_ERRORS,
    backupSummary,
    exportBackup,
    importBackup,
    MAX_BACKUP_BYTES,
    parseBackup
} from '#/lib/backup';
import { saveFile } from '#/lib/download';
import { flushLocalStorage } from '#/lib/local-storage';

/** Exporta e importa o que fica só neste aparelho, para trocar de celular sem usar a nuvem. */
export function BackupSetting({ registration }: { registration: string }) {
    const [pending, setPending] = useState<Backup | null>(null);
    const [message, setMessage] = useState<{ error: boolean; text: string } | null>(null);
    const input = useRef<HTMLInputElement>(null);

    const download = () => {
        const backup = exportBackup(registration);
        const day = backup.exported_at.slice(0, 10);
        saveFile(
            new Blob([JSON.stringify(backup, null, 2)], { type: 'application/json' }),
            `followw-backup-${day}.json`
        );
        setPending(null);
        setMessage({ error: false, text: 'Backup baixado. Guarde o arquivo num lugar seguro.' });
    };

    const read = async (file: File | undefined) => {
        setPending(null);
        setMessage(null);
        if (!file) return;
        if (file.size > MAX_BACKUP_BYTES) {
            setMessage({ error: true, text: BACKUP_ERRORS['grande-demais'] });
            return;
        }
        const result = parseBackup(await file.text());
        if (typeof result === 'string') setMessage({ error: true, text: BACKUP_ERRORS[result] });
        else setPending(result);
    };

    return (
        <SettingBlock
            icon={HardDriveDownload}
            title="Backup das configurações"
            description="Leva para outro aparelho o que fica só neste."
        >
            <div className="grid grid-cols-2 gap-2">
                <Button variant="outline" className="min-h-10" onClick={download}>
                    Exportar
                </Button>
                <Button
                    variant="outline"
                    className="min-h-10"
                    onClick={() => input.current?.click()}
                >
                    Importar
                </Button>
            </div>
            <input
                ref={input}
                type="file"
                accept="application/json,.json"
                className="hidden"
                aria-label="Arquivo de backup"
                onChange={(event) => {
                    void read(event.target.files?.[0]);
                    event.target.value = '';
                }}
            />
            {pending && (
                <div className="flex flex-col gap-3 rounded-xl bg-warning/10 p-3 text-sm">
                    <div>
                        <p className="font-medium text-warning">
                            Importar substitui o que está neste aparelho:
                        </p>
                        <ul className="mt-1 list-disc pl-5 text-muted-foreground">
                            {backupSummary(pending).map((line) => (
                                <li key={line}>{line}</li>
                            ))}
                        </ul>
                    </div>
                    <div className="flex flex-wrap gap-2">
                        <Button
                            onClick={() => {
                                importBackup(registration, pending);
                                void flushLocalStorage();
                                setPending(null);
                                setMessage({ error: false, text: 'Backup importado.' });
                            }}
                        >
                            Importar e substituir
                        </Button>
                        <Button variant="outline" onClick={() => setPending(null)}>
                            Cancelar
                        </Button>
                    </div>
                </div>
            )}
            {message && (
                <p
                    role={message.error ? 'alert' : 'status'}
                    className={
                        message.error ? 'text-sm text-destructive' : 'text-sm text-muted-foreground'
                    }
                >
                    {message.text}
                </p>
            )}
            <Disclosure
                summary="O que vai no arquivo"
                className="rounded-none bg-transparent p-0 ring-0"
                summaryClassName="min-h-8 text-xs text-muted-foreground"
            >
                <div className="mt-1 flex flex-col gap-2 text-xs text-muted-foreground">
                    <p>
                        Vão configurações, calendário, presenças marcadas, notas anotadas e grades.
                        São informações acadêmicas pessoais em texto aberto: guarde o arquivo com
                        cuidado.
                    </p>
                    <p>
                        Não vão senhas, cookies, chaves de avaliações, segredos de autoria nem
                        credenciais de suporte, e nada passa pela nuvem. Backups antigos podem
                        conter segredos de autoria: importe só arquivos seus.
                    </p>
                </div>
            </Disclosure>
        </SettingBlock>
    );
}
