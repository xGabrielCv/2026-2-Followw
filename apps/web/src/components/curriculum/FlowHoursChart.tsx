import { Bar, BarChart, CartesianGrid, XAxis, YAxis } from 'recharts';

import { ChartContainer, ChartTooltip, ChartTooltipContent } from '#/components/ui/chart';

const number = new Intl.NumberFormat('pt-BR');
const hoursChart = { hours: { label: 'Horas aprovadas', color: 'var(--color-primary)' } };

export function FlowHoursChart({ data }: { data: { semester: string; hours: number }[] }) {
    return (
        <ChartContainer config={hoursChart} className="aspect-auto h-40 w-full">
            <BarChart data={data} margin={{ top: 4 }}>
                <CartesianGrid vertical={false} strokeDasharray="3 3" />
                <XAxis dataKey="semester" tickLine={false} axisLine={false} />
                <YAxis hide />
                <ChartTooltip
                    content={
                        <ChartTooltipContent
                            formatter={(value) => `${number.format(Number(value))}h`}
                        />
                    }
                />
                <Bar
                    dataKey="hours"
                    fill="var(--color-hours)"
                    radius={[4, 4, 0, 0]}
                    isAnimationActive={false}
                />
            </BarChart>
        </ChartContainer>
    );
}
