import { Calculator } from 'lucide-react';
import { Suspense, useState } from 'react';

import { late, MissingWindow } from '#/components/late';
import { formatScore, scoreSummary } from '#/lib/classroom-scores';
import { useClassroomScores } from '#/queries/classroom-scores';

const ClassroomScoresDialog = late(
    () =>
        import('#/components/classroom/ClassroomScoresDialog').then(
            (module) => module.ClassroomScoresDialog
        ),
    ({ open, onOpenChange }) => <MissingWindow open={open} onClose={() => onOpenChange(false)} />
);

/** Linha que abre a conta de notas da turma, com a média do que já saiu. */
export function ClassroomScores({
    id,
    subject,
    planned
}: {
    id: string;
    subject: string;
    /** Avaliações do plano de ensino, para não digitar os nomes. */
    planned: string[];
}) {
    const { items, save } = useClassroomScores(id);
    const [open, setOpen] = useState(false);
    // a primeira abertura carrega a janela; depois ela fica para a animação de fechar
    const [loaded, setLoaded] = useState(false);
    const { average } = scoreSummary(items);

    return (
        <>
            <button
                type="button"
                aria-haspopup="dialog"
                onClick={() => {
                    setLoaded(true);
                    setOpen(true);
                }}
                className="flex min-h-11 w-full items-center gap-3 rounded-lg py-3 text-left text-sm font-semibold transition-colors outline-none hover:text-primary focus-visible:ring-3 focus-visible:ring-ring/50"
            >
                <Calculator aria-hidden="true" className="size-4 shrink-0 text-primary" />
                <span className="min-w-0 flex-1">Calculadora de notas</span>
                <span className="shrink-0 text-xs font-medium text-muted-foreground tabular-nums">
                    {average === null ? 'Calcular' : `Média ${formatScore(average)}`}
                </span>
            </button>
            {loaded && (
                <Suspense fallback={null}>
                    <ClassroomScoresDialog
                        open={open}
                        onOpenChange={setOpen}
                        subject={subject}
                        items={items}
                        planned={planned}
                        onSave={save}
                    />
                </Suspense>
            )}
        </>
    );
}
