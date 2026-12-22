import { useQueries, useQuery } from '@tanstack/react-query';

import type { Classroom } from '#/queries/classrooms';

import { getSemester, listSemesters } from '#/calendar';
import { titleCase } from '#/lib/profile';
import { buildRecap } from '#/lib/recap/build';
import { historyMonths, recapWindow, shiftMonth, type Term } from '#/lib/recap/window';
import { nowInBrasilia } from '#/lib/schedule';
import { countsInWrapped } from '#/lib/wrapped/use-wrapped';
import { useAppConfig } from '#/queries/app-config';
import { allClassroomsQueryOptions, classroomFrequencyQueryOptions } from '#/queries/classrooms';

const terms = (): Term[] =>
    listSemesters().map(({ semester, classes }) => ({
        semester,
        start: classes.start,
        end: classes.end
    }));

const inMonth = (classroom: Classroom, month: string, includeSummer = false) => {
    const classes = getSemester(classroom.semester)?.classes;
    return (
        countsInWrapped(classroom) &&
        (includeSummer || !classroom.semester.endsWith('.4')) &&
        classes !== undefined &&
        classes.start < `${shiftMonth(month, 1)}-01` &&
        classes.end >= `${month}-01`
    );
};

/** Os meses que o Perfil oferece: os liberados pelo painel em que a pessoa teve turma. */
export function useRecapHistory(enabled: boolean) {
    const { recap: on, recapConfig } = useAppConfig();
    const classrooms = useQuery({ ...allClassroomsQueryOptions, enabled: enabled && on });
    const released =
        on && recapConfig ? historyMonths(recapConfig, nowInBrasilia().date, terms()) : [];
    const months = released.filter((month) =>
        (classrooms.data ?? []).some((classroom) =>
            inMonth(classroom, month, recapConfig?.include_summer)
        )
    );
    return {
        available: released.length > 0,
        months,
        loading: classrooms.isLoading,
        failed: classrooms.isError
    };
}

/**
 * O resumo de um mês, com as turmas que o aparelho já consulta. Sem `requested`, é o da janela
 * aberta; com ele, um mês do histórico.
 */
export function useRecap(enabled: boolean, requested?: string, attendance = false) {
    const { recap: on, recapConfig } = useAppConfig();
    const today = nowInBrasilia().date;
    const rules = on ? recapConfig : null;
    const window = rules ? recapWindow(rules, today, terms(), requested) : null;
    const active = enabled && Boolean(window?.open);
    const classrooms = useQuery({ ...allClassroomsQueryOptions, enabled: active });
    const month = window?.month ?? '';
    const own = active
        ? (classrooms.data ?? []).filter((classroom) =>
              inMonth(classroom, month, recapConfig?.include_summer)
          )
        : [];
    const frequencies = useQueries({
        queries:
            attendance && recapConfig?.card_attendance !== false
                ? own.map((classroom) => classroomFrequencyQueryOptions(classroom.id))
                : []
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
