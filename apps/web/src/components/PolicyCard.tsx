import type { LucideIcon } from 'lucide-react';
import type { ReactNode } from 'react';

import { Card, CardContent, CardHeader, CardTitle } from '#/components/ui/card';

/** O cartão de um assunto sobre dados: o mesmo na política, nos termos e em "Por que pedimos a senha". */
export function PolicyCard({
    icon: Icon,
    title,
    children
}: {
    icon: LucideIcon;
    title: string;
    children: ReactNode;
}) {
    return (
        <Card size="sm">
            <CardHeader>
                <CardTitle>
                    <h3 className="flex items-center gap-2 text-sm font-semibold">
                        <Icon className="size-4 shrink-0 text-primary" aria-hidden="true" />
                        {title}
                    </h3>
                </CardTitle>
            </CardHeader>
            <CardContent className="flex flex-col gap-2 text-sm leading-relaxed text-muted-foreground">
                {children}
            </CardContent>
        </Card>
    );
}
