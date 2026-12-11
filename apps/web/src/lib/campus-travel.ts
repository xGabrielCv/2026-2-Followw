import type { PlannedClass } from '#/lib/planned-schedule';

import { minutesOf, parseSchedule } from '#/lib/schedule';

export const CAMPUS_TRAVEL_MARGIN = 90;

const CAMPUSES = [
    ['Darcy Ribeiro', /\bdarcy ribeiro\b|\bicc(?:\s+(?:norte|sul|centro))?\b/],
    ['Gama', /\bcampus (?:do |de )?gama\b|\bfcte\b|\bfga\b/],
    ['Ceilândia', /\bceilandia\b|\bfcts\b|\bfce\b/],
    ['Planaltina', /\bplanaltina\b|\bfup\b/]
] as const;

function campusOfRoom(room: string | null | undefined) {
    const normalized = (room ?? '').normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
    const candidates = CAMPUSES.filter(([, pattern]) => pattern.test(normalized));
    return candidates.length === 1 ? candidates[0][0] : undefined;
}

export function campusTravelWarnings(items: readonly PlannedClass[]) {
    const slots = items
        .flatMap((item) =>
            parseSchedule(item.schedule).map(({ start, end, weekday }) => ({
                start,
                end,
                weekday,
                item,
                campus: campusOfRoom(item.room)
            }))
        )
        .toSorted(
            (a, b) =>
                a.item.semester.localeCompare(b.item.semester) ||
                a.weekday - b.weekday ||
                a.start.localeCompare(b.start)
        );

    return slots.flatMap((from, index) => {
        const to = slots[index + 1];
        if (
            !to ||
            from.item.semester !== to.item.semester ||
            from.weekday !== to.weekday ||
            !from.campus ||
            !to.campus ||
            from.campus === to.campus
        )
            return [];
        const gap = minutesOf(to.start) - minutesOf(from.end);
        if (gap < 0 || gap >= CAMPUS_TRAVEL_MARGIN) return [];
        return [
            {
                from: from.campus,
                to: to.campus,
                end: from.end,
                start: to.start,
                weekday: from.weekday,
                gap,
                key: [
                    from.item.semester,
                    from.weekday,
                    from.start,
                    to.start,
                    from.item.code,
                    to.item.code
                ].join(':')
            }
        ];
    });
}
