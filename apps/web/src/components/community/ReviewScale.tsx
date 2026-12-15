import { cn } from '#/lib/shadcn';

/** Escala de 1 a 5 em botões grandes o bastante para o dedo; tocar de novo no valor limpa. */
export function ScaleField({
    label,
    value,
    onChange
}: {
    label: string;
    value: number | null | undefined;
    onChange: (value: number | null) => void;
}) {
    return (
        <fieldset className="flex min-w-0 items-center justify-between gap-2">
            <legend className="sr-only">{label}</legend>
            <span aria-hidden="true" className="min-w-0 flex-1 text-xs leading-tight">
                {label}
            </span>
            <div className="flex shrink-0 gap-1">
                {[1, 2, 3, 4, 5].map((step) => (
                    <button
                        key={step}
                        type="button"
                        aria-label={`${label}: ${step}`}
                        aria-pressed={value === step}
                        onClick={() => onChange(value === step ? null : step)}
                        className={cn(
                            'size-8 rounded-md border text-xs font-semibold tabular-nums transition-colors',
                            value === step
                                ? 'border-primary bg-primary text-primary-foreground'
                                : 'bg-background hover:bg-muted'
                        )}
                    >
                        {step}
                    </button>
                ))}
            </div>
        </fieldset>
    );
}

/** Botões de marcar e desmarcar de uma lista fechada, com limite opcional. */
export function ChipPicker<T extends string>({
    label,
    options,
    labels,
    value,
    max,
    onChange,
    isNegative
}: {
    label: string;
    options: readonly T[];
    labels: Record<T, string>;
    value: readonly T[];
    max?: number;
    onChange: (value: T[]) => void;
    isNegative?: (option: T) => boolean;
}) {
    const full = max !== undefined && value.length >= max;
    return (
        <fieldset className="flex min-w-0 flex-col gap-2">
            <legend className="text-sm font-medium">
                {label}
                {max !== undefined && (
                    <span className="font-normal text-muted-foreground">
                        {' '}
                        · {value.length}/{max}
                    </span>
                )}
            </legend>
            <div className="flex flex-wrap gap-1.5">
                {options.map((option) => {
                    const on = value.includes(option);
                    return (
                        <button
                            key={option}
                            type="button"
                            aria-pressed={on}
                            disabled={!on && full}
                            onClick={() =>
                                onChange(
                                    on
                                        ? value.filter((item) => item !== option)
                                        : [...value, option]
                                )
                            }
                            className={cn(
                                'min-h-9 rounded-full border px-3 text-xs font-medium transition-colors disabled:opacity-40',
                                on
                                    ? isNegative?.(option)
                                        ? 'border-warning bg-warning/15 text-warning'
                                        : 'border-primary bg-primary/10 text-primary'
                                    : 'bg-background hover:bg-muted'
                            )}
                        >
                            {labels[option]}
                        </button>
                    );
                })}
            </div>
        </fieldset>
    );
}
