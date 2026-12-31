// Novidades: o aviso "O que há de novo" que o app mostra ao abrir.
import { call, confirmation, el, notice, when } from './dashboard-core.js';
import { needs, oneOf, pageHeader } from './dashboard-ui.js';

const SOURCES = { release: 'Última release do GitHub (automático)', manual: 'Texto escrito aqui' };

export async function whatsNewView(render) {
    const data = await call('/whats-new');
    const cfg = data.config;
    const checkbox = (checked) => el('input', { type: 'checkbox', checked });
    const enabled = checkbox(cfg.display !== 'off');
    const test = checkbox(cfg.display === 'test');
    const forced = checkbox(cfg.display === 'forced');
    needs(enabled, test, forced);
    oneOf(test, forced);
    const source = el('select', { 'aria-label': 'De onde vem o texto' },
        Object.entries(SOURCES).map(([value, label]) => el('option', { value, selected: cfg.source === value }, label)));
    const repo = el('input', { type: 'text', value: cfg.repo, maxlength: 140, spellcheck: 'false', placeholder: 'dono/repositorio' });
    const version = el('input', { type: 'text', value: cfg.version, maxlength: 40, placeholder: 'v1.2.0' });
    const title = el('input', { type: 'text', value: cfg.title, maxlength: 120, placeholder: 'O que há de novo' });
    const body = el('textarea', { rows: 12, maxlength: 8000, spellcheck: 'true' }, cfg.body);
    const display = () => (!enabled.checked ? 'off' : test.checked ? 'test' : forced.checked ? 'forced' : 'normal');
    const payload = () => ({
        display: display(), source: source.value, repo: repo.value.trim(),
        version: version.value.trim(), title: title.value.trim(), body: body.value.trim(),
    });
    const send = async (path, options, message) => {
        try { await call(path, options); notice(message); await render(); } catch (error) { notice(error.message, true); }
    };

    const release = data.release;
    const releaseInfo = release?.release
        ? el('p', { class: 'muted' }, `Última release: ${release.release.tag}${release.release.name ? ` · ${release.release.name}` : ''}. Consultada em ${when(release.checked_at)} em ${release.repo}.${release.error ? ' ' + release.error : ''}`)
        : el('p', { class: 'muted' }, release
            ? `Nenhuma release publicada em ${release.repo} (consulta de ${when(release.checked_at)}).${release.error ? ' ' + release.error : ''}`
            : 'Ainda não consultada. A consulta acontece no máximo uma vez por dia, ou agora pelo botão.');

    const version_ = (name, explanation, ...fields) => el('details', { class: 'alert-version', open: true },
        el('summary', { 'data-help': explanation }, name), el('p', { class: 'muted' }, explanation), ...fields);
    const state = { off: 'Desligado', normal: 'Ligado', forced: 'Ligado, leitura obrigatória', test: 'Em teste' }[cfg.display];

    const form = el('form', { class: 'panel alert-settings', onsubmit: (event) => event.preventDefault() },
        el('h3', {}, 'Aviso "O que há de novo"'),
        el('p', { class: 'muted' }, 'Pop-up que aparece ao abrir o site, até para visitantes, com a versão e o texto em Markdown. Quem escolhe "Não mostrar novamente" só o vê de novo quando a versão ou o texto mudar. O texto também fica em Perfil, em "O que há de novo".'),
        el('div', { class: 'alert-status' },
            el('strong', {}, `Situação: ${state}`),
            el('span', {}, data.preview ? `Mostrando ${data.preview.version || 'texto sem versão'}` : 'Sem texto para mostrar'),
            el('span', { class: 'muted' }, `Fonte: ${SOURCES[cfg.source]}`)),
        el('div', { class: 'grid g2' },
            el('label', { class: 'switch' }, el('span', {}, 'Ativar o aviso'), enabled),
            el('label', { class: 'switch' }, el('span', {}, 'Modo de teste (aparece sempre)'), test)),
        el('label', { class: 'switch' }, el('span', {}, 'Leitura obrigatória (só "Continuar")'), forced),
        el('p', { class: 'muted' }, 'Desativar esconde o pop-up, mas o texto continua no Perfil. No teste o aviso abre em toda abertura, com os dois botões, e nada fica gravado. Sem release nem texto, nada aparece.'),
        el('h4', {}, 'Texto do aviso'),
        version_('Release do GitHub', 'O app busca sozinho a última release publicada no repositório, no máximo uma vez por dia.',
            el('label', { class: 'form-field' }, 'De onde vem o texto', source),
            el('label', { class: 'form-field' }, 'Repositório no GitHub', repo),
            releaseInfo,
            el('div', { class: 'toolbar' }, el('button', { type: 'button', 'data-help': 'Consulta o GitHub agora, sem esperar o dia seguinte.', onclick: () => send('/whats-new/refresh', { method: 'POST' }, 'Consulta feita.') }, 'Consultar agora'))),
        version_('Texto escrito aqui', 'Vale quando a fonte é "Texto escrito aqui". Aceita Markdown: ## títulos, **negrito**, listas com - e links. HTML não é interpretado.',
            el('div', { class: 'grid g2' },
                el('label', { class: 'form-field' }, 'Versão', version),
                el('label', { class: 'form-field' }, 'Título do aviso', title)),
            el('label', { class: 'form-field' }, 'Texto em Markdown', body),
            el('div', { class: 'toolbar' },
                el('button', { type: 'button', 'data-help': 'Preenche os campos com um exemplo para você ver como fica. Só vale depois de salvar.', onclick: () => {
                    const sample = data.test_text;
                    source.value = 'manual'; version.value = sample.version; title.value = sample.title; body.value = sample.body;
                    notice('Texto de teste carregado. Salve para publicar.');
                } }, 'Carregar texto de teste'),
                el('button', { type: 'button', class: 'danger', 'data-help': 'Apaga o texto escrito aqui e volta a usar a release do GitHub.', onclick: async () => {
                    if (!(await confirmation('Excluir o texto escrito aqui?', 'O aviso volta a usar a última release do GitHub.', { label: 'Excluir' }))) return;
                    await send('/whats-new/manual', { method: 'DELETE' }, 'Texto excluído.');
                } }, 'Excluir este texto'))),
        el('div', { class: 'toolbar' },
            el('button', { class: 'primary', type: 'button', onclick: () => send('/whats-new', { method: 'PUT', body: JSON.stringify(payload()) }, 'Aviso salvo.') }, 'Salvar configuração')));

    const preview = data.preview
        ? el('div', { class: 'panel field-stack' },
            el('h3', {}, 'Como está agora'),
            el('p', {}, el('strong', {}, data.preview.title), data.preview.version ? ` · ${data.preview.version}` : ''),
            el('pre', { class: 'pre' }, data.preview.body))
        : null;
    return [pageHeader('Novidades', 'O aviso que mostra o que mudou em cada versão do app.'), form, preview];
}
