import { useQueries, useQuery } from '@tanstack/react-query';

import { getSemester } from '#/calendar';
import { titleCase } from '#/lib/profile';
import { buildRecap } from '#/lib/recap/build';
import { recapWindow, shiftMonth } from '#/lib/recap/window';
import { nowInBrasilia } from '#/lib/schedule';
import { countsInWrapped } from '#/lib/wrapped/use-wrapped';
import { useAppConfig } from '#/queries/app-config';
import { allClassroomsQueryOptions, classroomFrequencyQueryOptions } from '#/queries/classrooms';

/** O resumo do mês aberto, com as turmas que o aparelho já consulta. */
export function useRecap(enabled: boolean) {
    const { recap: on, recapConfig } = useAppConfig();
    const today = nowInBrasilia().date;
    const window = on && recapConfig ? recapWindow(recapConfig, today) : null;
    const active = enabled && Boolean(window?.open);
    const classrooms = useQuery({ ...allClassroomsQueryOptions, enabled: active });
    const month = window?.month ?? '';
    const own = active
        ? (classrooms.data ?? []).filter((classroom) => {
              const classes = getSemester(classroom.semester)?.classes;
              return (
                  countsInWrapped(classroom) &&
                  classes &&
                  classes.start < `${shiftMonth(month, 1)}-01` &&
                  classes.end >= `${month}-01`
              );
          })
        : [];
    const frequencies = useQueries({
        queries: own.map((classroom) => ({
            ...classroomFrequencyQueryOptions(classroom.id),
            enabled: recapConfig?.card_attendance !== false
        }))
    });
    const loading = active && (classrooms.isLoading || frequencies.some((item) => item.isLoading));
    const recap =
        active && !loading
            ? buildRecap({
                  classrooms: own.map((classroom) => ({
                      name: titleCase(classroom.subject.name),
                      semester: classroom.semester,
                      schedule: classroom.schedule ?? null
                  })),
                  lessons: frequencies.flatMap((item) => item.data?.lessons ?? []),
                  month,
                  today,
                  minLessons: recapConfig?.min_lessons ?? 8,
                  minDays: recapConfig?.min_days ?? 1
              })
            : null;
    return { window, recap, loading, failed: classrooms.isError };
}
