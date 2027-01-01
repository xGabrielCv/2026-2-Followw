import type { LucideIcon } from 'lucide-react';

import { useNavigate, useRouter } from '@tanstack/react-router';
import {
    ChartColumn,
    ChevronRight,
    FileText,
    GraduationCap,
    History,
    Palette,
    ShieldCheck
} from 'lucide-react';
import { useId, useState } from 'react';

import type { UserProfile } from '#/queries/me';

import { ListCard } from '#/components/ListCard';
import { AccountWindow } from '#/components/profile/AccountWindow';
import { EditProfile } from '#/components/profile/EditProfile';
import { LogoutButton } from '#/components/profile/LogoutButton';
import { ProfileSection } from '#/components/profile/ProfileOverview';
import {
    SETTING_ROW,
    SettingText,
    SettingTone,
    settingLabel
} from '#/components/profile/SettingRow';
import { useAccountGroups } from '#/components/profile/use-account-groups';
import { WhatsNewLink } from '#/components/profile/WhatsNewLink';
import {
    ACCOUNT_SLUGS,
    ACCOUNT_TONES,
    accountSlug,
    accountSummary,
    type AccountGroup,
    type AccountSlug
} from '#/lib/account-menu';
import { useAppConfigComing } from '#/queries/app-config';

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

/**
 * A Conta em grupos. O grupo aberto fica no endereço: o Voltar do aparelho fecha a janela, e quem
 * volta de Uso de dados ou de uma retrospectiva a encontra como deixou.
 */
export function AccountSection({
    user,
    displayName,
    opened
}: {
    user: UserProfile;
    displayName?: string | null;
    opened?: AccountSlug;
}) {
    const router = useRouter();
    const navigate = useNavigate();
    const courseId = user.course?.id;
    const groups = useAccountGroups({ signedIn: true, courseId });
    const coming = useAppConfigComing();
    // a janela continua com o conteúdo enquanto some
    const [last, setLast] = useState(opened);
    if (opened && opened !== last) setLast(opened);
    const shown = groups.find((group) => last && group.key === ACCOUNT_SLUGS[last]);

    const open = (slug: AccountSlug) =>
        void navigate({
            to: '/perfil',
            search: { conta: slug },
            state: { accountWindow: true },
            resetScroll: false
        });
    const close = () => {
        // aberta por aqui: fechar é voltar, e o endereço não fica duas vezes no histórico
        if (router.state.location.state.accountWindow) router.history.back();
        else void navigate({ to: '/perfil', search: {}, replace: true, resetScroll: false });
    };

    if (coming) return <AccountSpace rows={groups.length + 1} />;
    return (
        <ProfileSection title="Conta">
            <ListCard>
                {groups.map((group) => (
                    <SettingTone key={group.key} value={ACCOUNT_TONES[group.color]}>
                        <div className="-mx-3">
                            <GroupRow
                                group={group}
                                user={user}
                                displayName={displayName}
                                onOpen={open}
                            />
                        </div>
                    </SettingTone>
                ))}
                <div className="-mx-3">
                    <LogoutButton />
                </div>
            </ListCard>
            {shown && (
                <AccountWindow
                    group={shown}
                    open={opened !== undefined}
                    onClose={close}
                    courseId={courseId}
                    registration={user.registration}
                />
            )}
        </ProfileSection>
    );
}

/** O painel decide o que aparece e em que ordem: antes disso, um toque acertaria a linha errada. */
function AccountSpace({ rows }: { rows: number }) {
    return (
        <ProfileSection title="Conta">
            <output className="sr-only">Carregando as opções da conta...</output>
            <ListCard className="motion-safe:animate-pulse">
                {Array.from({ length: rows }, (_, row) => (
                    <div key={row} aria-hidden="true" className="flex min-h-13 items-center gap-3">
                        <span className="size-8 shrink-0 rounded-lg bg-muted" />
                        <span className="flex flex-1 flex-col gap-1.5 py-1">
                            <span className="h-3 w-2/5 rounded-full bg-muted" />
                            <span className="h-2.5 w-3/5 rounded-full bg-muted" />
                        </span>
                    </div>
                ))}
            </ListCard>
        </ProfileSection>
    );
}

function GroupRow({
    group,
    user,
    displayName,
    onOpen
}: {
    group: AccountGroup;
    user: UserProfile;
    displayName?: string | null;
    onOpen: (slug: AccountSlug) => void;
}) {
    if (group.key === 'edit_profile')
        return (
            <EditProfile
                user={user}
                displayName={displayName}
                label={group.label}
                description={group.description || undefined}
            />
        );
    if (group.key === 'whats_new')
        return <WhatsNewLink label={group.label} description={group.description} />;
    const slug = accountSlug(group.key);
    return slug && <AccountRow group={group} onOpen={() => onOpen(slug)} />;
}
