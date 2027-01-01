import { ClipboardList, Download, Eye, FileCheck, GraduationCap, IdCard } from 'lucide-react';
import { useId, useState } from 'react';

import { PrintPreview } from '#/components/PrintPreview';
import { SETTING_ROW, SettingText } from '#/components/profile/SettingRow';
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

const ICONS: Record<StudentDocument, typeof IdCard> = {
    'student-card': IdCard,
    transcript: GraduationCap,
    'enrollment-certificate': FileCheck,
    grades: ClipboardList
};

/** Um documento por vez: o SIGAA atende um pedido de cada vez por sessão. */
export function useDocuments() {
    const [pending, setPending] = useState<StudentDocument | null>(null);
    const [failure, setFailure] = useState<{ document: StudentDocument; text: string } | null>(
        null
    );
    // o documento aberto vive só na memória desta tela e some ao fechar
    const [preview, setPreview] = useState<DocumentFile | null>(null);

    async function open(document: StudentDocument) {
        setPending(document);
        setFailure(null);
        try {
            const file = await getDocumentDownload(document);
            if (file.filename) saveFile(file.blob, file.filename);
            else setPreview(file);
        } catch (error) {
            const text =
                documentRefusal(error) ?? 'Não foi possível obter o documento. Tente novamente.';
            setFailure({ document, text });
        } finally {
            setPending(null);
        }
    }

    return { pending, failure, preview, open, close: () => setPreview(null) };
}

type Documents = ReturnType<typeof useDocuments>;

export function DocumentPreview({ documents }: { documents: Documents }) {
    if (!documents.preview) return null;
    return (
        <PrintPreview
            file={documents.preview.blob}
            title={documents.preview.title}
            onClose={documents.close}
        />
    );
}

/** A linha inteira baixa (PDF pronto) ou abre a prévia para imprimir. */
export function DocumentRow({
    document,
    documents
}: {
    document: StudentDocument;
    documents: Documents;
}) {
    const id = useId();
    const online = useOnline();
    const info = studentDocuments[document];
    const downloads = 'filename' in info;
    const Action = downloads ? Download : Eye;
    const pending = documents.pending === document;
    const failure = documents.failure?.document === document ? documents.failure.text : null;
    let text = downloads ? 'Baixa o PDF do SIGAA' : 'Abre para imprimir ou salvar em PDF';
    if (!online) text = 'Conecte-se à internet para obter o documento';
    if (pending) text = 'Preparando o documento...';
    if (failure) text = failure;
    return (
        <div className="-mx-3">
            <button
                type="button"
                className={SETTING_ROW}
                disabled={!online || documents.pending !== null}
                aria-label={`${downloads ? 'Baixar' : 'Abrir'} ${info.label.toLowerCase()}`}
                aria-describedby={id}
                aria-busy={pending}
                onClick={() => void documents.open(document)}
            >
                <SettingText
                    icon={ICONS[document]}
                    title={info.label}
                    description={
                        <span
                            id={id}
                            aria-live="polite"
                            className={cn(failure && 'text-destructive')}
                        >
                            {text}
                        </span>
                    }
                    trailing={
                        pending ? (
                            <Spinner aria-hidden="true" />
                        ) : (
                            <Action aria-hidden="true" className="size-4 text-muted-foreground" />
                        )
                    }
                />
            </button>
        </div>
    );
}
