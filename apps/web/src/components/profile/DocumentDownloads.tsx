import { ClipboardList, Download, Eye, FileCheck, GraduationCap, IdCard } from 'lucide-react';
import { useState } from 'react';

import { PrintPreview } from '#/components/PrintPreview';
import { Button } from '#/components/ui/button';
import { Spinner } from '#/components/ui/spinner';
import { saveFile } from '#/lib/download';
import { useOnline } from '#/lib/online';
import { cn } from '#/lib/shadcn';
import {
    documentRefusal,
    getDocumentDownload,
    studentDocuments,
    type DocumentFile,
    type StudentDocument
} from '#/queries/documents';

const documents = [
    { document: 'student-card', icon: IdCard },
    { document: 'transcript', icon: GraduationCap },
    { document: 'enrollment-certificate', icon: FileCheck },
    { document: 'grades', icon: ClipboardList }
] satisfies { document: StudentDocument; icon: typeof IdCard }[];

export function DocumentDownloads() {
    const [pending, setPending] = useState<StudentDocument | null>(null);
    const [failure, setFailure] = useState<{ document: StudentDocument; message: string } | null>(
        null
    );
    // o documento aberto vive só na memória desta tela e some ao fechar
    const [preview, setPreview] = useState<DocumentFile | null>(null);
    const online = useOnline();

    async function handleDownload(document: StudentDocument) {
        setPending(document);
        setFailure(null);
        try {
            const file = await getDocumentDownload(document);
            if (file.filename) saveFile(file.blob, file.filename);
            else setPreview(file);
        } catch (error) {
            setFailure({
                document,
                message:
                    documentRefusal(error) ?? 'Não foi possível obter o documento. Tente novamente.'
            });
        } finally {
            setPending(null);
        }
    }

    return (
        <>
            {documents.map(({ document, icon: Icon }) => {
                const info = studentDocuments[document];
                const { label } = info;
                const downloads = 'filename' in info;
                const Action = downloads ? Download : Eye;
                const isPending = pending === document;
                const message = failure?.document === document ? failure.message : null;
                return (
                    <div
                        key={document}
                        className="-mx-3 flex min-h-12 items-center gap-3 px-3 py-2.5"
                    >
                        <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary">
                            <Icon className="size-4" aria-hidden="true" />
                        </span>
                        <span className="min-w-0 flex-1">
                            <span className="block">{label}</span>
                            <span
                                role={message ? 'alert' : undefined}
                                className={cn(
                                    'block text-xs',
                                    message ? 'text-destructive' : 'text-muted-foreground'
                                )}
                                aria-live="polite"
                            >
                                {isPending ? 'Processando documento...' : message}
                            </span>
                        </span>
                        <Button
                            type="button"
                            size="icon-sm"
                            variant="ghost"
                            disabled={!online || pending !== null}
                            aria-label={`${downloads ? 'Baixar' : 'Abrir'} ${label.toLowerCase()}`}
                            aria-busy={isPending}
                            onClick={() => handleDownload(document)}
                        >
                            {isPending ? (
                                <Spinner aria-label="Preparando documento" />
                            ) : (
                                <Action aria-hidden="true" className="text-muted-foreground" />
                            )}
                        </Button>
                    </div>
                );
            })}
            {preview && (
                <PrintPreview
                    file={preview.blob}
                    title={preview.title}
                    onClose={() => setPreview(null)}
                />
            )}
            {!online && (
                <output className="block py-2 text-xs text-muted-foreground">
                    Conecte-se à internet para obter os documentos.
                </output>
            )}
        </>
    );
}
