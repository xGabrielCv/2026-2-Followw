import { useSwitchableLink } from '#/components/profile/LinkSetting';
import {
    accountMenu,
    accountSlug,
    isAccountItem,
    type AccountGroup,
    type AccountItem
} from '#/lib/account-menu';
import { useRecapHistory } from '#/lib/recap/use-recap';
import { useRecapMonth } from '#/lib/recap/use-recap-open';
import { useWrappedOpen } from '#/lib/wrapped/use-wrapped-open';
import { useAppConfig } from '#/queries/app-config';

/** Sem entrar, só o que é deste aparelho faz sentido. */
const SIGNED_OUT = new Set<AccountItem>(['theme', 'layout', 'scale']);

/**
 * Os grupos da Conta com o que existe para esta pessoa agora. Um grupo sem nenhuma opção some:
 * Retrospectivas, por exemplo, só aparece com alguma liberada.
 */
export function useAccountGroups({
    signedIn,
    courseId
}: {
    signedIn: boolean;
    courseId?: number;
}): AccountGroup[] {
    const { config, wrapped, recap, whatsNew } = useAppConfig();
    const wrappedOpen = useWrappedOpen();
    const recapOpen = useRecapMonth() !== null;
    const recapHistory = useRecapHistory(false).available;
    const switchable = useSwitchableLink(signedIn);

    const available = (key: string, always: boolean) => {
        if (!isAccountItem(key)) return false;
        if (!signedIn) return SIGNED_OUT.has(key);
        if (key === 'flow') return courseId != null;
        if (key === 'switch_link') return switchable;
        // sem a configuração não dá para saber se estão liberadas
        if (key === 'wrapped') return Boolean(config) && wrapped && (always || wrappedOpen);
        if (key === 'recap') return recap && (recapOpen || (always && recapHistory));
        return true;
    };
    const shown = (key: string, options: number) => {
        if (key === 'edit_profile') return signedIn;
        if (key === 'whats_new') return signedIn && whatsNew !== null;
        return accountSlug(key) !== undefined && options > 0;
    };
    return accountMenu(config).flatMap((group) => {
        const items =
            group.items?.filter((item) => available(item.key, item.when !== 'open')) ?? [];
        return shown(group.key, items.length) ? [{ ...group, items }] : [];
    });
}
