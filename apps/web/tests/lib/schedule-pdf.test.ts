import { expect, test } from 'bun:test';
import { inflateSync } from 'node:zlib';

import type { PlannedClass } from '#/lib/planned-schedule';

import { weeklyGrid } from '#/lib/planned-schedule';
import { createSchedulePdf } from '#/lib/schedule-pdf';

const item: PlannedClass = {
    code: 'FGA0108',
    name: 'Matemática Discreta 2',
    semester: '2027.1',
    number: '01',
    hours: 60,
    schedule: '35T23',
    room: 'FCTE - I2',
    professors: []
};

test('gera um PDF A4 e pagina uma grade longa', async () => {
    const short = await createSchedulePdf(weeklyGrid([item]));
    const long = await createSchedulePdf(
        weeklyGrid(
            Array.from({ length: 24 }, (_, index) => ({ ...item, code: `FGA${100 + index}` }))
        )
    );
    expect(short.type).toBe('application/pdf');
    const shortContent = Buffer.from(await short.arrayBuffer()).toString('latin1');
    expect(shortContent.startsWith('%PDF-')).toBe(true);
    const mediaBox = /\/MediaBox \[0 0 ([\d.]+) ([\d.]+)\]/.exec(shortContent);
    expect(Number(mediaBox?.[1])).toBeCloseTo(841.89);
    expect(Number(mediaBox?.[2])).toBeCloseTo(595.28);
    expect(shortContent.match(/\/Type \/Page\b/g)).toHaveLength(1);
    const stream = /\/Filter \/FlateDecode\n>>\nstream\n([\s\S]+?)\nendstream/.exec(shortContent);
    const pdfText = inflateSync(Buffer.from(stream?.[1] ?? '', 'latin1')).toString('latin1');
    expect(pdfText).toContain('Matemática Discreta 2');
    expect(pdfText).toContain('FCTE - I2');
    expect((await long.text()).match(/\/Type \/Page\b/g)?.length).toBeGreaterThan(1);
});
