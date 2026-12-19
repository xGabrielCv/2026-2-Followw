import { Download, FileText } from 'lucide-react';
import { useState } from 'react';

import type { GridSemester } from '#/lib/planned-schedule';

import { Button } from '#/components/ui/button';
import { saveFile } from '#/lib/download';

export function ScheduleExport({
    grid,
    name,
    includeImage = false
}: {
    grid: GridSemester[];
    name?: string;
    includeImage?: boolean;
}) {
    const [exporting, setExporting] = useState<'pdf' | 'png'>();
    const [failed, setFailed] = useState(false);

    const download = async (format: 'pdf' | 'png') => {
        setExporting(format);
        setFailed(false);
        try {
            const file =
                format === 'pdf'
                    ? await (await import('#/lib/schedule-pdf')).createSchedulePdf(grid, name)
                    : await (await import('#/lib/schedule-image')).createSchedulePng(grid);
            const semester = grid.length === 1 ? `-${grid[0].semester}` : '';
            saveFile(
                file,
                format === 'pdf' ? `minha-grade-followw${semester}.pdf` : 'minha-grade-followw.png'
            );
        } catch {
            setFailed(true);
        } finally {
            setExporting(undefined);
        }
    };

    return (
        <div className="flex flex-col gap-2">
            <div className="flex flex-wrap gap-2">
                <Button
                    variant="outline"
                    disabled={!grid.length || !!exporting}
                    onClick={() => void download('pdf')}
                >
                    <FileText aria-hidden="true" />
                    {exporting === 'pdf' ? 'Gerando PDF…' : 'Baixar PDF'}
                </Button>
                {includeImage && (
                    <Button
                        variant="outline"
                        disabled={!grid.length || !!exporting}
                        onClick={() => void download('png')}
                    >
                        <Download aria-hidden="true" />
                        {exporting === 'png' ? 'Gerando imagem…' : 'Baixar imagem'}
                    </Button>
                )}
            </div>
            {failed && (
                <p role="alert" className="text-sm text-destructive">
                    Não foi possível baixar a grade. Tente novamente.
                </p>
            )}
        </div>
    );
}
