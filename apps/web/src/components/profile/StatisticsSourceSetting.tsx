import { useQueryClient } from '@tanstack/react-query';
import { Database } from 'lucide-react';

import { ChoiceSetting } from '#/components/profile/ChoiceSetting';
import {
    STATISTICS_SOURCES,
    STATISTICS_SOURCE_DESCRIPTIONS,
    STATISTICS_SOURCE_LABELS,
    saveStatisticsSource,
    useStatisticsSource
} from '#/lib/statistics-source';

const STATS_QUERY_PATHS = [
    '/public/subjects/{code}/outcomes',
    '/public/subjects/comparison',
    '/public/courses/indicators',
    '/public/courses/{course_id}/indicators'
] as const;

/** Qual base pública usar nos índices de aprovação e reprovação. */
export function StatisticsSourceSetting() {
    const queryClient = useQueryClient();
    const mode = useStatisticsSource();
    return (
        <ChoiceSetting
            icon={Database}
            title="Fonte das estatísticas públicas"
            value={mode}
            options={STATISTICS_SOURCES}
            labels={{ ...STATISTICS_SOURCE_LABELS, average: 'Média combinada (recomendada)' }}
            description={STATISTICS_SOURCE_DESCRIPTIONS[mode]}
            onChange={(next) => {
                saveStatisticsSource(next);
                for (const path of STATS_QUERY_PATHS)
                    void queryClient.invalidateQueries({ queryKey: ['get', path] });
            }}
        />
    );
}
