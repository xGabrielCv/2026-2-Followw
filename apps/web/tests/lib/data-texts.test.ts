// Tudo o que o Followw diz sobre dados precisa dizer a mesma coisa, no app e na documentação.
import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';

import { PASSWORD_REASONS } from '#/components/auth/PasswordExplainer';
import { DEFAULT_RETENTION_DAYS, RETENTION_DAYS } from '#/lib/local-vault';

const read = (path: string) =>
    readFileSync(new URL(`../../../../${path}`, import.meta.url), 'utf-8');

/** Só as frases: sem marcação do JSX nem do Markdown, numa linha. */
const plain = (source: string) =>
    source
        .replaceAll(/^import .*$/gm, '')
        .replaceAll("{' '}", ' ')
        .replaceAll(/<\/?[a-zA-Z][^>]*>/g, ' ')
        .replaceAll(/\]\([^)]*\)/g, ' ')
        .replaceAll(/[*`[\]]/g, '')
        .replaceAll(/\s+/g, ' ')
        .replaceAll(/ ([.,;:)])/g, '$1');

const password = PASSWORD_REASONS.map(({ title, text }) => `${title}. ${text}`).join(' ');
const TEXTS = {
    politica: `${plain(read('apps/web/src/routes/privacidade.tsx'))} ${password}`,
    usoDeDados: plain(read('apps/web/src/routes/_app/perfil_.dados.tsx')),
    senha: password,
    entrada: plain(read('apps/web/src/components/auth/LoginPrivacyInfo.tsx')),
    docsPolitica: plain(read('documentacao/conteudo/politica-de-privacidade.md')),
    docsPrivacidade: plain(read('documentacao/conteudo/privacidade.md')),
    docsUsoDeDados: plain(read('documentacao/conteudo/uso-de-dados.md')),
    docsTermos: plain(read('documentacao/conteudo/termos-de-servico.md')),
    docsPerguntas: plain(read('documentacao/conteudo/faq.md')),
    leiame: plain(read('README.md'))
};
type Text = keyof typeof TEXTS;
const names = Object.keys(TEXTS) as Text[];

const COMPLETE: Text[] = ['politica', 'usoDeDados', 'docsPolitica', 'docsUsoDeDados'];
const FACTS: [fact: string, pattern: RegExp, where: Text[]][] = [
    [
        'a sessão vale por até 8 horas',
        /até 8 h(oras)?\b/i,
        [...COMPLETE, 'senha', 'entrada', 'docsPrivacidade', 'docsPerguntas', 'leiame']
    ],
    [
        'matrícula e senha ficam num cookie cifrado no navegador',
        /cookies? (JWE )?cifrados?/i,
        [...COMPLETE, 'senha', 'entrada', 'docsPrivacidade', 'docsPerguntas', 'leiame']
    ],
    ['o prazo no aparelho é escolhido', /7, 30, 90 ou 400 dias/, [...COMPLETE, 'leiame']],
    ['o prazo padrão é 30 dias', /(30 dias por padrão|padrão é 30)/, COMPLETE],
    [
        'a carteirinha do RU fica no aparelho',
        /carteirinha (do RU|e extrato do RU)/,
        [...COMPLETE, 'docsPrivacidade', 'leiame']
    ],
    [
        'documentos só passam pela memória do servidor',
        /passam pela memória do servidor/i,
        [...COMPLETE, 'docsPrivacidade', 'leiame']
    ],
    ['o vínculo lembrado some ao sair', /vínculo.{0,160}sair da conta/i, COMPLETE],
    [
        'publicações vão sem nome nem matrícula',
        /sem (seu )?nome nem matrícula|sem associar nome ou matrícula/i,
        ['politica', 'usoDeDados', 'docsPolitica', 'docsPrivacidade', 'leiame']
    ],
    ['denúncias são lidas só pela moderação', /denúncia (vai )?só (à|para a) moderação/i, COMPLETE],
    [
        'o conteúdo pode identificar quem escreve',
        /(não garante anonimato absoluto|anonimato não é absoluto|pode(, por si só,)? (te )?(identificar|revelar))/,
        ['politica', 'usoDeDados', 'docsPolitica', 'docsPrivacidade', 'docsPerguntas']
    ],
    [
        'índices das turmas só entram se alguém liberar',
        /se alguém da turma liberar/i,
        ['politica', 'usoDeDados', 'docsPolitica', 'docsPrivacidade']
    ],
    [
        'turmas do monitor não se ligam entre si nem à pessoa',
        /(ligue|ligação|junta).{0,40}(outra|elas|pessoa)/,
        [...COMPLETE, 'docsPrivacidade', 'docsTermos']
    ],
    [
        'registros técnicos não levam dado acadêmico',
        /sem senha, matrícula nem dado acadêmico|dados técnicos filtrados/i,
        ['politica', 'usoDeDados', 'docsPolitica', 'docsPrivacidade']
    ],
    [
        'métricas começam desligadas',
        /(desligad[ao]s por padrão|começam desligadas|Só se você ligar as métricas)/,
        COMPLETE
    ],
    [
        'a exportação não leva senha nem chaves',
        /(Senha|senha), sessão, chaves/,
        ['politica', 'docsPolitica', 'docsUsoDeDados']
    ]
];

/** Frases que já contradisseram outra página, ou que o código não garante. */
const CONTRADICTIONS = [
    /quem o? ?opera/i,
    /capturá-la|capturar a senha/i,
    /não fica guardad[oa] em lugar nenhum/i,
    /totalmente anônim|100% (das publicações )?anônim|Nuvem, anônimo/i,
    /anonimato (é )?(total|garantido|completo)/i,
    /nunca (sai|saem) do (seu )?aparelho/i
];

describe('os textos sobre dados dizem a mesma coisa', () => {
    test.each(FACTS)('%s', (_fact, pattern, where) => {
        expect(where.filter((name) => !pattern.test(TEXTS[name]))).toEqual([]);
    });

    test.each(CONTRADICTIONS)('nenhuma página diz %p', (pattern) => {
        expect(names.filter((name) => pattern.test(TEXTS[name]))).toEqual([]);
    });

    test('a explicação da senha é a mesma na entrada, na política e na documentação', () => {
        expect(read('apps/web/src/routes/privacidade.tsx')).toContain('PASSWORD_REASONS.map');
        for (const { title, text } of PASSWORD_REASONS)
            expect(TEXTS.docsPolitica).toContain(`${title}. ${text}`);
    });

    test('a data de atualização é uma só', () => {
        const page = read('apps/web/src/routes/privacidade.tsx');
        const [, iso = '', shown = ''] = /dateTime="([\d-]+)">([^<]+)</.exec(page) ?? [];
        const [year, month, day] = iso.split('-').map(Number);
        const date = new Date(Date.UTC(year ?? 0, (month ?? 0) - 1, day));
        expect(shown.replace('1º', '1')).toBe(
            date.toLocaleDateString('pt-BR', { dateStyle: 'long', timeZone: 'UTC' })
        );
        expect(TEXTS.docsPolitica).toContain(`Atualizada em ${shown}`);
        expect(TEXTS.docsTermos).toContain(`Atualizados em ${shown}`);
    });

    test('os prazos escritos são os do código', () => {
        expect([...RETENTION_DAYS]).toEqual([7, 30, 90, 400]);
        expect(DEFAULT_RETENTION_DAYS).toBe(30);
        expect(read('apps/api/api/core/config.py')).toContain(
            'refresh_token_expire_minutes: int = Field(default=8 * 60'
        );
    });
});
