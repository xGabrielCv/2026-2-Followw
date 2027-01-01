import { expect, test } from 'bun:test';
import { renderToStaticMarkup } from 'react-dom/server';

import {
    GraduationEstimateNotice,
    SectionEstimateNotice
} from '#/components/graduation/GraduationNotice';

const text = (markup: string) => markup.replaceAll(/<[^>]+>/g, '').replaceAll(/\s+/g, ' ');

test('a seção traz o mesmo aviso da entrada, recolhido numa linha', () => {
    const full = text(renderToStaticMarkup(<GraduationEstimateNotice />));
    const markup = renderToStaticMarkup(<SectionEstimateNotice />);
    const limits = full.replace('Ferramenta de estimativa: ', '');

    expect(limits).toContain(
        'mínimo de integralização como 70% para TCC ou Estágio Supervisionado'
    );
    expect(text(markup)).toContain(limits);
    expect(markup).toContain('<details');
    expect(markup).not.toContain('<details open');
    expect(markup).toContain('aria-label="Aviso de estimativa"');
    // nada de espaço antes da vírgula depois do negrito
    expect(full).not.toMatch(/ ,/);
});
