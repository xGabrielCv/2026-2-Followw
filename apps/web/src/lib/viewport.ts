/** Mantém páginas e janelas dentro da área visível, inclusive com teclado virtual e zoom. */
export function observeViewport() {
    const viewport = window.visualViewport;
    const root = document.documentElement;
    const update = () => {
        root.style.setProperty(
            '--app-viewport-height',
            `${viewport?.height ?? window.innerHeight}px`
        );
        root.style.setProperty('--app-viewport-width', `${viewport?.width ?? window.innerWidth}px`);
        root.style.setProperty('--app-viewport-left', `${viewport?.offsetLeft ?? 0}px`);
        root.style.setProperty('--app-viewport-top', `${viewport?.offsetTop ?? 0}px`);
    };
    const revealField = () => {
        const field = document.activeElement;
        if (!field?.matches('input, textarea, [contenteditable="true"]')) return;

        const panel = field.closest('.viewport-dialog, [data-slot="drawer-content"]');
        const bounds = panel?.getBoundingClientRect();
        const top = viewport?.offsetTop ?? 0;
        const bottom = top + (viewport?.height ?? window.innerHeight);
        const rect = field.getBoundingClientRect();
        if (rect.top < (bounds?.top ?? top) || rect.bottom > (bounds?.bottom ?? bottom)) {
            if (panel && bounds) {
                panel.scrollTop += (rect.top + rect.bottom - bounds.top - bounds.bottom) / 2;
            } else {
                field.scrollIntoView({ block: 'center', inline: 'nearest', behavior: 'instant' });
            }
        }
    };
    let frame = 0;
    let settled = 0;
    const cancelReveal = () => {
        window.cancelAnimationFrame(frame);
        window.clearTimeout(settled);
    };
    const resize = () => {
        update();
        cancelReveal();
        frame = window.requestAnimationFrame(revealField);
        // O navegador pode reposicionar o campo ao concluir a animação do teclado.
        settled = window.setTimeout(revealField, 300);
    };
    update();
    window.addEventListener('touchstart', cancelReveal, { passive: true });
    viewport?.addEventListener('resize', resize);
    viewport?.addEventListener('scroll', update);
    window.addEventListener('resize', resize);
    return () => {
        cancelReveal();
        window.removeEventListener('touchstart', cancelReveal);
        viewport?.removeEventListener('resize', resize);
        viewport?.removeEventListener('scroll', update);
        window.removeEventListener('resize', resize);
        root.style.removeProperty('--app-viewport-height');
        root.style.removeProperty('--app-viewport-top');
        root.style.removeProperty('--app-viewport-width');
        root.style.removeProperty('--app-viewport-left');
    };
}
