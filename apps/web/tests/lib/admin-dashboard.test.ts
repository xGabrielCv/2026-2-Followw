import { expect, test } from 'bun:test';
import { Window } from 'happy-dom';
import { fileURLToPath } from 'node:url';

const html = await Bun.file(
    new URL('../../../api/api/modules/admin/dashboard.html', import.meta.url)
).text();
const build = await Bun.build({
    entrypoints: [
        fileURLToPath(new URL('../../../api/api/modules/admin/dashboard.js', import.meta.url))
    ],
    target: 'browser',
    format: 'iife'
});
if (!build.success) throw new Error('Módulos do painel não compilam');
const script = await build.outputs[0].text();
const css = await Bun.file(
    new URL('../../../api/api/modules/admin/dashboard.css', import.meta.url)
).text();

test.each(['/admin', '/api/admin', '/api/admin/'])(
    'primeiro acesso usa a API correta em %s e mostra confirmação de senha',
    async (path) => {
        const browser = new Window({
            url: `http://localhost${path}`,
            settings: { disableJavaScriptFileLoading: true }
        });
        const requests: string[] = [];
        browser.fetch = async (input) => {
            if (typeof input !== 'string') throw new Error('URL inesperada');
            requests.push(input);
            return new browser.Response(
                JSON.stringify({ enabled: false, setup: true, user: null })
            );
        };
        try {
            browser.document.write(html.replace(/<script[^>]*>[\s\S]*?<\/script>/, ''));
            browser.eval(script);
            await browser.happyDOM.waitUntilComplete();
            expect(requests).toEqual([`${path.replace(/\/$/, '')}/api/session`]);
            expect(browser.document.querySelector('#login')?.textContent).toContain(
                'Criar o acesso'
            );
            expect(browser.document.querySelector('#password2')).not.toBeNull();
            expect(css).toContain('[hidden] { display:none !important; }');
        } finally {
            await browser.happyDOM.close();
        }
    }
);

test('falha de conexão no cadastro permite tentar novamente', async () => {
    const browser = new Window({
        url: 'http://localhost/api/admin',
        settings: { disableJavaScriptFileLoading: true }
    });
    browser.fetch = async (input) => {
        if (typeof input === 'string' && input.endsWith('/setup')) throw new Error('Sem conexão');
        return new browser.Response(JSON.stringify({ enabled: false, setup: true, user: null }));
    };
    try {
        browser.document.write(html.replace(/<script[^>]*>[\s\S]*?<\/script>/, ''));
        browser.eval(script);
        await browser.happyDOM.waitUntilComplete();
        const form = browser.document.querySelector('form');
        if (!form) throw new Error('Formulário ausente');
        form.dispatchEvent(new browser.Event('submit', { cancelable: true }));
        await browser.happyDOM.waitUntilComplete();
        expect(browser.document.querySelector('#login-error')?.textContent).toContain(
            'Sem conexão'
        );
        expect(browser.document.querySelector('button')?.disabled).toBe(false);
    } finally {
        await browser.happyDOM.close();
    }
});

test('exportação CSV neutraliza fórmulas perigosas com aspa simples inicial', async () => {
    const corePath = fileURLToPath(
        new URL('../../../api/api/modules/admin/dashboard-core.js', import.meta.url)
    );
    const coreSrc = await Bun.file(corePath).text();
    expect(coreSrc).toContain('export function safeCsvCell');
    const browser = new Window({ url: 'http://localhost/api/admin' });
    const prevDoc = globalThis.document;
    const prevLoc = globalThis.location;
    Object.assign(globalThis, { document: browser.document, location: browser.location });
    try {
        const { safeCsvCell } = await import(corePath);
        expect(safeCsvCell('=CMD("calc")')).toBe(`"'=CMD(""calc"")"`);
        expect(safeCsvCell(' +SUM(A1:A2)')).toBe(`"' +SUM(A1:A2)"`);
        expect(safeCsvCell('@HYPERLINK("http://x")')).toBe(`"'@HYPERLINK(""http://x"")"`);
        expect(safeCsvCell('texto comum')).toBe('"texto comum"');
    } finally {
        Object.assign(globalThis, { document: prevDoc, location: prevLoc });
        await browser.happyDOM.close();
    }
});

