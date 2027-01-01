import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';

import {
    ACCOUNT_ITEMS,
    ACCOUNT_SLUGS,
    DEFAULT_ACCOUNT_MENU,
    accountMenu,
    accountOption,
    accountSlug,
    accountSummary,
    isAccountSlug
} from '#/lib/account-menu';

const api = readFileSync(new URL('../../../api/api/account_menu.py', import.meta.url), 'utf-8');
const block = (start: string) => api.split(start)[1]?.split('\n}')[0] ?? '';
const quoted = (text: string) => [...text.matchAll(/"([^"]+)"/g)].map(([, value]) => value ?? '');

describe('a Conta do app e a do painel são a mesma', () => {
    test('grupos com a mesma ordem, nome, cor e opções', () => {
        const groups = block('GROUPS: dict[GroupKey, GroupDefault] = {')
            .split(/\n {4}(?=")/)
            .slice(1)
            .map(quoted);
        expect(
            DEFAULT_ACCOUNT_MENU.map(({ key, label, color, items }) => [
                key,
                label,
                color,
                ...(items ?? []).map((item) => item.key)
            ])
        ).toEqual(groups);
    });

    test('opções com a mesma palavra no resumo', () => {
        const items = [
            ...block('ITEMS: dict[ItemKey, tuple[str, str]] = {').matchAll(
                /"(\w+)": \("[^"]+", "([^"]+)"\)/g
            )
        ].map(([, key, short]) => [key, short]);
        expect(Object.entries<string | undefined>(ACCOUNT_ITEMS)).toEqual(
            items.map(([key = '', short]) => [key, short])
        );
    });
});

describe('resumo e endereço dos grupos', () => {
    test('a descrição lista só o que foi passado e ignora opção desconhecida', () => {
        expect(accountSummary(['student_card', 'transcript', 'enrollment'])).toBe(
            'Carteirinha, histórico e atestado de matrícula'
        );
        expect(accountSummary(['wrapped'])).toBe('Wrapped');
        expect(accountSummary(['wrapped', 'inventada'])).toBe('Wrapped');
        expect(accountSummary([])).toBe('');
    });

    test('cada grupo com opções tem um endereço, e só ele', () => {
        const withItems = DEFAULT_ACCOUNT_MENU.filter(({ items }) => items?.length);
        expect(Object.values(ACCOUNT_SLUGS) as string[]).toEqual(withItems.map(({ key }) => key));
        expect(accountSlug('documents')).toBe('documentos');
        expect(accountSlug('edit_profile')).toBeUndefined();
        for (const value of ['toString', '', 3, undefined])
            expect(isAccountSlug(value)).toBe(false);
    });

    test('sem configuração, ou com uma de servidor antigo, vale o padrão', () => {
        expect(accountMenu(undefined)).toBe(DEFAULT_ACCOUNT_MENU);
        expect(accountMenu({})).toBe(DEFAULT_ACCOUNT_MENU);
        expect(accountOption(undefined, 'wrapped')?.when).toBe('always');
        expect(
            accountOption(
                { account: [{ key: 'data', label: '', description: '', color: 'blue' }] },
                'wrapped'
            )
        ).toBeUndefined();
    });
});
