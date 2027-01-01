import { Suspense } from 'react';

import { late } from '#/components/late';

// em texto puro, a novidade continua legível
const Markdown = late(() => import('#/lib/markdown').then((module) => module.Markdown), PlainText);

function PlainText({ children }: { children: string }) {
    return <p className="text-sm whitespace-pre-wrap">{children}</p>;
}

/** Markdown para o que aparece em todas as telas: o leitor só é baixado quando há texto a mostrar. */
export function LazyMarkdown({ children }: { children: string }) {
    return (
        <Suspense fallback={<PlainText>{children}</PlainText>}>
            <Markdown>{children}</Markdown>
        </Suspense>
    );
}
