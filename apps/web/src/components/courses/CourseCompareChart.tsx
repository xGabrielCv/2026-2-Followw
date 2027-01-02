import { CartesianGrid, Line, LineChart, XAxis, YAxis } from 'recharts';

import type { ChartConfig } from '#/components/ui/chart';

import { ChartContainer, ChartTooltip, ChartTooltipContent } from '#/components/ui/chart';

export function CourseCompareChart({
    config,
    data,
    nameA,
    nameB
}: {
    config: ChartConfig;
    data: Record<string, string | number | null>[];
    nameA: string;
    nameB: string;
}) {
    return (
        <ChartContainer config={config} className="h-56 w-full">
            <LineChart data={data} margin={{ top: 10, right: 20, left: 0, bottom: 4 }}>
                <CartesianGrid strokeDasharray="3 3" vertical={false} />
                <XAxis dataKey="periodo" fontSize={11} />
                <YAxis fontSize={11} width={45} />
                <ChartTooltip content={<ChartTooltipContent />} />
                <Line
                    type="linear"
                    dataKey="valorA"
                    name={nameA}
                    style={{ stroke: 'var(--info)' }}
                    stroke="var(--info)"
                    strokeWidth={2.5}
                    connectNulls
                    dot={{
                        r: 3.5,
                        fill: 'var(--card)',
                        stroke: 'var(--info)',
                        strokeWidth: 2
                    }}
                />
                <Line
                    type="linear"
                    dataKey="valorB"
                    name={nameB}
                    style={{ stroke: 'var(--warning)' }}
                    stroke="var(--warning)"
                    strokeWidth={2.5}
                    connectNulls
                    dot={{
                        r: 3.5,
                        fill: 'var(--card)',
                        stroke: 'var(--warning)',
                        strokeWidth: 2
                    }}
                />
            </LineChart>
        </ChartContainer>
    );
}
