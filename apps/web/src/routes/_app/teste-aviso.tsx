import { useQuery } from '@tanstack/react-query';
import { createFileRoute } from '@tanstack/react-router';
import { BellRing } from 'lucide-react';
import { useState } from 'react';

import type { MonitorState } from '#/lib/seat-monitor';

import { HeaderBar, HeaderTitle } from '#/components/HeaderBar';
import { LoadingText } from '#/components/LoadingText';
import { Button } from '#/components/ui/button';
import { Card } from '#/components/ui/card';
import { receiveTests, request, stopReceivingTests } from '#/lib/seat-monitor';

/** Só no ambiente local: o aparelho aceita receber o aviso de teste disparado pelo painel. */
export const Route = createFileRoute('/_app/teste-aviso')({
    staticData: {
        header: () => (
            <HeaderBar>
                <HeaderTitle>Teste de aviso</HeaderTitle>
            </HeaderBar>
        )
    },
    component: TestPage
});

function TestPage() {
    const state = useQuery({
        queryKey: ['seat-monitor', 'state'],
        queryFn: () => request<MonitorState>('')
    });
    const [busy, setBusy] = useState(false);
    const [message, setMessage] = useState('');
    if (!state.data) return <LoadingText className="justify-center">Carregando...</LoadingText>;
    const { keys } = state.data;

    const run = async (action: () => Promise<void>, done: string) => {
        setBusy(true);
        setMessage('');
        try {
            await action();
            setMessage(done);
        } catch (error) {
            setMessage(error instanceof Error ? error.message : 'Não foi possível concluir.');
        }
        setBusy(false);
    };

    return (
        <Card className="gap-3 p-4">
            <p className="text-sm">
                Toque em "Receber testes", permita as notificações e feche o navegador. Depois envie
                o aviso pelo painel, em "Outros aparelhos".
            </p>
            <p className="text-xs text-muted-foreground">
                Nada identifica você: só o endereço lacrado fica na memória deste computador, por
                até 24 h.
            </p>
            <Button
                disabled={busy || !keys}
                onClick={() =>
                    void run(
                        () => receiveTests(keys!),
                        'Pronto. Este aparelho vai receber os testes.'
                    )
                }
            >
                <BellRing aria-hidden="true" />
                Receber testes
            </Button>
            <Button
                variant="outline"
                disabled={busy || !keys}
                onClick={() =>
                    void run(
                        () => stopReceivingTests(keys!),
                        'Este aparelho não recebe mais testes.'
                    )
                }
            >
                Parar de receber
            </Button>
            {message && <output className="text-sm">{message}</output>}
        </Card>
    );
}
