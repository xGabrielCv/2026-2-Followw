import { LazyMotion, MotionConfig } from 'motion/react';

import { ease } from '#/lib/motion';

const loadFeatures = () => import('#/lib/motion-features').then((module) => module.default);

/** A animação do Wrapped carrega só quando a experiência abre; o resto do app não a usa. */
export function WrappedMotion({ children }: { children: React.ReactNode }) {
    return (
        <LazyMotion features={loadFeatures} strict>
            <MotionConfig reducedMotion="user" transition={{ duration: 0.25, ease }}>
                {children}
            </MotionConfig>
        </LazyMotion>
    );
}