test('quantidade concorda com a palavra: um no singular, o resto no plural', async () => {
    const core = await Bun.file(
        new URL('../../../api/api/modules/admin/dashboard-core.js', import.meta.url)
    ).text();
    const source = /export const counted = (.+);/.exec(core)?.[1] ?? '';
    // oxlint-disable-next-line typescript/no-implied-eval -- a função do painel, lida do arquivo
    const counted = new Function(`return ${source}`)() as (
        total: number,
        one: string,
        many: string
    ) => string;
    expect(counted(1, 'curso', 'cursos')).toBe('1 curso');
    expect(counted(0, 'curso', 'cursos')).toBe('0 cursos');
    expect(counted(1234, 'curso', 'cursos')).toBe('1.234 cursos');
});

test('hash #logs abre diretamente a aba de registros técnicos sem cair em visão geral', async () => {
    const browser = new Window({
        url: 'http://localhost/api/admin#logs',
        settings: { disableJavaScriptFileLoading: true }
    });
    const requests: string[] = [];
    browser.fetch = async (input) => {
        if (typeof input !== 'string') throw new Error('URL inesperada');
        requests.push(input);
        if (input.endsWith('/api/session')) {
            return new browser.Response(
                JSON.stringify({
                    enabled: true,
                    setup: false,
                    user: {
                        id: '11111111-1111-1111-1111-111111111111',
                        username: 'owner_local',
                        role: 'owner',
                        permissions: ['operations', 'audit', 'owner']
                    }
                })
            );
        }
        if (input.endsWith('/api/logs/summary')) {
            return new browser.Response(
                JSON.stringify({
                    stored_total: 0,
                    retention_days: 30,
                    max_rows: 50000,
                    last_24_hours: { INFO: 0, WARNING: 0, ERROR: 0 },
                    top_events: []
                })
            );
        }
        if (input.includes('/api/logs')) {
            return new browser.Response(
                JSON.stringify({
                    total: 0,
                    items: [],
                    retention_days: 30,
                    max_rows: 50000,
                    by_level: {}
                })
            );
        }
        return new browser.Response(JSON.stringify({}));
    };
    try {
        browser.document.write(html.replace(/<script[^>]*>[\s\S]*?<\/script>/, ''));
        browser.eval(script);
        await browser.happyDOM.waitUntilComplete();
        expect(requests.some((u) => u.includes('/api/logs'))).toBe(true);
        expect(requests.some((u) => u.endsWith('/api/overview'))).toBe(false);
        expect(browser.document.querySelector('#main')?.textContent).toContain(
            'Registros técnicos'
        );
    } finally {
        await browser.happyDOM.close();
    }
});

test('#recap mostra a situação, as próximas janelas e um único botão de salvar', async () => {
    const browser = new Window({
        url: 'http://localhost/api/admin#recap',
        settings: { disableJavaScriptFileLoading: true }
    });
    browser.fetch = async (input) => {
        if (typeof input !== 'string') throw new Error('URL inesperada');
        const body = input.endsWith('/api/session')
            ? {
                  enabled: true,
                  setup: false,
                  user: {
                      id: '11111111-1111-1111-1111-111111111111',
                      username: 'owner_local',
                      role: 'owner',
                      permissions: ['operations', 'configure', 'owner']
                  }
              }
            : input.endsWith('/api/flags')
              ? { recap: true, wrapped: false }
              : input.endsWith('/api/recap/semesters')
                ? [{ semester: '2099.1', start: '2000-01-01', end: '2099-12-15' }]
                : input.endsWith('/api/recap')
                  ? {
                        mode: 'monthly',
                        days_before: 5,
                        days_after: 5,
                        periods: [],
                        blocked: [],
                        month: 'auto',
                        skip_months: [1],
                        follow_calendar: true,
                        include_summer: false,
                        semester_end: 'month',
                        semester_ends: [],
                        history: true,
                        history_months: 12,
                        home_card: true,
                        card_hours: true,
                        card_subjects: true,
                        card_rhythm: true,
                        card_attendance: true,
                        card_summary: true,
                        allow_share: true,
                        subjects_limit: 0,
                        min_days: 1,
                        min_lessons: 8,
                        title: '',
                        message: ''
                    }
                  : {};
        return new browser.Response(JSON.stringify(body));
    };
    try {
        browser.document.write(html.replace(/<script[^>]*>[\s\S]*?<\/script>/, ''));
        browser.eval(script);
        await browser.happyDOM.waitUntilComplete();
        const main = browser.document.querySelector('#main');
        expect(main?.textContent).toContain('Recap mensal');
        expect(main?.textContent).toContain('Hoje:');
        expect(main?.querySelectorAll('tbody tr').length).toBe(8);
        expect(main?.querySelectorAll('button.primary').length).toBe(1);
        const button = (text: string) =>
            [...(main?.querySelectorAll('button') ?? [])].find((item) => item.textContent === text);
        button('Adicionar bloqueio')?.click();
        expect(main?.querySelectorAll('.wrapped-rule').length).toBe(1);
        button('Remover bloqueio')?.click();
        const semesterEnd = [...(main?.querySelectorAll('select') ?? [])].find((item) =>
            item.textContent?.includes('Em uma data que eu marcar')
        );
        if (!semesterEnd) throw new Error('Falta a escolha do fim do semestre');
        semesterEnd.value = 'date';
        semesterEnd.dispatchEvent(new browser.Event('change'));
        button('Marcar fim de semestre')?.click();
        expect(main?.querySelectorAll('.wrapped-rule').length).toBe(1);
        button('Remover fim de semestre')?.click();
        button('10 dias a partir de hoje')?.click();
        button('Adicionar período')?.click();
        expect(main?.querySelectorAll('.wrapped-rule').length).toBe(2);
        button('Remover período')?.click();
        expect(main?.querySelectorAll('.wrapped-rule').length).toBe(1);
        expect(main?.querySelectorAll('tbody tr').length).toBe(1);
    } finally {
        await browser.happyDOM.close();
    }
});

