import type { components } from '#/queries/schema.gen';

export type AccountGroup = components['schemas']['PublicAccountGroup'];
export type AccountColor = AccountGroup['color'];

/** As opções da Conta e como cada uma aparece no resumo do grupo. */
export const ACCOUNT_ITEMS = {
    flow: 'fluxo acadêmico',
    grades: 'minhas notas',
    switch_link: 'troca de vínculo',
    student_card: 'carteirinha',
    transcript: 'histórico',
    enrollment: 'atestado de matrícula',
    wrapped: 'Wrapped',
    recap: 'recap do mês',
    share_statistics: 'compartilhamento',
    statistics_source: 'fonte dos dados',
    dpo_preview: 'prévia do DPO',
    theme: 'tema',
    layout: 'visualização',
    scale: 'tamanho da tela',
    data_usage: 'uso de dados',
    backup: 'backup'
} as const;
export type AccountItem = keyof typeof ACCOUNT_ITEMS;

const group = (
    key: string,
    label: string,
    color: AccountColor,
    items: AccountItem[] = []
): AccountGroup => ({
    key,
    label,
    description: '',
    color,
    items: items.map((item) => ({ key: item, when: 'always' }))
});

/** Sem a configuração do painel (ainda a caminho ou fora do ar): tudo à mostra, na ordem padrão. */
export const DEFAULT_ACCOUNT_MENU: AccountGroup[] = [
    group('edit_profile', 'Editar perfil', 'green'),
    group('course', 'Meu curso', 'green', ['flow', 'grades', 'switch_link']),
    group('documents', 'Documentos acadêmicos', 'green', [
        'student_card',
        'transcript',
        'enrollment'
    ]),
    group('recaps', 'Retrospectivas', 'purple', ['wrapped', 'recap']),
    group('statistics', 'Estatísticas acadêmicas', 'purple', [
        'share_statistics',
        'statistics_source',
        'dpo_preview'
    ]),
    group('appearance', 'Aparência e visualização', 'blue', ['theme', 'layout', 'scale']),
    group('data', 'Dados e privacidade', 'blue', ['data_usage', 'backup']),
    group('whats_new', 'O que há de novo', 'blue')
];

/** O nome de cada grupo no endereço: `/perfil?conta=documentos` abre a janela dele. */
export const ACCOUNT_SLUGS = {
    curso: 'course',
    documentos: 'documents',
    retrospectivas: 'recaps',
    estatisticas: 'statistics',
    aparencia: 'appearance',
    dados: 'data'
} as const;
export type AccountSlug = keyof typeof ACCOUNT_SLUGS;

export const isAccountSlug = (value: unknown): value is AccountSlug =>
    typeof value === 'string' && Object.hasOwn(ACCOUNT_SLUGS, value);

export const accountSlug = (key: string): AccountSlug | undefined =>
    Object.keys(ACCOUNT_SLUGS)
        .filter(isAccountSlug)
        .find((slug) => ACCOUNT_SLUGS[slug] === key);

export const ACCOUNT_TONES: Record<AccountColor, string> = {
    green: 'bg-primary/10 text-primary',
    blue: 'bg-info/10 text-info',
    purple: 'bg-flow-3/10 text-flow-3',
    amber: 'bg-warning/10 text-warning',
    pink: 'bg-flow-4/10 text-flow-4',
    gray: 'bg-muted text-muted-foreground'
};

const list = new Intl.ListFormat('pt-BR', { type: 'conjunction' });
export const isAccountItem = (key: string): key is AccountItem => Object.hasOwn(ACCOUNT_ITEMS, key);

/** O que há dentro do grupo, só com o que está à mostra: "Carteirinha, histórico e atestado". */
export function accountSummary(items: readonly string[]): string {
    const text = list.format(items.filter(isAccountItem).map((key) => ACCOUNT_ITEMS[key]));
    return text.charAt(0).toUpperCase() + text.slice(1);
}

export const accountMenu = (config: { account?: AccountGroup[] } | undefined): AccountGroup[] =>
    config?.account?.length ? config.account : DEFAULT_ACCOUNT_MENU;

/** A opção na configuração do painel, ou nada se está escondida. */
export const accountOption = (
    config: { account?: AccountGroup[] } | undefined,
    item: AccountItem
) =>
    accountMenu(config)
        .flatMap(({ items }) => items ?? [])
        .find(({ key }) => key === item);
