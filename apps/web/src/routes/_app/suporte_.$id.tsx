import { createFileRoute, Link } from '@tanstack/react-router';

import { BackHeader } from '#/components/HeaderBar';
import { TicketThread } from '#/components/support/TicketThread';
import { buttonVariants } from '#/components/ui/button';
import { useOwnTickets } from '#/queries/support';

export const Route = createFileRoute('/_app/suporte_/$id')({
    head: () => ({ meta: [{ title: 'Chamado | Followw' }] }),
    staticData: {
        header: () => <BackHeader to="/suporte" title="Chamado" />
    },
    component: TicketPage
});

function TicketPage() {
    const { id } = Route.useParams();
    const own = useOwnTickets().find((ticket) => ticket.id === id);
    if (!own)
        return (
            <div className="flex flex-col gap-3 rounded-2xl bg-card p-6 text-center">
                <p className="text-sm font-semibold">Este aparelho não tem a chave deste chamado</p>
                <p className="text-sm text-muted-foreground">
                    Use o código de recuperação para abrir um chamado em outro aparelho.
                </p>
                <Link to="/suporte" className={buttonVariants({ variant: 'outline' })}>
                    Voltar ao suporte
                </Link>
            </div>
        );
    return <TicketThread id={id} secret={own.key} />;
}
