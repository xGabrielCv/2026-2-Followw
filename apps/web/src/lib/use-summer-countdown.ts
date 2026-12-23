import { useQuery } from '@tanstack/react-query';

import { listSemesters } from '#/calendar';
import { upcomingClasses } from '#/lib/semester-countdown';
import { useAppConfig } from '#/queries/app-config';
import { allClassroomsQueryOptions } from '#/queries/classrooms';

/** Se o cartão do semestre conta os dias até o verão; as turmas são conferidas no aparelho. */
export function useSummerCountdown(date: string, logged: boolean): boolean {
    const { summerCountdown } = useAppConfig();
    const next = upcomingClasses(date, listSemesters());
    const checkMine = summerCountdown === 'turmas' && logged && next?.summer === true;
    const mine = useQuery({ ...allClassroomsQueryOptions, enabled: checkMine });
    if (summerCountdown === 'todos') return true;
    return checkMine && (mine.data ?? []).some(({ semester }) => semester === next.semester);
}
