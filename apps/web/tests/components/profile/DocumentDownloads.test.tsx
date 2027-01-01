import { describe, expect, test } from 'bun:test';

import type { StudentDocument } from '#/queries/documents';

import { DocumentRow, useDocuments } from '#/components/profile/DocumentDownloads';

import { useDom } from '../../helpers/dom';

const dom = useDom();
const DOCUMENTS: StudentDocument[] = [
    'student-card',
    'transcript',
    'enrollment-certificate',
    'grades'
];

function Rows() {
    const documents = useDocuments();
    return DOCUMENTS.map((document) => (
        <DocumentRow key={document} document={document} documents={documents} />
    ));
}

describe('linhas de documento', () => {
    test('a linha inteira baixa o PDF pronto ou abre a prévia, e diz qual dos dois', () => {
        const view = dom.testing.render(<Rows />);
        for (const [name, description] of [
            ['Baixar carteirinha estudantil', 'Baixa o PDF do SIGAA'],
            ['Baixar histórico acadêmico', 'Baixa o PDF do SIGAA'],
            ['Abrir atestado de matrícula', 'Abre para imprimir ou salvar em PDF'],
            ['Abrir minhas notas', 'Abre para imprimir ou salvar em PDF']
        ] as const) {
            const row = view.getByRole('button', { name });
            expect(row.textContent).toContain(description);
        }
        expect(view.container.textContent).not.toMatch(/compartilhar/i);
        dom.testing.cleanup();
    });
});
