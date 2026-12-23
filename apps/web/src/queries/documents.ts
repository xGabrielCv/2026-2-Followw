import { useMutation, useQueryClient } from '@tanstack/react-query';

import { saveFile } from '#/lib/download';
import { flushLocalStorage } from '#/lib/local-storage';
import { createDocumentKey, DOCUMENT_KEY_HEADER } from '#/lib/sealed-document';
import { apiClient } from '#/queries/client';
import { ApiError } from '#/queries/errors';
import { meQueryOptions } from '#/queries/me';
import { settingsStore } from '#/queries/settings';

export const studentDocuments = {
    'student-card': {
        label: 'Carteirinha estudantil',
        filename: 'carteirinha.pdf',
        type: 'application/pdf'
    },
    transcript: {
        label: 'Histórico acadêmico',
        filename: 'historico.pdf',
        type: 'application/pdf'
    },
    // sem arquivo pronto: abrem na prévia e o navegador imprime ou salva em PDF
    'enrollment-certificate': { label: 'Atestado de matrícula', type: 'text/html' },
    grades: { label: 'Minhas notas', type: 'text/html' }
} as const;

export type StudentDocument = keyof typeof studentDocuments;

export type DocumentFile = { blob: Blob; title: string; filename?: string };

/** Mensagem da API quando o SIGAA recusa emitir um documento (ex.: perfil sem foto). */
export function documentRefusal(error: unknown): string | null {
    // 422: o SIGAA recusou emitir; 503: a administração desligou o documento
    return error instanceof ApiError &&
        (error.status === 422 || error.status === 503) &&
        typeof error.detail === 'string'
        ? error.detail
        : null;
}

export async function getDocumentDownload(document: StudentDocument): Promise<DocumentFile> {
    const key = await createDocumentKey(document);
    const { data } = await apiClient.POST(`/me/${document}`, {
        parseAs: 'arrayBuffer',
        headers: { [DOCUMENT_KEY_HEADER]: key.header }
    });
    if (!data) throw new Error('O documento recebido está vazio.');
    const content = await key.open(data);
    if (content.byteLength === 0) throw new Error('O documento recebido está vazio.');
    const info = studentDocuments[document];
    return {
        blob: new Blob([content], { type: info.type }),
        title: info.label,
        filename: 'filename' in info ? info.filename : undefined
    };
}

export function useDownloadDocument() {
    return useMutation({
        mutationKey: ['download-document'],
        gcTime: 0,
        retry: false,
        mutationFn: async (document: StudentDocument) => {
            const { blob, filename } = await getDocumentDownload(document);
            if (filename) saveFile(blob, filename);
        }
    });
}

/** Recolhe só os códigos aproveitados e salva na conta cifrada deste aparelho. */
export function useImportTranscriptSubjects() {
    const client = useQueryClient();
    return useMutation({
        retry: false,
        gcTime: 0,
        mutationFn: async () => {
            const registration = client.getQueryData(meQueryOptions.queryKey)?.registration;
            if (!registration) throw new Error('Entre na conta para atualizar o histórico.');
            const { data } = await apiClient.POST('/me/transcript/completed-subjects');
            if (
                !data ||
                client.getQueryData(meQueryOptions.queryKey)?.registration !== registration
            )
                throw new Error('Não foi possível atualizar o histórico desta conta.');
            const store = settingsStore(registration);
            store.set({ ...store.getSnapshot(), transcriptSubjects: data });
            await flushLocalStorage();
            return data.length;
        }
    });
}
