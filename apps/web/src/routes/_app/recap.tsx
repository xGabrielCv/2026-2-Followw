import { createFileRoute, Link } from '@tanstack/react-router';

import type { Recap } from '#/lib/recap/build';

import { BackHeader } from '#/components/HeaderBar';
import { RecapCards } from '#/components/recap/RecapCards';
import { useRecap } from '#/lib/recap/use-recap';
import { useAppConfig } from '#/queries/app-config';

export const Route = createFileRoute('/_app/recap')({
    head: () => ({ meta: [{ title: 'Recap do mês | Followw' }] }),
    validateSearch: (search: Record<string, unknown>): { exemplo?: boolean } =>
        search.exemplo ? { exemplo: true } : {},
    staticData: { header: () => <BackHeader to="/" title="Recap do mês" /> },
    component: RecapPage
});

/** Dados inventados, para ver o formato (e tirar print) sem expor ninguém. */
const SAMPLE: Recap = {
    month: '2026-10',
    subjects: [
        { name: 'Estruturas de Dados', hours: 16 },
        { name: 'Cálculo 2', hours: 15 },
        { name: 'Métodos de Desenvolvimento de Software', hours: 14 },
        { name: 'Física 1', hours: 13 }
    ],
    days: 19,
    hours: 58,
    busiestWeekday: 2,
    shifts: { morning: 22, afternoon: 36, night: 0 },
    holidays: ['Nossa Senhora Aparecida'],
    attendance: { percentage: 92, presences: 48, absences: 4 }
};

const ALL_CARDS = {
    card_summary: true,
    card_rhythm: true,
    card_attendance: true,
    card_subjects: true
};

function RecapPage() {
    const { exemplo } = Route.useSearch();
    const { recapConfig } = useAppConfig();
    const { window, recap, loading, failed } = useRecap(!exemplo);
    const shown = exemplo ? SAMPLE : recap;

    let message: string | null = null;
    if (!shown && !loading) {
        if (failed) message = 'Não foi possível carregar as suas turmas. Tente de novo.';
        else if (!window?.open) message = 'Nenhum recap disponível agora.';
        else message = 'Não há aulas suas neste mês para resumir.';
    }

    return (
        <div className="mx-auto flex w-full max-w-md flex-col gap-4">
            {exemplo && (
                <p className="text-sm text-muted-foreground">Exemplo com dados inventados.</p>
            )}
            {loading && <output>Montando o seu resumo...</output>}
            {shown && <RecapCards recap={shown} cards={recapConfig ?? ALL_CARDS} />}
            {message && (
                <>
                    <p className="text-sm text-muted-foreground">{message}</p>
                    <Link to="/" className="text-sm font-semibold text-primary">
                        Voltar ao início
                    </Link>
                </>
            )}
        </div>
    );
}
