import { flushSync } from 'react-dom';

import { type Theme, applyTheme, saveTheme } from '#/lib/theme';

/** Troca o tema abrindo um círculo a partir de `origin`, se o aparelho e a pessoa permitirem. */
export function changeTheme(next: Theme, origin: Element | null) {
    const commit = () => {
        flushSync(() => saveTheme(next));
        applyTheme(next);
    };
    const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (!origin || !document.startViewTransition || reduceMotion) return commit();

    const rect = origin.getBoundingClientRect();
    const x = rect.left + rect.width / 2;
    const y = rect.top + rect.height / 2;
    const radius = Math.hypot(Math.max(x, innerWidth - x), Math.max(y, innerHeight - y));
    const transition = document.startViewTransition(commit);
    void transition.ready.then(() =>
        document.documentElement.animate(
            { clipPath: [`circle(0 at ${x}px ${y}px)`, `circle(${radius}px at ${x}px ${y}px)`] },
            {
                duration: 500,
                easing: 'ease-in-out',
                pseudoElement: '::view-transition-new(root)'
            }
        )
    );
}
