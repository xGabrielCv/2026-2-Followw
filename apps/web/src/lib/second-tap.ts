const DOUBLE_TAP = 350;
// o dedo volta perto de onde estava; o mouse, num duplo clique, não sai do lugar
const FINGER = 24;
const MOUSE = 6;
const CONTROLS =
    'button, a, input, label, select, summary, [role="button"], [role="tab"], [role="switch"]';
const PRESS = ['mousedown', 'pointerup', 'mouseup', 'touchstart', 'touchend', 'click'] as const;

function stop(event: Event) {
    event.stopImmediatePropagation();
    if (event.cancelable && !event.type.startsWith('touch')) event.preventDefault();
}

/**
 * Quem toca duas vezes por hábito acerta, na segunda, o que surgiu no lugar do botão: a janela
 * recém-aberta fechava, a confirmação sumia e "Cancelar" ia parar debaixo do dedo. O segundo toque só
 * vale se o botão do primeiro ainda estiver ali; repetir no mesmo botão continua funcionando.
 */
export function ignoreSecondTap() {
    let last: { control: Element; x: number; y: number; at: number } | undefined;
    let ignoring = false;
    const press = (event: PointerEvent) => {
        const { clientX: x, clientY: y, pointerType, target } = event;
        ignoring =
            last !== undefined &&
            event.timeStamp - last.at < DOUBLE_TAP &&
            Math.hypot(x - last.x, y - last.y) < (pointerType === 'mouse' ? MOUSE : FINGER) &&
            !last.control.contains(document.elementFromPoint(last.x, last.y));
        if (ignoring && last) {
            last.at = event.timeStamp;
            stop(event);
            return;
        }
        const control = target instanceof Element ? target.closest(CONTROLS) : null;
        last = control ? { control, x, y, at: event.timeStamp } : undefined;
    };
    const follow = (event: Event) => {
        // teclado e leitor de tela acionam sem toque: `detail` é zero
        if (ignoring && !(event.type === 'click' && 'detail' in event && event.detail === 0))
            stop(event);
    };
    const options = { capture: true } as const;
    window.addEventListener('pointerdown', press, options);
    for (const type of PRESS)
        window.addEventListener(type, follow, { capture: true, passive: type.startsWith('touch') });
    return () => {
        window.removeEventListener('pointerdown', press, options);
        for (const type of PRESS) window.removeEventListener(type, follow, options);
    };
}
