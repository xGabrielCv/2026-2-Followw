import {
    createMemoryHistory,
    createRootRoute,
    createRouter,
    RouterProvider
} from '@tanstack/react-router';
import { expect, test } from 'bun:test';
import { renderToStaticMarkup } from 'react-dom/server';

import type { EquivalenceMap } from '#/lib/equivalences';

import { EquivalenceMapView } from '#/components/equivalences/EquivalenceMapView';

type Props = React.ComponentProps<typeof EquivalenceMapView>;

const course = (id: number, name: string) => ({ id, name });
const graphOf = (courses: Array<{ id: number; name: string }>) =>
    ({
        courses,
        subjects: [
            {
                code: 'MAT0025',
                name: 'CÁLCULO 1',
                hours: 90,
                courses: courses.map(({ id }) => id),
                required_in: courses.map(({ id }) => id),
                equivalences: []
            }
        ]
    }) as unknown as EquivalenceMap;

const data = {
    user: { registration: '251000000', course: { id: 1 } },
    completedCodes: new Set(['MAT0025']),
    planning: { model: { subjects: [] }, state: {} },
    matrix: null
} as unknown as Props['data'];

async function markupOf(graph: EquivalenceMap) {
    const root = createRootRoute({
        component: () => <EquivalenceMapView data={data} graph={graph} />
    });
    const router = createRouter({
        routeTree: root,
        history: createMemoryHistory({ initialEntries: ['/'] })
    });
    await router.load();
    return renderToStaticMarkup(<RouterProvider router={router} />)
        .replace(/<[^>]*>/g, ' ')
        .replace(/\s+/g, ' ');
}

test('o próprio curso não aparece como "melhor outro curso" nem entra na conta', async () => {
    const markup = await markupOf(graphOf([course(1, 'ENGENHARIA DE SOFTWARE')]));
    expect(markup).toContain('Cursos que aproveitam 0');
    expect(markup).toContain('Melhor outro curso — nenhum curso encontrado');
});

test('conta e destaca só os outros cursos', async () => {
    const markup = await markupOf(
        graphOf([course(1, 'ENGENHARIA DE SOFTWARE'), course(2, 'MATEMÁTICA')])
    );
    expect(markup).toContain('Cursos que aproveitam 1');
    expect(markup).toMatch(/Melhor outro curso 100% Matemática/);
});
