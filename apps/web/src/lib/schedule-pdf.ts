import type { GridSemester } from '#/lib/planned-schedule';

import { GRID_DAYS } from '#/lib/planned-schedule';
import { describeSchedule } from '#/lib/schedule';
import { compactGridRows } from '#/lib/weekly-timeline';

const MARGIN = 36;
const ROW_HEIGHT = 30;
const DAYS = ['Horários', ...GRID_DAYS.map(({ label }) => label)];

export async function createSchedulePdf(
    sections: readonly GridSemester[],
    name = 'Minha grade'
): Promise<Blob> {
    if (!sections.length) throw new Error('Adicione turmas antes de baixar a grade.');
    const { jsPDF } = await import('jspdf');
    const pdf = new jsPDF({
        orientation: 'landscape',
        format: 'a4',
        unit: 'pt',
        compress: true,
        putOnlyUsedFonts: true
    });
    const width = pdf.internal.pageSize.getWidth() - 2 * MARGIN;
    const bottom = pdf.internal.pageSize.getHeight() - MARGIN;
    const columnWidth = width / DAYS.length;
    let y = MARGIN;

    for (const [index, { semester, classes, rows, hours }] of sections.entries()) {
        const pageHeading = (newPage: boolean) => {
            if (newPage) pdf.addPage();
            pdf.setFontSize(16).setFont('helvetica', 'bold');
            pdf.text(name, MARGIN, MARGIN, { maxWidth: width });
            pdf.setFontSize(10).setFont('helvetica', 'normal');
            pdf.text(`Semestre ${semester} · ${hours} h`, MARGIN, MARGIN + 24);
            y = MARGIN + 40;
        };
        const tableHeading = () => {
            pdf.setFont('helvetica', 'bold');
            DAYS.forEach((label, column) => {
                const x = MARGIN + column * columnWidth;
                pdf.rect(x, y, columnWidth, ROW_HEIGHT);
                pdf.text(label, x + columnWidth / 2, y + 18, { align: 'center' });
            });
            pdf.setFont('helvetica', 'normal');
            y += ROW_HEIGHT;
        };
        pageHeading(index > 0);
        if (rows.length) tableHeading();
        for (const { start, end, cells, omitted } of compactGridRows(rows)) {
            if (y + ROW_HEIGHT > bottom) {
                pageHeading(true);
                tableHeading();
            }
            pdf.rect(MARGIN, y, columnWidth, ROW_HEIGHT);
            pdf.text(`${start}–${end}`, MARGIN + columnWidth / 2, y + 18, { align: 'center' });
            if (omitted) {
                pdf.rect(MARGIN + columnWidth, y, width - columnWidth, ROW_HEIGHT);
                pdf.text('Intervalo sem aulas', MARGIN + columnWidth + 8, y + 18);
            } else {
                cells.forEach((entry, column) => {
                    const x = MARGIN + (column + 1) * columnWidth;
                    pdf.rect(x, y, columnWidth, ROW_HEIGHT);
                    if (entry) {
                        pdf.text([entry.code, `T${entry.number}`], x + columnWidth / 2, y + 12, {
                            align: 'center'
                        });
                    }
                });
            }
            y += ROW_HEIGHT;
        }

        if (y + 38 > bottom) pageHeading(true);
        pdf.setFont('helvetica', 'bold').text('Turmas selecionadas', MARGIN, y + 20);
        pdf.setFont('helvetica', 'normal');
        y += 36;
        for (const item of classes) {
            const lines = [
                `${item.code} · T${item.number} · ${item.name}`,
                describeSchedule(item.schedule) || 'Horário a definir',
                item.room,
                item.professors.map(({ name: professor }) => professor).join(', ')
            ].filter((line): line is string => !!line);
            for (const text of lines) {
                const wrapped: string[] = pdf.splitTextToSize(text, width);
                for (const line of wrapped) {
                    if (y + 14 > bottom) pageHeading(true);
                    pdf.text(line, MARGIN, y);
                    y += 14;
                }
            }
            y += 8;
        }
    }

    return pdf.output('blob');
}
