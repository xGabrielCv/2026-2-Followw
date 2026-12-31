import { lazy, Suspense } from 'react';

// Fica na raiz do app, sem limite de erro próprio: sem o plano B, um pedaço de JS que não baixou
// trocaria a página inteira pela tela de erro. Em texto puro, a novidade continua legível.
const Markdown = lazy(() =>
    import('#/lib/markdown').then(
        (module) => ({ default: module.Markdown }),
        () => ({ default: PlainText })
    )
);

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
