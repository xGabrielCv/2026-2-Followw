import { LazyMotion, MotionConfig } from 'motion/react';
import { useCallback, useState } from 'react';

import { MissingWindow } from '#/components/late';
import { untilReload } from '#/lib/chunk-reload';
import { ease } from '#/lib/motion';

type Features = typeof import('#/lib/motion-features').default;

/** A animação do Wrapped carrega só quando a experiência abre; o resto do app não a usa. */
export function WrappedMotion({ children }: { children: React.ReactNode }) {
    const [missing, setMissing] = useState(false);
    // sem a animação nenhuma cena avança: a abertura ficaria carregando para sempre
    const load = useCallback(
        () =>
            import('#/lib/motion-features')
                .then((module) => module.default)
                .then((features) => untilReload(features))
                .catch(() => {
                    setMissing(true);
                    return new Promise<Features>(() => {});
                }),
        []
    );
    return (
        <LazyMotion features={load} strict>
            <MotionConfig reducedMotion="user" transition={{ duration: 0.25, ease }}>
                {children}
            </MotionConfig>
            <MissingWindow open={missing} onClose={() => setMissing(false)} />
        </LazyMotion>
    );
}
