import { QueryClient } from '@tanstack/react-query';
import { afterAll, afterEach, beforeAll, describe, expect, test } from 'bun:test';

import {
    isFirstOpen,
    markOpened,
    resolveEntryPage,
    resolveEntryRedirect,
    startsNavigation
} from '#/lib/entry';
import { appConfigQueryOptions } from '#/queries/app-config';
import { meQueryOptions, type UserProfile } from '#/queries/me';

import { useDom } from '../helpers/dom';

const dom = useDom();

const profile = {
    registration: '251000000',
    name: 'Estudante',
    bio: null,
    course: null,
    entry_semester: '2025.1',
    unit: null,
    photo: null,
    integralization: null,
    workload: null,
    period_max_workload: null,
    ira: null,
    mp: null,
    level: 'Graduação'
} as UserProfile;

const entryConfig = (anonymous_page: '/mais' | '/', logged_page: '/' | '/turmas') => ({
    menu: {},
    links: { automatricula: null, monitor: null },
    flags: {},
    calendar: {},
    alert: {
        enabled: true,
        always_on: false,
        preset: 'custom' as const,
        title: 'Aviso',
        message: 'Mensagem',
        mid_semester_enabled: true,
        mid_semester_every_n: 3,
        mid_semester_title: 'Metade',
        mid_semester_message: 'Mensagem',
        last_day_enabled: true,
        last_day_title: 'Último dia',
        last_day_message: 'Mensagem',
        first_day_enabled: true,
        first_day_title: 'Primeiro dia',
        first_day_message: 'Mensagem',
        post_semester_enabled: false,
        post_semester_title: '',
        post_semester_message: '',
        target_semester: 'auto' as const,
        trigger_id: 'default',
        triggered_at: null
    },
    entry: {
        anonymous_page,
        logged_page,
        ui_scale_auto: 90,
        ui_scale_mobile: 85,
        ui_scale_desktop: 100,
        dpo_preliminar_padrao: 'incluir' as const,
        home_summer_countdown: 'desligado' as const,
        home_hidden: [],
        community_campus: 'meu' as const,
        wrapped_period: 'auto',
        wrapped_opens: '98%',
        wrapped_closes: '10%'
    }
});

let prevSessionStorage: PropertyDescriptor | undefined;
beforeAll(() => {
    prevSessionStorage = Object.getOwnPropertyDescriptor(globalThis, 'sessionStorage');
    Object.defineProperty(globalThis, 'sessionStorage', {
        value: window.sessionStorage,
        configurable: true,
        writable: true
    });
});

afterEach(() => {
    window.sessionStorage.clear();
});

afterAll(() => {
    if (prevSessionStorage) Object.defineProperty(globalThis, 'sessionStorage', prevSessionStorage);
    else Reflect.deleteProperty(globalThis, 'sessionStorage');
});

describe('redirecionamento inicial sem piscar o Início', () => {
    test('resolveEntryPage respeita página para visitante e para logado', () => {
        expect(resolveEntryPage(entryConfig('/mais', '/'), null)).toBe('/mais');
        expect(resolveEntryPage(entryConfig('/mais', '/'), profile)).toBeUndefined();
        expect(resolveEntryPage(entryConfig('/', '/turmas'), null)).toBeUndefined();
        expect(resolveEntryPage(entryConfig('/', '/turmas'), profile)).toBe('/turmas');
    });

    test('no servidor, só uma navegação nova sai do Início', () => {
        const navigation = (headers: Record<string, string>) =>
            startsNavigation(new Headers(headers));
        expect(navigation({ 'Sec-Fetch-Mode': 'navigate' })).toBe(true);
        expect(navigation({})).toBe(true);
        // o modo offline baixa o HTML do Início com fetch: redirecionado, ele não pode ser guardado
        expect(navigation({ 'Sec-Fetch-Mode': 'cors' })).toBe(false);
        // recarregar a página não troca de tela
        expect(navigation({ 'Sec-Fetch-Mode': 'navigate', 'Cache-Control': 'max-age=0' })).toBe(
            false
        );
        expect(navigation({ 'Sec-Fetch-Mode': 'navigate', 'Cache-Control': 'no-cache' })).toBe(
            false
        );
    });

    test('redireciona na primeira abertura e preserva navegação manual ao Início depois', async () => {
        const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
        client.setQueryData(appConfigQueryOptions.queryKey, entryConfig('/mais', '/'));
        client.setQueryData(meQueryOptions.queryKey, null);

        expect(isFirstOpen()).toBe(true);
        const first = await resolveEntryRedirect({
            queryClient: client,
            pathname: '/',
            searchStr: ''
        });
        expect(first).toBe('/mais');
        expect(isFirstOpen()).toBe(false);

        const second = await resolveEntryRedirect({
            queryClient: client,
            pathname: '/',
            searchStr: ''
        });
        expect(second).toBeUndefined();
    });

    test('não redireciona durante preload nem com parâmetros na URL', async () => {
        const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
        client.setQueryData(appConfigQueryOptions.queryKey, entryConfig('/mais', '/'));
        client.setQueryData(meQueryOptions.queryKey, null);

        expect(
            await resolveEntryRedirect({
                queryClient: client,
                pathname: '/',
                searchStr: '',
                preload: true
            })
        ).toBeUndefined();
        expect(isFirstOpen()).toBe(true);

        expect(
            await resolveEntryRedirect({
                queryClient: client,
                pathname: '/',
                searchStr: '?date=2026-12-21'
            })
        ).toBeUndefined();
        expect(isFirstOpen()).toBe(true);

        markOpened();
        expect(isFirstOpen()).toBe(false);
        void dom;
    });
});
