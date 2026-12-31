import type { ReactNode } from 'react';

import { LoadingText } from '#/components/LoadingText';
import { SectionHeader } from '#/components/SectionHeader';
import { Card, CardContent } from '#/components/ui/card';

export function NewsFrame({ children }: { children: ReactNode }) {
    return (
        <section aria-label="Últimas notícias">
            <SectionHeader title="Últimas notícias" />
            {/* a mesma altura do começo ao fim: a agenda, logo abaixo, não sai do lugar */}
            <div className="flex min-h-42 flex-col gap-2">{children}</div>
        </section>
    );
}

export function NewsMessage({ children, className }: { children: ReactNode; className?: string }) {
    return (
        <Card size="sm" className={className}>
            <CardContent className="text-sm text-muted-foreground">{children}</CardContent>
        </Card>
    );
}

/** Da altura do carrossel: as notícias entram sem empurrar a agenda. */
export function NewsLoading({ children = 'Carregando notícias...' }: { children?: string }) {
    return (
        <NewsMessage className="min-h-42">
            <LoadingText>{children}</LoadingText>
        </NewsMessage>
    );
}
