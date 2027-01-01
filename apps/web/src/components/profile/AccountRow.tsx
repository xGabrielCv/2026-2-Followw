import type { LucideIcon } from 'lucide-react';

import {
    ChartColumn,
    ChevronRight,
    FileText,
    GraduationCap,
    History,
    Palette,
    ShieldCheck
} from 'lucide-react';
import { Suspense, useEffect, useId, type ComponentProps } from 'react';

import { late, MissingWindow } from '#/components/late';
import { SETTING_ROW, SettingText, settingLabel } from '#/components/profile/SettingRow';
import { accountSummary, type AccountGroup } from '#/lib/account-menu';

const load = () =>
    import('#/components/profile/AccountWindow').then((module) => module.AccountWindow);
const Window = late(load, MissingWindow);

const ICONS: Record<string, LucideIcon> = {
    course: GraduationCap,
    documents: FileText,
    recaps: History,
    statistics: ChartColumn,
    appearance: Palette,
    data: ShieldCheck
};

/** A linha de um grupo: o que há dentro aparece na descrição. */
export function AccountRow({ group, onOpen }: { group: AccountGroup; onOpen: () => void }) {
    const id = useId();
    return (
        <button
            type="button"
            aria-haspopup="dialog"
            className={SETTING_ROW}
            onClick={onOpen}
            {...settingLabel(id)}
        >
            <SettingText
                id={id}
                icon={ICONS[group.key] ?? FileText}
                title={group.label}
                description={
                    group.description || accountSummary(group.items?.map(({ key }) => key) ?? [])
                }
                trailing={
                    <ChevronRight aria-hidden="true" className="size-4 text-muted-foreground" />
                }
            />
        </button>
    );
}

type WindowProps = ComponentProps<typeof Window>;

/**
 * A janela de um grupo, num arquivo à parte: a página não espera por ela para abrir. Ele é pedido
 * logo depois da página, para o primeiro toque também não esperar.
 */
export function LateAccountWindow({
    group,
    ...props
}: Omit<WindowProps, 'group'> & { group: AccountGroup | undefined }) {
    useEffect(() => {
        if (navigator.onLine) void load().catch(() => {});
    }, []);
    return (
        group && (
            <Suspense fallback={null}>
                <Window group={group} {...props} />
            </Suspense>
        )
    );
}