test('#vinculos tem as opções, a conta de teste explicada e um botão de salvar', async () => {
    const browser = new Window({
        url: 'http://localhost/api/admin#vinculos',
        settings: { disableJavaScriptFileLoading: true }
    });
    browser.fetch = async (input) => {
        if (typeof input !== 'string') throw new Error('URL inesperada');
        const body = input.endsWith('/api/session')
            ? {
                  enabled: true,
                  setup: false,
                  user: {
                      id: '11111111-1111-1111-1111-111111111111',
                      username: 'owner_local',
                      role: 'owner',
                      permissions: ['operations', 'configure', 'owner']
                  }
              }
            : input.endsWith('/api/flags')
              ? { multiple_links: true, test_account: false }
              : input.endsWith('/api/vinculos')
                ? {
                      allow_switch: true,
                      auto_single: true,
                      hide_unsupported: false,
                      hide_inactive: false,
                      remember_days: 90,
                      message: ''
                  }
                : {};
        return new browser.Response(JSON.stringify(body));
    };
    try {
        browser.document.write(html.replace(/<script[^>]*>[\s\S]*?<\/script>/, ''));
        browser.eval(script);
        await browser.happyDOM.waitUntilComplete();
        const main = browser.document.querySelector('#main');
        expect(main?.textContent).toContain('teste123');
        expect(main?.querySelectorAll('input[role="switch"]').length).toBe(6);
        expect(main?.querySelectorAll('button.primary').length).toBe(1);
    } finally {
        await browser.happyDOM.close();
    }
});

test('valor recusado aparece com o nome da opção e a explicação do servidor', async () => {
    const names = new URL(
        '../../../api/api/modules/admin/dashboard-audit-names.js',
        import.meta.url
    );
    const { refusedFields } = await import(names.href);
    expect(
        refusedFields([
            {
                loc: ['body', 'honeypot', 'custom_paths'],
                msg: 'Cada caminho começa com / e não tem espaços.'
            },
            { loc: ['body', 'spam', 'blocked_domains', 0], msg: 'Entrada inválida.' },
            { loc: ['body', 'spam', 'blocked_domains', 3], msg: 'Entrada inválida.' },
            { loc: ['body', 'campo_sem_nome'], msg: 'Entrada inválida.' },
            { loc: ['body'], msg: 'Mantenha ao menos uma carta do recap ativada.' }
        ])
    ).toEqual([
        'Armadilhas › armadilhas suas (caminhos) (Cada caminho começa com / e não tem espaços)',
        'Spam › sites barrados',
        'Mantenha ao menos uma carta do recap ativada'
    ]);
});
