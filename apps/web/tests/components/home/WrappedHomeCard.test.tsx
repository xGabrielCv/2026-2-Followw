import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { describe, expect, test } from 'bun:test';

import type { Classroom } from '#/queries/classrooms';

import { WrappedHomeCard } from '#/components/home/WrappedHomeCard';
import { appConfigQueryOptions } from '#/queries/app-config';
import { allClassroomsQueryOptions, classroomsQueryOptions } from '#/queries/classrooms';

import { renderWithRouter } from '../../helpers/router';

const turma = (semester: string, status = 'approved'): Classroom =>
    ({
        id: semester,
        number: '01',
        semester,
        current: false,
        status,
        professors: [],
        subject: { code: 'FGA0001', name: 'Cálculo' }
    }) as unknown as Classroom;

function render(all: Classroom[], current: Classroom[] = []) {
    const client = new QueryClient({
        defaultOptions: { queries: { retry: false, staleTime: Infinity } }
    });
    client.setQueryData(appConfigQueryOptions.queryKey, {
        flags: {},
        entry: { wrapped_period: '2026', wrapped_opens: 'auto', wrapped_closes: 'auto' }
    } as never);
    client.setQueryData(allClassroomsQueryOptions.queryKey, all);
    client.setQueryData(classroomsQueryOptions.queryKey, current);
    const markup = renderWithRouter(
        <QueryClientProvider client={client}>
            <WrappedHomeCard />
        </QueryClientProvider>
    );
    client.clear();
    return markup;
}

describe('cartão do Wrapped na Início', () => {
    test('aparece com turma do período mesmo sem turma "atual" (aulas já terminaram)', () => {
        expect(render([turma('2026.2')], [])).toContain('/wrapped');
    });

    test('não aparece sem turma no período', () => {
        expect(render([turma('2025.2')])).not.toContain('/wrapped');
    });

    test('turma trancada não conta', () => {
        expect(render([turma('2026.2', 'trancado')])).not.toContain('/wrapped');
    });
});
