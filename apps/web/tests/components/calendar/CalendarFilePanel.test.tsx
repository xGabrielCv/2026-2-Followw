import { afterEach, expect, spyOn, test } from 'bun:test';

import { CalendarFilePanel } from '#/components/calendar/CalendarFileDialog';
import * as download from '#/lib/download';

import { useDom } from '../../helpers/dom';

const dom = useDom();
afterEach(() => dom.testing.cleanup());

const classroom = {
    id: 'T1',
    subject: { code: 'FGA0030', name: 'ESTRUTURAS DE DADOS 2' },
    room: 'S1',
    schedule: '2M12',
    semester: '2026.2'
};
const prova = {
    id: 'e1',
    date: '2026-11-20',
    title: 'Prova 2',
    kind: 'prova' as const,
    time: null,
    subject_code: null,
    notes: null,
    remind_days: null
};

function render(props: Partial<React.ComponentProps<typeof CalendarFilePanel>> = {}) {
    const done = { times: 0 };
    const page = dom.testing.render(
        <CalendarFilePanel
            classrooms={[classroom]}
            entries={[prova]}
            today="2026-11-09"
            onDone={() => {
                done.times += 1;
            }}
            {...props}
        />
    );
    return { page, done };
}

test('baixa só o que ficou marcado, sem a matrícula no nome do arquivo', async () => {
    const save = spyOn(download, 'saveFile').mockImplementation(() => {});
    try {
        const { page, done } = render();
        expect(page.container.textContent).toContain('1 item, sem as suas observações');
        dom.testing.fireEvent.click(page.getByRole('checkbox', { name: 'Aulas' }));
        dom.testing.fireEvent.click(page.getByRole('button', { name: 'Baixar arquivo' }));
        const [blob, name] = save.mock.calls[0];
        const text = await blob.text();
        expect(name).toBe('followw-agenda-2026-11-09.ics');
        expect(blob.type).toStartWith('text/calendar');
        expect(text).toContain('SUMMARY:Prova 2');
        expect(text).not.toContain('Estruturas');
        expect(done.times).toBe(1);
    } finally {
        save.mockRestore();
    }
});

test('sem nada marcado não há arquivo para baixar', () => {
    const { page } = render({ classrooms: [], entries: [] });
    expect(page.container.textContent).toContain('Nenhuma aula pela frente');
    const button = page.getByRole('button', { name: 'Baixar arquivo' });
    expect(button.hasAttribute('disabled')).toBe(true);
});
