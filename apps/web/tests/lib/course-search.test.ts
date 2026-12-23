import { expect, test } from 'bun:test';

import type { PublicCourse } from '#/queries/courses';

import { courseCampusAndUnit } from '#/lib/course-search';

const course = (code: string, name: string) =>
    ({ unit: { code, name } }) as unknown as PublicCourse;

test('a sigla da unidade não se repete quando o campus já a traz', () => {
    expect(courseCampusAndUnit(course('FCTE', 'Faculdade do Gama'))).toBe('Gama (FCTE)');
    expect(courseCampusAndUnit(course('CIC', 'Ciência da Computação'))).toBe('Darcy Ribeiro (CIC)');
});
