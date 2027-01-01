import type { LucideIcon } from 'lucide-react';

import { useId } from 'react';

import { SettingBlock, settingLabel } from '#/components/profile/SettingRow';
import {
    Select,
    SelectContent,
    SelectItem,
    SelectTrigger,
    SelectValue
} from '#/components/ui/select';

/** Escolha entre poucas opções: vale na hora, e a descrição é a da opção em uso. */
export function ChoiceSetting<T extends string>({
    icon,
    title,
    value,
    options,
    labels,
    description,
    onChange
}: {
    icon: LucideIcon;
    title: string;
    value: T;
    options: readonly T[];
    labels: Record<T, string>;
    description: string;
    onChange: (value: T) => void;
}) {
    const id = useId();
    const items = options.map((option) => ({ value: option, label: labels[option] }));
    return (
        <SettingBlock icon={icon} title={title} id={id} description={description}>
            <Select
                items={items}
                value={value}
                onValueChange={(next) => next && next !== value && onChange(next)}
            >
                <SelectTrigger {...settingLabel(id)} className="w-full data-[size=default]:h-10">
                    <SelectValue />
                </SelectTrigger>
                <SelectContent>
                    {items.map((item) => (
                        <SelectItem key={item.value} value={item.value} className="min-h-10">
                            {item.label}
                        </SelectItem>
                    ))}
                </SelectContent>
            </Select>
        </SettingBlock>
    );
}
