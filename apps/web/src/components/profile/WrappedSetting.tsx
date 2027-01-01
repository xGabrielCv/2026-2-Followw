import { useQuery } from '@tanstack/react-query';
import { Sparkles } from 'lucide-react';
import { useMemo } from 'react';

import { RecapList } from '#/components/profile/RecapList';
import { SettingBlock } from '#/components/profile/SettingRow';
import {
    availablePeriods,
    configuredPeriod,
    countsInWrapped,
    defaultWrappedPeriod
} from '#/lib/wrapped/model';
import { useWrappedOpen } from '#/lib/wrapped/use-wrapped-open';
import { useAppConfig } from '#/queries/app-config';
import { allClassroomsQueryOptions } from '#/queries/classrooms';

/** O Wrapped aberto agora e os de anos anteriores. */
export function WrappedSetting() {
    const { wrappedPeriod } = useAppConfig();
    const inWindow = useWrappedOpen();
    const { data: classrooms, isLoading, isError } = useQuery(allClassroomsQueryOptions);
    const current = configuredPeriod(wrappedPeriod);
    const periods = useMemo(
        () =>
            availablePeriods(
                (classrooms ?? [])
                    .filter((classroom) => countsInWrapped(classroom))
                    .map((classroom) => classroom.semester)
            ),
        [classrooms]
    );
    const year = defaultWrappedPeriod().year;
    const past = periods.filter((period) => period.key !== current.key && period.year < year);
    return (
        <SettingBlock
            icon={Sparkles}
            title="Wrapped"
            description={
                inWindow ? 'O período atual e os anteriores.' : 'Reveja os períodos anteriores.'
            }
        >
            <RecapList
                label="Seus Wrapped"
                loading={isLoading}
                failed={isError}
                empty="Ainda não há um período anterior com turmas suas."
                entries={[...(inWindow ? [current] : []), ...past].map((period) => ({
                    key: period.key,
                    title: `Wrapped ${period.label}`,
                    current: period.key === current.key,
                    link: { to: '/wrapped', search: { periodo: period.key } }
                }))}
            />
        </SettingBlock>
    );
}
