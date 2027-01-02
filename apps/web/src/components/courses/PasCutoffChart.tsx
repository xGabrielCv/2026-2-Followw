import { CartesianGrid, Line, LineChart, ReferenceLine, XAxis, YAxis } from 'recharts';

import type { ChartConfig } from '#/components/ui/chart';

import { ChartContainer, ChartTooltip, ChartTooltipContent } from '#/components/ui/chart';

export function PasCutoffChart({
    config,
    data,
    af,
    eliminated,
    afLabel
}: {
    config: ChartConfig;
    data: { ciclo: string; minimo: number | null; maximo: number | null }[];
    af: number | null;
    eliminated: boolean;
    afLabel: string;
}) {
    return (
        <ChartContainer config={config} className="h-52 w-full">
            <LineChart data={data} margin={{ top: 10, right: 20, left: 0, bottom: 4 }}>
                <CartesianGrid strokeDasharray="3 3" vertical={false} />
                <XAxis dataKey="ciclo" fontSize={11} interval="preserveStartEnd" minTickGap={24} />
                <YAxis fontSize={11} width={45} />
                <ChartTooltip content={<ChartTooltipContent />} />
                <Line
                    type="linear"
                    dataKey="minimo"
                    name="Nota de corte"
                    style={{ stroke: 'var(--info)' }}
                    stroke="var(--info)"
                    strokeWidth={2.5}
                    dot={{
                        r: 4,
                        fill: 'var(--card)',
                        stroke: 'var(--info)',
                        strokeWidth: 2
                    }}
                />
                <Line
                    type="linear"
                    dataKey="maximo"
                    name="Máxima aprovada"
                    style={{ stroke: 'var(--muted-foreground)' }}
                    stroke="var(--muted-foreground)"
                    strokeDasharray="4 4"
                    strokeWidth={1.5}
                    dot={{
                        r: 2.5,
                        fill: 'var(--card)',
                        stroke: 'var(--muted-foreground)'
                    }}
                />
                {af !== null && !eliminated && (
                    <ReferenceLine
                        y={af}
                        style={{ stroke: 'var(--success)' }}
                        stroke="var(--success)"
                        strokeWidth={2}
                        strokeDasharray="5 3"
                        label={{
                            value: afLabel,
                            fill: 'var(--success)',
                            fontSize: 11,
                            position: 'insideTopRight'
                        }}
                    />
                )}
            </LineChart>
        </ChartContainer>
    );
}
