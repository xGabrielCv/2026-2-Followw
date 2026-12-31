import { useHydrated } from '@tanstack/react-router';
import { type Ref, useImperativeHandle, useLayoutEffect, useRef, useState } from 'react';

type Field = HTMLInputElement | HTMLTextAreaElement;

const TEXT_TYPES = new Set(['text', 'search', 'password', 'email', 'tel', 'url', 'textarea']);

const isField = (target: EventTarget | null): target is Field =>
    target instanceof HTMLInputElement ||
    (typeof HTMLTextAreaElement !== 'undefined' && target instanceof HTMLTextAreaElement);

// o que o navegador acabou de escrever, anotado antes de o React ouvir o aviso
let arriving: { field: Field; text: string; start: number | null; end: number | null } | undefined;
const watched = new WeakSet<Window>();

function watchTyping() {
    if (typeof window === 'undefined' || watched.has(window)) return;
    watched.add(window);
    window.addEventListener(
        'input',
        ({ target }) => {
            arriving = isField(target)
                ? {
                      field: target,
                      text: target.value,
                      start: target.selectionStart,
                      end: target.selectionEnd
                  }
                : undefined;
        },
        { capture: true, passive: true }
    );
}

/** Escreve pelo caminho do navegador, para o React perceber que o valor mudou. */
function write(field: Field, text: string, start: number | null, end: number | null) {
    const proto =
        field instanceof HTMLInputElement
            ? HTMLInputElement.prototype
            : HTMLTextAreaElement.prototype;
    Object.getOwnPropertyDescriptor(proto, 'value')?.set?.call(field, text);
    if (field.type !== 'email') field.setSelectionRange(start, end);
}

/**
 * O React ouve cada digitação em duas etapas e pode redesenhar o campo entre elas, com o valor
 * antigo: na segunda etapa já não há o que avisar, e o texto some. Só acontece com o que chega de
 * uma vez logo que a tela abre, como a senha preenchida pelo aparelho.
 */
function keepArriving({ currentTarget }: Event) {
    const typed = arriving;
    arriving = undefined;
    if (!typed || typed.field !== currentTarget || typed.field.value === typed.text) return;
    write(typed.field, typed.text, typed.start, typed.end);
}

/**
 * O campo vem pronto do servidor e aceita digitação antes de o código da tela chegar. O React não
 * avisa o que foi escrito nesse intervalo, e o texto sumia na mudança seguinte. Aqui ele é contado
 * como se tivesse acabado de ser digitado.
 */
export function useTypedBeforeLoad<T extends Field>(ref: Ref<T> | undefined) {
    const own = useRef<T>(null);
    useImperativeHandle(ref, () => own.current!);
    const hydrated = useHydrated();
    const [fromServer] = useState(() => {
        watchTyping();
        return !hydrated;
    });
    useLayoutEffect(() => {
        const field = own.current;
        if (!field || !TEXT_TYPES.has(field.type)) return undefined;
        field.addEventListener('input', keepArriving);
        return () => field.removeEventListener('input', keepArriving);
    }, []);
    useLayoutEffect(() => {
        const field = own.current;
        // na hidratação o React deixa o valor dele em `defaultValue` e não toca no que está escrito
        if (!fromServer || !field || !TEXT_TYPES.has(field.type)) return;
        const typed = field.value;
        if (!typed || typed === field.defaultValue) return;
        const { selectionStart, selectionEnd } = field;
        // o React ignora o evento se achar que o valor não mudou: apaga pelo caminho que ele vê e
        // devolve pelo do navegador
        field.value = '';
        write(field, typed, selectionStart, selectionEnd);
        field.dispatchEvent(new Event('input', { bubbles: true }));
    }, [fromServer]);
    return own;
}
