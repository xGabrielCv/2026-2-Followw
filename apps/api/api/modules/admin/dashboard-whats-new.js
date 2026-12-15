// Novidades: o aviso "O que há de novo" que o app mostra ao abrir.
import { call, confirmation, el, notice, when } from './dashboard-core.js';
import { pageHeader } from './dashboard-ui.js';

const DISPLAY = {
    off: 'Desligado (nenhum pop-up)',
    normal: 'Ligado (o aluno pode escolher "Não mostrar novamente")',
    forced: 'Forçado (aparece em toda abertura, só com "Continuar")',
    test: 'Teste (aparece em toda abertura, com os dois botões, sem gravar nada)',
};

export async function whatsNewView(render) {
    const data = await call('/whats-new');
    const cfg = data.config;
    const field = (label, input) => el('label', { class: 'form-field' }, label, input);
    const display = el('select', { 'aria-label': 'Exibição do aviso' },
        Object.entries(DISPLAY).map(([value, label]) => el('option', { value, selected: cfg.display === value }, label)));
    const source = el('select', { 'aria-label': 'De onde vem o texto' },
        el('option', { value: 'release', selected: cfg.source === 'release' }, 'Última release do GitHub (automático)'),
        el('option', { value: 'manual', selected: cfg.source === 'manual' }, 'Texto escrito aqui'));
    const repo = el('input', { type: 'text', value: cfg.repo, maxlength: 140, spellcheck: 'false', 'aria-label': 'Repositório no GitHub', placeholder: 'dono/repositorio' });
    const version = el('input', { type: 'text', value: cfg.version, maxlength: 40, 'aria-label': 'Versão', placeholder: 'v1.2.0' });
    const title = el('input', { type: 'text', value: cfg.title, maxlength: 120, 'aria-label': 'Título do aviso', placeholder: 'O que há de novo' });
    const body = el('textarea', { rows: 12, maxlength: 8000, 'aria-label': 'Texto do aviso em Markdown', spellcheck: 'true' }, cfg.body);
    const payload = () => ({
        display: display.value, source: source.value, repo: repo.value.trim(),
        version: version.value.trim(), title: title.value.trim(), body: body.value.trim(),
    });
    const send = async (path, options, message) => {
        try {
            await call(path, options);
            notice(message);
            await render();
        } catch (error) { notice(error.message, true); }
    };

    const release = data.release;
    const releaseInfo = release?.release
        ? el('div', { class: 'field-stack' },
            el('p', {}, el('strong', {}, `${release.release.tag}`), release.release.name ? ` · ${release.release.name}` : ''),
            el('p', { class: 'muted' }, `Consultada em ${when(release.checked_at)} em ${release.repo}.${release.error ? ' ' + release.error : ''}`))
        : el('p', { class: 'muted' }, release
            ? `Nenhuma release publicada em ${release.repo} (consulta de ${when(release.checked_at)}).${release.error ? ' ' + release.error : ''}`
            : 'Ainda não consultada. A consulta acontece no máximo uma vez por dia, ou agora pelo botão.');

    const preview = data.preview
        ? el('div', { class: 'panel field-stack' },
            el('h2', {}, 'Como está agora'),
            el('p', {}, el('strong', {}, data.preview.title), data.preview.version ? ` · ${data.preview.version}` : ''),
            el('pre', { class: 'pre' }, data.preview.body))
        : el('p', { class: 'muted' }, 'Sem texto para mostrar: o aviso não aparece até existir uma release ou um texto manual.');

    return [
        pageHeader('Novidades', 'O aviso "O que há de novo" aparece ao abrir o site, com o texto da última release do GitHub ou um texto seu.'),
        el('form', { class: 'panel field-stack', onsubmit: (event) => {
            event.preventDefault();
            void send('/whats-new', { method: 'PUT', body: JSON.stringify(payload()) }, 'Aviso salvo.');
        } },
            el('h2', {}, 'Como aparece'),
            field('Exibição', display),
            el('p', { class: 'muted' }, 'O aluno também encontra o texto em Perfil, em "O que há de novo", mesmo com o pop-up desligado. Texto novo ou outra versão volta a aparecer para quem escolheu não ver mais.'),
            field('Fonte do texto', source),
            field('Repositório (para a release)', repo),
            el('button', { type: 'submit' }, 'Salvar')),
        el('div', { class: 'panel field-stack' },
            el('h2', {}, 'Release do GitHub'),
            releaseInfo,
            el('button', { type: 'button', onclick: () => send('/whats-new/refresh', { method: 'POST' }, 'Consulta feita.') }, 'Consultar agora')),
        el('div', { class: 'panel field-stack' },
            el('h2', {}, 'Texto escrito aqui'),
            el('p', { class: 'muted' }, 'Vale quando a fonte é "Texto escrito aqui". Aceita Markdown: ## títulos, **negrito**, listas com - e links. HTML não é interpretado.'),
            field('Versão', version), field('Título', title), field('Texto', body),
            el('div', { class: 'toolbar' },
                el('button', { type: 'button', onclick: () => {
                    const sample = data.test_text;
                    source.value = 'manual'; version.value = sample.version; title.value = sample.title; body.value = sample.body;
                    notice('Texto de teste carregado. Salve para publicar.');
                } }, 'Carregar texto de teste'),
                el('button', { type: 'button', class: 'danger', onclick: async () => {
                    if (!(await confirmation('Excluir o texto escrito aqui?', 'O aviso volta a usar a última release do GitHub.', { label: 'Excluir' }))) return;
                    await send('/whats-new/manual', { method: 'DELETE' }, 'Texto excluído.');
                } }, 'Excluir este texto'))),
        preview,
    ];
}
