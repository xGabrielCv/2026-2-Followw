import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, expect, spyOn, test } from 'bun:test';

import { ReviewPanel } from '#/components/community/ReviewDialog';
import { apiClient } from '#/queries/client';
import { ownReviews } from '#/queries/reviews';

import { useDom } from '../../helpers/dom';

const dom = useDom();
afterEach(() => {
    dom.testing.cleanup();
    ownReviews.clear();
});

const tiago = { siape: 111, name: 'TIAGO ALVES FONSECA' };

function render(onDone = () => {}) {
    return dom.testing.render(
        <QueryClientProvider client={new QueryClient()}>
            <ReviewPanel professors={[tiago]} subject="FGA0211" onDone={onDone} />
        </QueryClientProvider>
    );
}

const created = {
    data: {
        review: {
            id: 'r1',
            rating: 85,
            comment: 'Boa didática.',
            attendance: 'cobra',
            subject: null,
            month: '2026-11'
        },
        token: 'segredo-do-navegador-123456'
    },
    error: undefined,
    response: new Response()
};

test('avisa do anonimato e de que o texto pode identificar', () => {
    const page = render();
    expect(page.getByText('Avaliação sem identificação de autoria.')).toBeDefined();
    expect(page.container.textContent).toContain('nome e matrícula não são associados');
    expect(page.container.textContent).toContain('o que você escreve pode te identificar');
    expect(page.getByLabelText(/Nota de Tiago Alves Fonseca/)).toBeDefined();
});

test('envia a avaliação com credencial gerada no navegador e guarda o segredo para editar', async () => {
    // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- resposta parcial da API
    const post = spyOn(apiClient, 'POST').mockResolvedValue(created as never);
    const done: string[] = [];
    try {
        const page = render(() => done.push('fechou'));
        dom.testing.fireEvent.change(page.getByLabelText(/Nota de/), { target: { value: '85' } });
        dom.testing.fireEvent.click(page.getByRole('button', { name: 'Cobra' }));
        dom.testing.fireEvent.change(page.getByLabelText('Comentário (opcional)'), {
            target: { value: '  Boa didática.  ' }
        });
        dom.testing.fireEvent.submit(
            page.getByRole('button', { name: 'Enviar avaliação' }).closest('form')!
        );

        await dom.testing.waitFor(() => expect(done).toEqual(['fechou']));
        expect(post.mock.calls[0] as unknown).toEqual([
            '/reviews',
            {
                body: {
                    siape: 111,
                    credential: expect.stringMatching(/^[a-f0-9]{64}$/),
                    rating: 85,
                    semester: null,
                    criteria: null,
                    attendance: 'cobra',
                    comment: 'Boa didática.',
                    tips: null,
                    assessment_notes: null,
                    would_retake: null,
                    modality: null,
                    assessment_types: [],
                    tags: [],
                    subject: 'FGA0211'
                }
            }
        ]);
        expect(ownReviews.getSnapshot()[111]).toMatchObject({
            id: 'r1',
            token: expect.stringMatching(/^[a-f0-9]{64}$/),
            rating: 85
        });
    } finally {
        post.mockRestore();
    }
});

test('quem já avaliou neste aparelho atualiza a mesma avaliação pelo segredo', async () => {
    ownReviews.set({
        111: {
            id: 'r1',
            token: 'segredo-do-navegador-123456',
            rating: 40,
            attendance: 'varia',
            comment: null,
            subject: 'FGA0211'
        }
    });
    const fake = {
        data: created.data.review,
        error: undefined,
        response: new Response()
    };
    // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- resposta parcial da API
    const put = spyOn(apiClient, 'PUT').mockResolvedValue(fake as never);
    try {
        const page = render();
        expect(page.container.textContent).toContain('Você já avaliou');
        expect(page.getByRole('button', { name: 'Apagar avaliação' })).toBeDefined();
        expect(page.getByText('40')).toBeDefined();

        dom.testing.fireEvent.submit(
            page.getByRole('button', { name: 'Atualizar avaliação' }).closest('form')!
        );
        await dom.testing.waitFor(() => expect(put).toHaveBeenCalled());
        expect(put.mock.calls[0]?.[1]).toMatchObject({
            params: {
                path: { review_id: 'r1' },
                header: { 'X-Review-Token': 'segredo-do-navegador-123456' }
            },
            body: { rating: 40, attendance: 'varia', comment: null, subject: 'FGA0211' }
        });
    } finally {
        put.mockRestore();
    }
});

test('marca critérios, escolhas fechadas e dica, e envia junto', async () => {
    // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- resposta parcial da API
    const post = spyOn(apiClient, 'POST').mockResolvedValue(created as never);
    try {
        const page = render();
        dom.testing.fireEvent.click(
            page.getByRole('button', { name: 'Clareza das explicações: 5' })
        );
        dom.testing.fireEvent.click(
            page.getByRole('button', { name: 'Dificuldade da matéria com o docente: 4' })
        );
        dom.testing.fireEvent.click(page.getByRole('button', { name: 'Sim' }));
        dom.testing.fireEvent.click(page.getByRole('button', { name: 'Provas' }));
        dom.testing.fireEvent.click(page.getByRole('button', { name: 'Prova justa' }));
        dom.testing.fireEvent.change(page.getByLabelText('Dica para quem vai cursar (opcional)'), {
            target: { value: 'Faça as listas.' }
        });
        dom.testing.fireEvent.submit(
            page.getByRole('button', { name: 'Enviar avaliação' }).closest('form')!
        );
        await dom.testing.waitFor(() => expect(post).toHaveBeenCalled());
        expect(post.mock.calls[0]?.[1]).toMatchObject({
            body: {
                criteria: { clarity: 5, difficulty: 4 },
                would_retake: 'sim',
                assessment_types: ['prova'],
                tags: ['prova_justa'],
                tips: 'Faça as listas.'
            }
        });
    } finally {
        post.mockRestore();
    }
});

test('limita as marcas a oito e avisa do filtro de dados pessoais', () => {
    const page = render();
    for (const name of [
        'Aulas dinâmicas',
        'Ótima didática',
        'Explica com exemplos',
        'Material completo',
        'Paciente com dúvidas',
        'Respeita os alunos',
        'Flexível com prazos',
        'Prova justa'
    ]) {
        dom.testing.fireEvent.click(page.getByRole('button', { name }));
    }
    expect(page.container.textContent).toContain('8/8');
    expect(page.getByRole('button', { name: 'Prova difícil' }).hasAttribute('disabled')).toBe(true);
    expect(page.container.textContent).toContain('o envio é barrado');
});

test('semestre da experiência só aceita o formato 2026.2', () => {
    const page = render();
    const input = page.getByLabelText(/Semestre da experiência/);
    dom.testing.fireEvent.change(input, { target: { value: 'ab2026x2' } });
    expect(input).toHaveProperty('value', '2026.2');
    dom.testing.fireEvent.change(input, { target: { value: '2026.3' } });
    expect(page.container.textContent).toContain('Só neste formato');
    expect(page.getByRole('button', { name: 'Enviar avaliação' })).toHaveProperty('disabled', true);
});
