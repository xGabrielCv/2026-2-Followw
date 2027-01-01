import { useQueries, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect } from 'react';

import type { Classroom } from '#/queries/classrooms';

import { getSemester } from '#/calendar';
import { titleCase } from '#/lib/profile';
import { buildRecap } from '#/lib/recap/build';
import { recapTerms, useRecapMonth } from '#/lib/recap/use-recap-open';
import { historyMonths, recapWindow, shiftMonth } from '#/lib/recap/window';
import { nowInBrasilia } from '#/lib/schedule';
import { countsInWrapped } from '#/lib/wrapped/use-wrapped';
import { useAppConfig } from '#/queries/app-config';
import { allClassroomsQueryOptions, classroomFrequencyQueryOptions } from '#/queries/classrooms';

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

/** O que o Perfil oferece: o mês aberto e os liberados pelo painel em que a pessoa teve turma. */
export function useRecapHistory(enabled: boolean) {
    const { recap: on, recapConfig } = useAppConfig();
    const open = useRecapMonth();
    const classrooms = useQuery({ ...allClassroomsQueryOptions, enabled: enabled && on });
    const released =
        on && recapConfig ? historyMonths(recapConfig, nowInBrasilia().date, recapTerms()) : [];
    const attended = (month: string) =>
        (classrooms.data ?? []).some((classroom) =>
            inMonth(classroom, month, recapConfig?.include_summer)
        );
    return {
        available: released.length > 0,
        current: open !== null && attended(open) ? open : null,
        past: released.filter((month) => month !== open && attended(month)),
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
    const window = rules ? recapWindow(rules, today, recapTerms(), requested) : null;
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
                ? own.map((classroom) => ({
                      ...classroomFrequencyQueryOptions(classroom.id),
                      // o recap não espera novas tentativas: sem resposta, sai sem a presença
                      retry: false
                  }))
                : []
    });
    const answered = frequencies.filter((item) => !item.isLoading).length;
    const loading = active && (classrooms.isLoading || answered < frequencies.length);
    // com uma turma sem resposta, a porcentagem sairia só de parte do mês
    const complete = frequencies.every((item) => item.data !== undefined);
    const recap =
        active && !loading
            ? buildRecap({
                  classrooms: own.map((classroom) => ({
                      name: titleCase(classroom.subject.name),
                      semester: classroom.semester,
                      schedule: classroom.schedule ?? null
                  })),
                  lessons: complete ? frequencies.flatMap((item) => item.data?.lessons ?? []) : [],
                  month,
                  today,
                  minLessons: recapConfig?.min_lessons ?? 8,
                  minDays: recapConfig?.min_days ?? 1
              })
            : null;
    return {
        window,
        recap,
        loading,
        failed: classrooms.isError,
        /** Turmas do mês, para adiantar a frequência antes de o recap ser aberto. */
        classroomIds: recapConfig?.card_attendance === false ? [] : own.map((item) => item.id),
        progress: { answered, total: frequencies.length }
    };
}

// deixa a tela de onde a pessoa está aparecer primeiro
const WARM_DELAY_MS = 1500;

/**
 * Busca a frequência em segundo plano, uma turma por vez (a sessão do SIGAA atende um pedido de
 * cada vez), para o recap abrir sem espera.
 */
export function useWarmAttendance(classroomIds: readonly string[]) {
    const queryClient = useQueryClient();
    const key = classroomIds.join(',');
    useEffect(() => {
        if (!key) return undefined;
        let stopped = false;
        const timer = setTimeout(() => {
            void key.split(',').reduce<Promise<unknown>>(
                (previous, id) =>
                    previous.then(() =>
                        stopped
                            ? undefined
                            : queryClient
                                  .query({
                                      ...classroomFrequencyQueryOptions(id),
                                      retry: false
                                  })
                                  .catch(() => undefined)
                    ),
                Promise.resolve()
            );
        }, WARM_DELAY_MS);
        return () => {
            stopped = true;
            clearTimeout(timer);
        };
    }, [key, queryClient]);
}
