import { describe, expect, test } from 'bun:test';
import { renderToStaticMarkup } from 'react-dom/server';

import { ChartContainer, ChartTooltipContent } from '#/components/ui/chart';

describe('balão dos gráficos', () => {
    test('escreve o número com vírgula em qualquer idioma do aparelho, separado do rótulo', () => {
        const html = renderToStaticMarkup(
            <ChartContainer config={{ maximo: { label: 'Máxima aprovada' } }}>
                <ChartTooltipContent
                    active
                    payload={[
                        {
                            name: 'maximo',
                            dataKey: 'maximo',
                            value: 27.527,
                            payload: {},
                            graphicalItemId: 'maximo'
                        }
                    ]}
                />
            </ChartContainer>
        );
        expect(html).toContain('Máxima aprovada');
        expect(html).toContain('>27,527<');
        expect(html).toContain('justify-between gap-3');
    });
});
