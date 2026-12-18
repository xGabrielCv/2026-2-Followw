import { call, el, hasPermission, notice, when } from './dashboard-core.js';
import { pageHeader, tile } from './dashboard-ui.js';

const STATUS_LABEL = { quebrado: 'Fora do ar', incerto: 'Não deu para confirmar', falha: 'Falhou uma vez', ok: 'Funcionando' };

/** Atualiza a bolinha de pendências do menu com o número de links fora do ar. */
export async function updateLinkBadge() {
    const badge = document.querySelector('#links-count');
    if (!badge) return;
    try {
        const summary = await call('/link-health');
        badge.hidden = !summary.broken.length;
        badge.textContent = summary.broken.length;
    } catch {}
}

export async function linksView(render) {
    const summary = await call('/link-health');
    const broken = summary.broken;
    const run = el('button', { class: 'primary', hidden: !hasPermission('operations'), 'data-help': 'Confere todos os links agora. Leva alguns segundos.', onclick: async (event) => {
        event.target.disabled = true;
        event.target.textContent = 'Verificando…';
        try { await call('/link-health/run', { method: 'POST' }); await render(); }
        catch (error) { notice(error.message, true); event.target.disabled = false; event.target.textContent = 'Verificar agora'; }
    } }, 'Verificar agora');
    await updateLinkBadge();
    return el('div', {},
        pageHeader('Links do app', 'O servidor confere uma vez por dia se os links do Mural UnB e das ferramentas ainda respondem. Um link só aparece como fora do ar depois de duas falhas seguidas.', run),
        el("div", { class: "grid g4" },
            tile('Links verificados', String(summary.total), { hint: summary.checked_at ? `Última verificação: ${when(summary.checked_at)}` : 'Ainda não verificado' }),
            tile('Fora do ar', String(broken.length), { warn: broken.length > 0, hint: broken.length ? 'Corrija em Sistema › Links das ferramentas' : 'Nenhuma pendência' }),
            tile('Sem confirmação', String(summary.uncertain), { hint: 'O site bloqueia robôs (ex.: 403); abra à mão para conferir' })),
        summary.enabled === false ? el('p', { class: 'muted' }, 'A verificação automática está desligada nos interruptores.') : null,
        broken.length
            ? el('section', { class: 'panel' }, el('h3', {}, 'Pendências'),
                el('table', {}, el('thead', {}, el('tr', {}, ['Link', 'Situação', 'Desde'].map((label) => el('th', {}, label)))),
                    el('tbody', {}, broken.map((item) => el('tr', {},
                        el('td', {}, el('strong', {}, item.label.replace('Mural UnB · ', '')), el('br'), el('a', { href: item.url, target: '_blank', rel: 'noopener noreferrer' }, item.url)),
                        el('td', {}, el('span', { class: 'badge warn' }, STATUS_LABEL[item.status]), item.code ? ` (HTTP ${item.code})` : ''),
                        el('td', {}, item.since ? when(item.since) : '—'))))))
            : el('section', { class: 'panel' }, el('p', {}, 'Nenhum link fora do ar.')));
}
