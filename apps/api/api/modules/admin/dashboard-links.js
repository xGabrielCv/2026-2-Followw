import { call, el, hasPermission, notice, when } from './dashboard-core.js';
import { pageHeader, tile } from './dashboard-ui.js';

const STATUS_LABEL = { quebrado: 'Fora do ar', incerto: 'Não deu para confirmar', falha: 'Falhou uma vez', ok: 'Funcionando' };

/** Atualiza a bolinha de pendências do menu com o número de links fora do ar. */
export async function updateLinkBadge(prefetched = null) {
    const badge = document.querySelector('#links-count');
    if (!badge) return;
    try {
        const summary = prefetched || await call('/link-health');
        badge.hidden = !summary.broken.length;
        badge.textContent = summary.broken.length;
    } catch {}
}

/** Tabela de links de um grupo: abertos (pendências, sem confirmação) ou recolhidos (verificados). */
function linksTable(title, items, empty, { open, since = false, hint = '' }) {
    const rows = items.map((item) => el('tr', {},
        el('td', {}, el('strong', {}, item.label.replace('Mural UnB · ', '')), el('br'), el('a', { href: item.url, target: '_blank', rel: 'noopener noreferrer' }, item.url)),
        el('td', {}, el('span', { class: `badge ${item.status === 'ok' ? '' : 'warn'}` }, STATUS_LABEL[item.status] || item.status), item.code ? ` (HTTP ${item.code})` : ''),
        since ? el('td', {}, item.since ? when(item.since) : '—') : null));
    const heads = ['Link', 'Situação', ...(since ? ['Desde'] : [])];
    const body = items.length
        ? [hint ? el('p', { class: 'muted' }, hint) : null,
            el('table', {}, el('thead', {}, el('tr', {}, heads.map((label) => el('th', {}, label)))), el('tbody', {}, rows))]
        : [el('p', {}, empty)];
    return el('details', { class: 'panel alert-version', open: open && items.length > 0 },
        el('summary', {}, `${title} (${items.length})`), ...body);
}

export async function linksView(render) {
    const summary = await call('/link-health');
    const broken = summary.broken;
    const uncertain = summary.uncertain_items || [];
    const verified = summary.ok_items || [];
    const run = el('button', { class: 'primary', hidden: !hasPermission('operations'), 'data-help': 'Confere todos os links agora. Leva alguns segundos.', onclick: async (event) => {
        event.target.disabled = true;
        event.target.textContent = 'Verificando…';
        try { await call('/link-health/run', { method: 'POST' }); await render(); }
        catch (error) { notice(error.message, true); event.target.disabled = false; event.target.textContent = 'Verificar agora'; }
    } }, 'Verificar agora');
    await updateLinkBadge(summary);
    return el('div', {},
        pageHeader('Links do app', 'O servidor confere uma vez por dia se os links do Mural UnB e das ferramentas ainda respondem. Um link só aparece como fora do ar depois de duas falhas seguidas.', run),
        el("div", { class: "grid g4" },
            tile('Links verificados', String(summary.total), { hint: summary.checked_at ? `Última verificação: ${when(summary.checked_at)}` : 'Ainda não verificado' }),
            tile('Fora do ar', String(broken.length), { warn: broken.length > 0, hint: broken.length ? 'Corrija em Sistema › Links das ferramentas' : 'Nenhuma pendência' }),
            tile('Sem confirmação', String(summary.uncertain), { hint: 'O site bloqueia robôs (ex.: 403); abra à mão para conferir' })),
        summary.offline_at ? el('p', { class: 'notice' }, `Na tentativa de ${when(summary.offline_at)} nenhum site respondeu: o servidor estava sem internet. Nada foi contado como fora do ar; ele tenta de novo sozinho em até uma hora.`) : null,
        summary.enabled === false ? el('p', { class: 'muted' }, 'A verificação automática está desligada nos interruptores.') : null,
        linksTable('Pendências', broken, 'Nenhum link fora do ar.', { open: true, since: true }),
        linksTable('Sem confirmação', uncertain, 'Nenhum link sem confirmação.', { open: true, hint: 'O site recusa o verificador automático. Abra à mão para conferir; se abrir, está tudo certo.' }),
        linksTable('Verificados', verified, 'Nenhum link verificado ainda.', { open: false }));
}
