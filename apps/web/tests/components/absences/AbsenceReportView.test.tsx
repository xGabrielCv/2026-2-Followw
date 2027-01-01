import { afterEach, describe, expect, test } from 'bun:test';

import type { ClassroomFrequency, Lesson } from '#/queries/classrooms';

import { AbsenceReportView } from '#/components/absences/AbsenceReportView';

import { useDom } from '../../helpers/dom';

const dom = useDom();
afterEach(() => dom.testing.cleanup());

const lesson = (occurred_on: string): Lesson => ({
    id: occurred_on,
    occurred_on,
    start_time: null,
    end_time: null,
    status: 'nao_registrada',
    absences: 0,
    marked: false
});

const data: ClassroomFrequency = {
    progress: { taught: 30, total: 60, percentage: 50 },
    frequency_status: 'registrada',
    lessons: [lesson('2032-10-06')],
    upcoming: [lesson('2032-10-08')],
    totals: { presences: 10, absences: 0, percentage: 100, max_absences: 15, estimated: false }
};

describe('AbsenceReportView', () => {
    test('aula que ainda não aconteceu só pode ser marcada como cancelada', () => {
        const page = dom.testing.render(
            <AbsenceReportView data={data} saved={undefined} workload={60} onSave={() => {}} />
        );
        const { fireEvent, within } = dom.testing;
        const labels = () =>
            within(page.getByRole('group', { name: 'Marcar aulas do dia' }))
                .getAllByRole('button')
                .map((button) => button.textContent);

        fireEvent.click(page.getByRole('button', { name: 'Calendário de frequência' }));
        fireEvent.click(page.getByRole('button', { name: /^08\/10\/2032:/ }));
        expect(labels()).toEqual(['Aula cancelada']);

        fireEvent.click(page.getByRole('button', { name: /^06\/10\/2032:/ }));
        expect(labels()).toEqual(['Presença', 'Falta', 'Aula cancelada']);
    });

    test('a unidade do painel vale mesmo chegando depois, até a pessoa escolher outra', () => {
        const view = (unit: 'dia' | 'hora') => (
            <AbsenceReportView
                data={data}
                saved={undefined}
                workload={60}
                defaultUnit={unit}
                onSave={() => {}}
            />
        );
        const page = dom.testing.render(view('dia'));
        const pressed = () =>
            page
                .getAllByRole('button', { pressed: true })
                .map((button) => button.textContent)
                .join();
        expect(pressed()).toContain('dia');
        page.rerender(view('hora'));
        expect(pressed()).toContain('hora');
        dom.testing.fireEvent.click(page.getByRole('button', { name: /dia de aula/i }));
        page.rerender(view('dia'));
        page.rerender(view('hora'));
        expect(pressed()).toContain('dia');
    });
});
