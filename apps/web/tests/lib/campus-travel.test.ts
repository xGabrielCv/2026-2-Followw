import { expect, test } from 'bun:test';

import type { PlannedClass } from '#/lib/planned-schedule';

import { campusTravelWarnings } from '#/lib/campus-travel';

const gama = {
    code: 'FGA0100',
    number: '01',
    name: 'Primeira turma',
    semester: '2027.2',
    room: 'Campus do Gama',
    schedule: '2M4',
    hours: 60,
    professors: []
} satisfies PlannedClass;

const darcy = {
    ...gama,
    code: 'CIC0001',
    room: 'ICC Norte',
    schedule: '2M5'
};

test('avisa quando duas aulas consecutivas em campi distintos não deixam tempo de deslocamento', () => {
    expect(campusTravelWarnings([darcy, gama])).toMatchObject([
        { from: 'Gama', to: 'Darcy Ribeiro', start: '12:00', end: '11:50', gap: 10 }
    ]);
});

test('ignora outros dias, semestres, salas ambíguas e intervalos suficientes', () => {
    expect(
        campusTravelWarnings([
            gama,
            { ...darcy, semester: '2028.1' },
            { ...darcy, schedule: '3M5' },
            { ...darcy, room: 'S2' },
            { ...darcy, schedule: '2T2' }
        ])
    ).toEqual([]);
});
