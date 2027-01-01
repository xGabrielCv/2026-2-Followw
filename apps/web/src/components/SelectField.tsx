import { NativeSelect } from '#/components/ui/native-select';
import { cn } from '#/lib/shadcn';

interface SelectFieldProps extends React.ComponentProps<typeof NativeSelect> {
    label: string;
}

/** Seletor com o nome em cima: a caixa alinhada aos cartões, e o nome, ao texto deles. */
export function SelectField({ label, className, ...props }: SelectFieldProps) {
    return (
        <label className={cn('flex min-w-0 flex-col gap-1', className)}>
            <span className="px-1 text-xs text-muted-foreground">{label}</span>
            <NativeSelect {...props} />
        </label>
    );
}
