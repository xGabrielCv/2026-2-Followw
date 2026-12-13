import { cn } from '#/lib/shadcn';

/** Aviso fixo do tamanho mínimo, com o quanto ainda falta depois que a pessoa começa a digitar. */
export function MinHint({
    value,
    min,
    className
}: {
    value: string;
    min: number;
    className?: string;
}) {
    const length = value.trim().length;
    const missing = length > 0 && length < min;
    return (
        <span className={cn('text-xs text-muted-foreground', missing && 'text-warning', className)}>
            Mínimo de {min} caracteres.
            {missing && ` Falta${min - length > 1 ? 'm' : ''} ${min - length}.`}
        </span>
    );
}

/** Para buscas: só aparece enquanto o texto é curto demais para buscar. */
export function SearchHint({ value }: { value: string }) {
    const length = value.trim().length;
    if (length === 0 || length >= 3) return null;
    return (
        <output className="block text-xs text-muted-foreground">
            Digite pelo menos 3 caracteres para buscar.
        </output>
    );
}
