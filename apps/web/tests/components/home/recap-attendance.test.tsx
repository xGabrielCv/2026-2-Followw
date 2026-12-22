import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, expect, test } from 'bun:test';

import type { Classroom, ClassroomFrequency } from '#/queries/classrooms';

import { useRecap, useWarmAttendance } from '#/lib/recap/use-recap';
import { appConfigQueryOptions } from '#/queries/app-config';
import { allClassroomsQueryOptions, classroomFrequencyQueryOptions } from '#/queries/classrooms';

import { useDom } from '../../helpers/dom';

const dom = useDom();
const realFetch = Object.getOwnPropertyDescriptor(globalThis, 'fetch');
let asked: string[] = [];
let running = 0;
let together = 0;

beforeEach(() => {
    asked = [];
    together = 0;
    // o SIGAA fora do ar para quem não tem resposta guardada
    const semResposta = (async (input: Request) => {
        asked.push(new URL(input.url).pathname);
        together = Math.max(together, ++running);
        await new Promise((resolve) => setTimeout(resolve, 20));
        running -= 1;
        return Response.json({ detail: 'fora do ar' }, { status: 502 });
    }) as unknown;
    Object.defineProperty(globalThis, 'fetch', {
        value: semResposta,
        configurable: true,
        writable: true
    });
});
afterEach(() => {
    dom.testing.cleanup();
    if (realFetch) Object.defineProperty(globalThis, 'fetch', realFetch);
});

const turma = (id: string): Classroom =>
    ({
        id,
        number: '01',
        semester: '2026.2',
        current: true,
        status: 'approved',
        schedule: '24M12',
        professors: [],
        subject: { code: id, name: id }
    }) as unknown as Classroom;

const chamada = (day: string) => ({
    occurred_on: day,
    start_time: '08:00',
    end_time: '09:50',
    status: 'presente',
    absences: 0,
    marked: false
});
const frequency = {
    lessons: [chamada('2026-09-02'), chamada('2026-09-09')]
} as unknown as ClassroomFrequency;

function client(saved: string[]) {
    const queryClient = new QueryClient({
        defaultOptions: { queries: { staleTime: Infinity } }
    });
    queryClient.setQueryData(appConfigQueryOptions.queryKey, {
        flags: { recap: true },
        recap: {
            mode: 'always',
            month: '2026-09',
            days_before: 5,
            days_after: 5,
            min_lessons: 1,
            card_attendance: true
        }
    } as never);
    queryClient.setQueryData(allClassroomsQueryOptions.queryKey, [turma('a'), turma('b')]);
    for (const id of saved)
        queryClient.setQueryData(classroomFrequencyQueryOptions(id).queryKey, frequency);
    return queryClient;
}

function Probe() {
    const { recap, loading, progress } = useRecap(true, undefined, true);
    if (loading) return <p>esperando</p>;
    return (
        <p>
            {progress.answered}/{progress.total} presença: {recap?.attendance ? 'sim' : 'não'}
        </p>
    );
}

const show = (queryClient: QueryClient, node: React.ReactNode) =>
    dom.testing.render(<QueryClientProvider client={queryClient}>{node}</QueryClientProvider>);

test('com todas as turmas respondidas, o recap traz a presença sem ir à rede', async () => {
    const page = show(client(['a', 'b']), <Probe />);
    expect(page.getByText('2/2 presença: sim')).toBeTruthy();
    expect(asked).toEqual([]);
});

test('uma turma sem resposta não vira porcentagem parcial nem é pedida de novo', async () => {
    const page = show(client(['a']), <Probe />);
    await dom.testing.waitFor(() => expect(page.getByText('2/2 presença: não')).toBeTruthy());
    expect(asked).toHaveLength(1);
});

test('a frequência é adiantada uma turma de cada vez', async () => {
    function Warm() {
        useWarmAttendance(['a', 'b']);
        return null;
    }
    show(client([]), <Warm />);
    await dom.testing.waitFor(() => expect(asked).toHaveLength(2), { timeout: 4000 });
    expect(together).toBe(1);
});
