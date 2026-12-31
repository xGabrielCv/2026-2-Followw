import { QrCode, RefreshCw } from 'lucide-react';

import { LoadingText } from '#/components/LoadingText';
import { Button } from '#/components/ui/button';
import { Card, CardContent } from '#/components/ui/card';

/** Guarda o lugar de "Minha conta", igual a ela enquanto o saldo não chega. */
export function AccountPlaceholder() {
    return (
        <section
            className="mt-4 flex flex-col gap-3 desk:mt-0"
            aria-label="Minha conta"
            aria-busy="true"
        >
            <div className="flex items-center justify-between px-1">
                <h2 className="text-lg font-extrabold text-foreground">Minha conta</h2>
                <Button variant="ghost" size="xs" disabled className="text-primary">
                    <RefreshCw className="size-4" aria-hidden="true" />
                    Atualizar
                </Button>
            </div>
            <Card>
                <CardContent>
                    <div className="flex items-center justify-between gap-2">
                        <div className="text-xs text-muted-foreground">
                            <LoadingText>Carregando o saldo e o extrato...</LoadingText>
                        </div>
                        <Button
                            variant="outline"
                            size="icon-sm"
                            disabled
                            className="size-10 rounded-xl"
                            aria-label="Ver QR code da carteirinha"
                        >
                            <QrCode className="size-6" aria-hidden="true" />
                        </Button>
                    </div>
                </CardContent>
            </Card>
        </section>
    );
}
