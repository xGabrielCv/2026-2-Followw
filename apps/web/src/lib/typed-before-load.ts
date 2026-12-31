import { useHydrated } from '@tanstack/react-router';
import { type Ref, useImperativeHandle, useLayoutEffect, useRef, useState } from 'react';

type Field = HTMLInputElement | HTMLTextAreaElement;

const TEXT_TYPES = new Set(['text', 'search', 'password', 'email', 'tel', 'url', 'textarea']);

/**
 * O campo vem pronto do servidor e aceita digitação antes de o código da tela chegar. O React não
 * avisa o que foi escrito nesse intervalo, e o texto sumia na mudança seguinte. Aqui ele é contado
 * como se tivesse acabado de ser digitado.
 */
export function useTypedBeforeLoad<T extends Field>(ref: Ref<T> | undefined) {
    const own = useRef<T>(null);
    useImperativeHandle(ref, () => own.current!);
    const hydrated = useHydrated();
    const [fromServer] = useState(!hydrated);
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
        const proto =
            field instanceof HTMLTextAreaElement
                ? HTMLTextAreaElement.prototype
                : HTMLInputElement.prototype;
        Object.getOwnPropertyDescriptor(proto, 'value')?.set?.call(field, typed);
        if (field.type !== 'email') field.setSelectionRange(selectionStart, selectionEnd);
        field.dispatchEvent(new Event('input', { bubbles: true }));
    }, [fromServer]);
    return own;
}
