import { accountMenu, accountSlug, type AccountItem } from '#/lib/account-menu';
import { useAppConfig } from '#/queries/app-config';

/** Onde uma opção da Conta está agora: o painel pode mudar o grupo, o nome dele ou esconder. */
export function useAccountPlace(item: AccountItem) {
    const { config } = useAppConfig();
    const group = accountMenu(config).find(({ items }) => items?.some(({ key }) => key === item));
    const conta = group && accountSlug(group.key);
    return conta && { conta, label: group.label };
}
