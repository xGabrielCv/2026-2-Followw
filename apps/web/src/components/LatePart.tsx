import type { ReactNode } from 'react';

import { useHydrated } from '@tanstack/react-router';
import { startTransition, Suspense, useEffect, useState } from 'react';

/**
 * Parte da tela que chega num arquivo separado. Se o servidor a desenhasse, a primeira atualização
 * da tela antes de o arquivo chegar a apagaria e a desenharia de novo, mudando tudo de lugar
 * debaixo do dedo. Por isso o servidor manda só o aviso, com o tamanho do que vem depois.
 */
export function LatePart({
    placeholder = null,
    children
}: {
    placeholder?: ReactNode;
    children: ReactNode;
}) {
    const [arriving, setArriving] = useState(useHydrated());
    // em transição, o aviso fica até a parte chegar, sem os 300 ms que o React espera ao trocar um
    // `fallback` recém-mostrado
    useEffect(() => startTransition(() => setArriving(true)), []);
    return <Suspense fallback={placeholder}>{arriving ? children : placeholder}</Suspense>;
}
