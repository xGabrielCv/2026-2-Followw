import { useRef, useState } from 'react';

import { Input } from '#/components/ui/input';

/**
 * Número com limites que dá para digitar: o texto fica como a pessoa escreveu até ela sair do campo,
 * porque "1" e "12" são só o caminho até "120". Vale a cada tecla quando já cabe nos limites; ao
 * sair, o que passou deles vai para o mais próximo.
 */
export function NumberInput<T extends number | null>({
    value,
    onValue,
    empty,
    min = 0,
    max,
    ...props
}: {
    value: number | T;
    onValue: (value: number | T) => void;
    /** o que vale com o campo vazio */
    empty: T;
    min?: number;
    max: number;
} & Omit<
    React.ComponentProps<typeof Input>,
    'type' | 'value' | 'onChange' | 'onBlur' | 'onFocus' | 'onClick' | 'min' | 'max' | 'inputMode'
>) {
    const [draft, setDraft] = useState<string | null>(null);
    const entering = useRef(false);
    return (
        <Input
            {...props}
            type="number"
            inputMode="numeric"
            min={min}
            max={max}
            // texto, e não número: para o React, "0150" e 150 seriam iguais e o zero ficaria na tela
            value={draft ?? (value === null ? '' : String(value))}
            onFocus={() => {
                entering.current = true;
            }}
            // como no Tab, o toque que entra no campo seleciona tudo: digitar troca o número, em vez
            // de somar dígitos a ele. Só no clique, porque o Safari ignora a seleção repetida.
            onClick={(event) => {
                if (entering.current) event.currentTarget.select();
                entering.current = false;
            }}
            onChange={(event) => {
                const text = event.currentTarget.value;
                setDraft(text);
                const typed = Number(text);
                if (!text) onValue(empty);
                else if (typed >= min && typed <= max) onValue(typed);
            }}
            onBlur={() => {
                const typed = Number(draft);
                if (draft && (typed < min || typed > max))
                    onValue(Math.min(max, Math.max(min, typed)));
                setDraft(null);
            }}
        />
    );
}
