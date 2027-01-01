import type { LucideIcon } from 'lucide-react';

import { createContext, useContext, type ReactNode } from 'react';

import { buttonVariants } from '#/components/ui/button';
import { ACCOUNT_TONES } from '#/lib/account-menu';
import { cn } from '#/lib/shadcn';

/** A cor dos ícones acompanha o grupo em que a opção aparece. */
export const SettingTone = createContext(ACCOUNT_TONES.green);

/** A linha inteira é o alvo do toque. */
export const SETTING_ROW = cn(
    buttonVariants({ variant: 'ghost' }),
    'h-auto min-h-12 w-full justify-start gap-3 rounded-none border-0 px-3 py-2.5 text-left whitespace-normal'
);

/** O nome da linha é só o título; a descrição é lida depois, como descrição. */
export const settingLabel = (id: string, description: unknown = true) => ({
    'aria-labelledby': `${id}-nome`,
    'aria-describedby': description ? `${id}-descricao` : undefined
});

interface SettingTextProps {
    icon: LucideIcon;
    title: ReactNode;
    description?: ReactNode;
    /** O mesmo de `settingLabel`. */
    id?: string;
    /** O que fica à direita. */
    trailing?: ReactNode;
    tone?: string;
}

export function SettingText({
    icon: Icon,
    title,
    description,
    id,
    trailing,
    tone
}: SettingTextProps) {
    const inherited = useContext(SettingTone);
    return (
        <>
            <span
                className={cn(
                    'flex size-8 shrink-0 items-center justify-center rounded-lg',
                    tone ?? inherited
                )}
            >
                <Icon className="size-4" aria-hidden="true" />
            </span>
            <span className="min-w-0 flex-1 text-left">
                <span id={id && `${id}-nome`} className="block text-sm font-medium">
                    {title}
                </span>
                {description && (
                    <span
                        id={id && `${id}-descricao`}
                        className="block text-xs font-normal text-muted-foreground"
                    >
                        {description}
                    </span>
                )}
            </span>
            {trailing}
        </>
    );
}

/** Uma opção com controles próprios logo abaixo do nome. */
export function SettingBlock({ children, ...text }: SettingTextProps & { children?: ReactNode }) {
    return (
        <div className="-mx-3 flex flex-col gap-2 px-3 py-3">
            <div className="flex items-center gap-3">
                <SettingText {...text} />
            </div>
            {children}
        </div>
    );
}

/** Opções lado a lado, com a que está em uso preenchida. */
export function SettingOptions<T extends string | number>({
    label,
    value,
    options,
    text,
    onChange,
    className
}: {
    label: string;
    value: T;
    options: readonly T[];
    text: (option: T) => string;
    onChange: (option: T) => void;
    className?: string;
}) {
    return (
        <fieldset aria-label={label} className="flex gap-1.5">
            {options.map((option) => (
                <button
                    key={option}
                    type="button"
                    aria-pressed={option === value}
                    onClick={() => onChange(option)}
                    className={cn(
                        'min-h-9 min-w-0 flex-1 rounded-lg border text-sm font-medium transition-colors focus-visible:focus-ring',
                        option === value
                            ? 'border-primary bg-primary text-primary-foreground'
                            : 'border-border text-muted-foreground hover:text-foreground',
                        className
                    )}
                >
                    {text(option)}
                </button>
            ))}
        </fieldset>
    );
}
