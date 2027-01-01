import { resetAdmin, setupOwner } from './helpers/admin';
import { onPageError } from './helpers/engine';
import { login, ready } from './helpers/student';
import { expect, test } from './helpers/test';

test.beforeAll(resetAdmin);
test.afterAll(resetAdmin);

test('envios pausados no painel avisam o aluno antes de escrever e deixam apagar a avaliação', async ({
    browser
}) => {
    const failures: string[] = [];
    const admin = await (
        await browser.newContext({ viewport: { width: 1280, height: 900 } })
    ).newPage();
    const student = await (
        await browser.newContext({ viewport: { width: 390, height: 844 } })
    ).newPage();
    for (const page of [admin, student]) onPageError(page, (message) => failures.push(message));
    const dialog = student.getByRole('dialog').filter({ hasText: 'Avaliar professor' });
    // quem já avaliou encontra "Editar a minha" no lugar de "Avaliar"
    const openReview = async (button: 'Avaliar' | 'Editar a minha') => {
        await student.goto('/professores/1000001');
        await ready(student);
        await student.getByRole('button', { name: button, exact: true }).click();
        await expect(dialog).toBeVisible();
    };

    await login(student);
    await openReview('Avaliar');
    await dialog.getByLabel('Comentário (opcional)').fill('Aulas claras e listas alinhadas.');
    await dialog.getByRole('button', { name: 'Enviar avaliação' }).click();
    await expect(dialog).toBeHidden();

    await setupOwner(admin);
    await admin.goto('/api/admin#system');
    const uploads = async (action: 'Pausar' | 'Retomar', notice: string) => {
        await admin.getByRole('button', { name: `${action} todos os envios` }).click();
        await admin.locator('#confirmation').getByRole('button', { name: 'Confirmar' }).click();
        await expect(admin.locator('#notice')).toContainText(notice);
    };
    await uploads('Pausar', 'Envios pausados');

    // oxlint-disable no-await-in-loop -- a mesma aba visita uma tela de cada vez
    for (const [path, notice, button] of [
        ['/comunidade', 'Novas publicações e respostas estão pausadas', 'Publicar'],
        ['/guias', 'O envio de guias está pausado', 'Escrever um guia'],
        ['/achados-e-perdidos', 'Novos avisos estão pausados', 'Perdi um objeto'],
        ['/materiais/FGA0146', 'O envio de materiais está pausado', 'Enviar']
    ] as const) {
        await student.goto(path);
        await ready(student);
        await expect(student.getByText(`${notice} pela moderação por enquanto.`)).toBeVisible();
        await expect(student.getByText(button, { exact: true })).toHaveCount(0);
    }
    // oxlint-enable no-await-in-loop

    // a janela pode abrir antes de o servidor contar da pausa
    await student.route('**/public/config', async (route) => {
        await new Promise((resolve) => {
            setTimeout(resolve, 1500);
        });
        await route.continue();
    });
    await openReview('Editar a minha');
    await expect(dialog).toContainText('Novas avaliações estão pausadas');
    await student.unroute('**/public/config');
    await expect(dialog.getByRole('button', { name: 'Atualizar avaliação' })).toHaveCount(0);
    student.once('dialog', (question) => void question.accept());
    await dialog.getByRole('button', { name: 'Apagar avaliação' }).click();
    await expect(dialog).toBeHidden();

    await uploads('Retomar', 'Envios retomados');
    await student.goto('/comunidade');
    await ready(student);
    await expect(student.getByRole('button', { name: 'Publicar' })).toBeVisible();
    expect(failures).toEqual([]);
});
