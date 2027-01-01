import { beforeEach, expect, test } from 'bun:test';

import { ignoreSecondTap } from '#/lib/second-tap';

import { useDom } from '../helpers/dom';

useDom();

let clicks: string[];
let under: Element | null;
beforeEach(() => {
    clicks = [];
    document.body.innerHTML =
        '<button id="enviar">Enviar</button><button id="cancelar">Cancelar</button>';
    document.elementFromPoint = () => under;
    for (const button of document.querySelectorAll('button'))
        button.addEventListener('click', () => clicks.push(button.id));
});

const at = (id: string) => document.querySelector(`#${id}`)!;
function tap(
    target: Element,
    timeStamp: number,
    x = 100,
    y = 100,
    { detail = 1, pointerType = 'touch' } = {}
) {
    for (const type of detail ? ['pointerdown', 'mousedown', 'click'] : ['click']) {
        const event = new Event(type, { bubbles: true, cancelable: true });
        const values = { timeStamp, clientX: x, clientY: y, detail, pointerType };
        for (const [key, value] of Object.entries(values))
            Object.defineProperty(event, key, { value });
        target.dispatchEvent(event);
    }
}

test('o segundo toque não acerta o que surgiu no lugar do botão', () => {
    const stop = ignoreSecondTap();
    under = at('enviar');
    tap(at('enviar'), 1000);
    // o botão encolheu e "Cancelar" deslizou para baixo do dedo
    under = at('cancelar');
    tap(at('cancelar'), 1150, 104, 98);
    expect(clicks).toEqual(['enviar']);
    // depois do toque duplo, tudo volta a valer
    tap(at('cancelar'), 1900);
    expect(clicks).toEqual(['enviar', 'cancelar']);
    stop();
});

test('tocar rápido no mesmo botão, em outro lugar ou pelo teclado continua valendo', () => {
    const stop = ignoreSecondTap();
    under = at('enviar');
    tap(at('enviar'), 1000);
    tap(at('enviar'), 1100);
    // o vizinho, com o primeiro botão ainda no lugar dele
    tap(at('cancelar'), 1200, 115, 100);
    under = at('cancelar');
    tap(at('enviar'), 1300, 300, 300);
    tap(at('cancelar'), 1400, 300, 300, { detail: 0 });
    expect(clicks).toEqual(['enviar', 'enviar', 'cancelar', 'enviar', 'cancelar']);
    stop();
});

test('com o mouse, levar o ponteiro a outro botão já não é duplo clique', () => {
    const stop = ignoreSecondTap();
    const mouse = { pointerType: 'mouse' };
    under = at('enviar');
    tap(at('enviar'), 1000, 100, 100, mouse);
    under = at('cancelar');
    tap(at('cancelar'), 1100, 102, 101, mouse);
    expect(clicks).toEqual(['enviar']);
    under = at('enviar');
    tap(at('enviar'), 2000, 100, 100, mouse);
    under = at('cancelar');
    tap(at('cancelar'), 2100, 112, 100, mouse);
    expect(clicks).toEqual(['enviar', 'enviar', 'cancelar']);
    stop();
});
