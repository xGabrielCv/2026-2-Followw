// Central da comunidade: tudo o que os alunos enviam, com cartões, conferência, edição e filtros.
import { $, call, callDetail, confirmation, closeDrawer, downloadData, el, hasPermission, lastPage, notice, openDrawer, when } from './dashboard-core.js';
import { chart, fmt, pageHeader, tile } from './dashboard-ui.js';
import { attachments } from './dashboard-files.js';
import { moderationView } from './dashboard-moderation.js';
import { approvalsView } from './dashboard-approvals.js';
import { rulesPanel } from './dashboard-community-rules.js';
import { limitsView } from './dashboard-limits.js';

const TABS = [
    ['novo', 'Novos'], ['pendente', 'Aguardando aprovação'], ['prioridade', 'Prioridade'], ['reportado', 'Denunciados'],
    ['suspeito', 'Suspeitos de spam'], ['aprovado', 'Aprovados'], ['alterado', 'Alterados depois'], ['todos', 'Todos'],
];
const STATE = { novo: ['Novo', 'warn'], pendente: ['Aguardando aprovação', 'warn'], aprovado: ['Aprovado', 'ok'], editado: ['Aprovado e editado', 'ok'], alterado: ['Mudou depois de aprovado', 'warn'] };
const REASONS = { ofensivo: 'Ofensivo', dados_pessoais: 'Expõe alguém', spam: 'Spam', falso: 'Falso', direitos_autorais: 'Direitos autorais', outro: 'Outro', pedido_indevido: 'Pedido indevido' };
const state = { kind: 'review', tab: 'novo', q: '', scope: 'kind', order: 'newest', page: 1, section: 'items' };

const spamBadge = (spam) => spam.score >= 40
    ? el('span', { class: `badge ${spam.level === 'alto' ? 'warn' : ''}`, title: spam.reasons.join('\n') }, `Spam ${spam.level} (${spam.score})`) : null;

function fileOf(item) {
    if (!item.file_url || !item.mime) return null;
    return { url: item.file_url, mime: item.mime, name: item.filename || 'arquivo', label: item.filename };
}

function photoUrl(item) {
    return (pos) => (item.pending ? `${item.photo_url_base}${pos}` : `/content/notice/${item.id}/photos/${pos}`);
}

async function scanFile(item, holder) {
    holder.replaceChildren(el('span', { class: 'muted' }, 'Analisando com as regras de hoje…'));
    try {
        const r = await call(`/community/material/${item.id}/scan`, { method: 'POST', body: '{}' });
        const label = { limpo: ['Nada suspeito', 'ok'], suspeito: ['Suspeito', 'warn'], inconclusivo: ['Inconclusivo', 'warn'] }[r.verdict];
        holder.replaceChildren(
            el('span', { class: `badge ${label[1]}` }, label[0]),
            el('p', { class: 'muted' }, `Motores: ${r.engines.join(', ') || '—'} · antivírus: ${r.clamav} · ${r.mime} · ${fmt(r.size)} bytes`),
            el('p', { class: 'muted', style: 'overflow-wrap:anywhere' }, `SHA-256 ${r.sha256}${r.unchanged_since_upload ? '' : ' (diferente do registrado no envio)'}`),
            ...r.findings.map((f) => el('p', { class: 'notice error' }, `${f.engine}: ${f.detail}`)));
    } catch (error) { holder.replaceChildren(el('span', { class: 'muted' }, error.message)); }
}

async function openItem(item, refresh) {
    let detail = null;
    if (!item.pending) { try { detail = await callDetail(`/community/item/${item.kind}/${item.id}`); } catch (error) { notice(error.message, true); return; } }
    const canEdit = detail && Object.keys(detail.edit).length > 0;
    const inputs = {};
    const form = canEdit ? el('form', { class: 'field-stack' },
        ...Object.entries(detail.edit).map(([name, f]) => {
            const maxlength = item.kind === 'tutorial' && name === 'body' ? 20000 : 6000;
            const input = f.multiline ? el('textarea', { rows: 6, maxlength }, f.value) : el('input', { value: f.value, maxlength });
            inputs[name] = input;
            return el('label', {}, f.label, input);
        }),
        el('label', {}, 'Anotação para o registro (opcional, sem dado pessoal)', el('input', { name: 'note', maxlength: 300 })),
        el('button', { class: 'primary', type: 'submit' }, 'Salvar edição e marcar como aprovado')) : null;
    form?.addEventListener('submit', async (event) => {
        event.preventDefault();
        // só o que mudou: um campo antigo fora do limite de hoje não pode impedir a correção de outro
        const fields = Object.fromEntries(Object.entries(inputs).filter(([k, v]) => v.value !== String(detail.edit[k].value ?? '')).map(([k, v]) => [k, v.value]));
        if (!Object.keys(fields).length) { notice('Nada mudou no texto. Para conferir sem editar, use “Aprovar”.', true); return; }
        try {
            await call(`/community/item/${item.kind}/${item.id}`, { method: 'PUT', body: JSON.stringify({ fields, note: new FormData(form).get('note') || null }) });
            notice('Edição salva. O item ficou como aprovado e editado.'); closeDrawer(); await refresh();
        } catch (error) { notice(error.message, true); }
    });
    const scan = el('div', { class: 'field-stack' });
    openDrawer(
        el('h2', {}, item.title || 'Conteúdo'),
        el('p', {}, el('span', { class: `badge ${(STATE[item.state] || [])[1] || ''}` }, (STATE[item.state] || [item.state])[0]), spamBadge(item.spam), ` ${when(item.created_at)}`),
        el('p', { style: 'white-space:pre-wrap;overflow-wrap:anywhere' }, item.detail || ''),
        item.tags.length ? el('p', {}, item.tags.map((t) => el('span', { class: 'badge' }, t))) : null,
        attachments({ file: fileOf(item), photos: item.photos, photoUrl: photoUrl(item) }),
        item.kind === 'material' && !item.pending ? el('div', { class: 'field-stack' }, el('button', { type: 'button', onclick: () => scanFile(item, scan) }, 'Reanalisar este arquivo com as regras de hoje'), scan) : null,
        item.spam.reasons.length ? el('div', { class: 'notice' }, el('strong', {}, 'Por que o filtro desconfiou'), el('ul', {}, item.spam.reasons.map((r) => el('li', {}, r)))) : null,
        detail?.reports.length ? el('div', { class: 'notice' }, el('strong', {}, `${detail.reports.length} denúncia(s) abertas`), el('ul', {}, detail.reports.map((r) => el('li', {}, `${REASONS[r.reason] || r.reason}${r.message ? `: ${r.message}` : ''} · ${when(r.created_at)}`)))) : null,
        form ? el('h3', {}, 'Editar') : null, form,
        el('div', { class: 'toolbar end' }, el('button', { type: 'button', onclick: closeDrawer }, 'Fechar')));
}

async function approve(items, refresh) {
    const byKind = new Map();
    for (const item of items) byKind.set(item.kind, [...(byKind.get(item.kind) || []), item.id]);
    try {
        for (const [kind, ids] of byKind) await call(`/community/${kind}/approve`, { method: 'POST', body: JSON.stringify({ ids }) });
        notice(`${items.length} item(ns) aprovado(s).`); await refresh();
    } catch (error) { notice(error.message, true); }
}

async function decidePending(items, action, refresh) {
    const reason = action === 'reject' ? await confirmation(items.length > 1 ? `Recusar ${items.length} envios?` : 'Recusar este envio?', 'Ele não vai subir para o aplicativo. O motivo é opcional e fica na auditoria.', { reason: true, label: 'Recusar' }) : '';
    if (reason === null) return;
    try {
        await call('/approvals', { method: 'POST', body: JSON.stringify({ action, ids: items.map((i) => i.id), reason: reason || undefined }) });
        notice(action === 'approve' ? 'Publicado.' : 'Recusado.'); await refresh();
    } catch (error) { notice(error.message, true); }
}

async function dismissReports(items, refresh) {
    const reason = await confirmation('Dispensar as denúncias?', 'As denúncias abertas são encerradas como sem fundamento. O conteúdo continua no aplicativo.', { reason: true, required: true, label: 'Dispensar denúncias' });
    if (reason === null) return;
    const byKind = new Map();
    for (const item of items) byKind.set(item.kind, [...(byKind.get(item.kind) || []), item.id]);
    try {
        for (const [kind, ids] of byKind) await call(`/community/${kind}/dismiss-reports`, { method: 'POST', body: JSON.stringify({ ids, reason }) });
        notice('Denúncias dispensadas.'); await refresh();
    } catch (error) { notice(error.message, true); }
}

async function exportList(card, tab, q) {
    const rows = [];
    for (let page = 1; page <= 200; page += 1) {
        const part = await call(`/community/items?kind=${card.kind}&state=${tab}&page=${page}&page_size=50${q ? `&q=${encodeURIComponent(q)}` : ''}`);
        rows.push(...part.items.map((i) => ({ tipo: card.label, titulo: i.title, texto: i.detail || '', estado: i.state, criado_em: i.created_at, denuncias_abertas: i.reports.open, nota_spam: i.spam.score, motivos_spam: i.spam.reasons.join(' | ') })));
        if (rows.length >= part.total) break;
    }
    downloadData(`comunidade-${card.kind}-${tab}`, rows, 'csv');
}

async function remove(item, refresh) {
    const reason = await confirmation('Excluir este conteúdo?', 'Ele sai do aplicativo para todos e não dá para desfazer. O motivo é opcional e fica na auditoria.', { reason: true, label: 'Sim, excluir' });
    if (reason === null) return;
    try {
        await call(`/content/${item.kind}/${item.id}`, { method: 'DELETE', body: JSON.stringify({ reason: reason || null }) });
        notice('Conteúdo excluído.'); await refresh();
    } catch (error) { notice(error.message, true); }
}

async function removeMany(items, refresh) {
    const reason = await confirmation(`Excluir ${items.length} item(ns)?`, 'Eles saem do aplicativo para todos e não dá para desfazer. O motivo é opcional e fica na auditoria.', { reason: true, label: 'Sim, excluir' });
    if (reason === null) return;
    const byKind = new Map();
    for (const item of items) byKind.set(item.kind, [...(byKind.get(item.kind) || []), item.id]);
    try {
        for (const [kind, ids] of byKind) await call(`/content/${kind}/batch-delete`, { method: 'POST', body: JSON.stringify({ ids, reason: reason || null }) });
        notice(`${items.length} item(ns) excluído(s).`); await refresh();
    } catch (error) { notice(error.message, true); }
}

const SECTION_NOTES = {
    items: 'Os envios dos alunos, tipo por tipo: confira o que chegou, aprove, edite ou exclua.',
    moderation: 'Denúncias: alunos que apontaram um conteúdo com problema (você decide se apaga ou mantém). Guias: os guias da UnB enviados por alunos, que esperam você aprovar ou recusar. Também mostra os arquivos barrados pela segurança.',
    approvals: 'Envios que ficaram retidos porque a aprovação prévia está ligada. Nada aqui aparece no aplicativo até você aprovar. As regras da aprovação ficam logo abaixo da fila.',
    rules: 'Filtro de spam, limites de criação por rede e prioridade por denúncias, tudo configurável.',
    reset: 'Só no seu computador: apaga todo o conteúdo de teste da comunidade, com confirmação e código do autenticador.',
};

const mark = (text, q) => {
    if (!q || !text) return text;
    const at = text.toLocaleLowerCase().indexOf(q.toLocaleLowerCase());
    return at < 0 ? text : [text.slice(0, at), el('mark', {}, text.slice(at, at + q.length)), text.slice(at + q.length)];
};

function row(item, refresh, selected, labels = {}) {
    const [label, tone] = STATE[item.state] || [item.state, ''];
    const check = el('input', { type: 'checkbox', class: 'row-check', 'aria-label': 'Selecionar', onchange: (e) => { if (e.target.checked) selected.add(item); else selected.delete(item); selected.notify?.(); } });
    const actions = item.pending ? [
        el('button', { class: 'primary', type: 'button', onclick: () => decidePending([item], 'approve', refresh) }, 'Aprovar e publicar'),
        el('button', { type: 'button', onclick: () => decidePending([item], 'reject', refresh) }, 'Recusar'),
    ] : [
        item.reports.open ? el('button', { type: 'button', onclick: () => dismissReports([item], refresh) }, 'Dispensar denúncias') : null,
        item.state === 'aprovado' || item.state === 'editado' ? null : el('button', { class: 'primary', type: 'button', onclick: () => approve([item], refresh) }, 'Aprovar'),
        el('button', { type: 'button', class: 'danger', onclick: () => remove(item, refresh) }, 'Excluir'),
    ];
    return el('article', { class: `panel community-item${item.priority ? ' priority' : ''}`, 'data-state': item.state },
        check,
        el('div', { class: 'grow' },
            el('div', {}, labels.kind ? el('span', { class: 'badge' }, labels.kind) : null, el('strong', {}, mark(item.title || '(sem título)', labels.q)), ' ',
                el('span', { class: `badge ${tone}` }, label), spamBadge(item.spam),
                item.priority ? el('span', { class: 'badge warn' }, 'Prioridade: muito denunciado') : item.reports.open ? el('span', { class: 'badge' }, `${item.reports.open} denúncia(s)`) : null,
                item.photos ? el('span', { class: 'badge' }, `${item.photos} foto(s)`) : null, item.filename ? el('span', { class: 'badge' }, item.filename) : null),
            el('p', { class: 'muted community-text' }, mark((item.detail || '').slice(0, 280), labels.q)),
            el('p', { class: 'muted' }, when(item.created_at), item.reviewed_at ? ` · conferido em ${when(item.reviewed_at)}` : '')),
        el('div', { class: 'toolbar' }, el('button', { type: 'button', onclick: () => openItem(item, refresh) }, item.kind === 'material' || item.photos ? 'Ver e editar' : 'Ler e editar'), ...actions));
}

/** Abas compactas: a escolhida fica marcada e o número fica amarelo quando há algo a fazer. */
function tabbar(options, current, pick, label) {
    return el('div', { class: 'tabbar', role: 'group', 'aria-label': label }, options.map(({ key, title, hint, count, hot }) => el('button', {
        type: 'button', class: 'tabbtn', title: hint || '', 'aria-pressed': String(current === key), onclick: () => pick(key),
    }, title, count === undefined ? null : el('span', { class: `pill${hot ? ' hot' : ''}` }, count))));
}

/** Cartões de escolha: o selecionado fica marcado, com número e destaque quando há algo a fazer. */
function choices(options, current, pick, className = '') {
    return el('div', { class: `choice-row ${className}`, role: 'group' }, options.map(({ key, title, hint, count, hot }) => el('button', {
        type: 'button', class: `choice${hot ? ' hot' : ''}`, 'aria-pressed': String(current === key), onclick: () => pick(key),
    }, el('span', { class: 'choice-title' }, title, current === key ? el('span', { class: 'choice-mark' }, 'selecionado') : null),
    count === undefined ? null : el('span', { class: 'n' }, count),
    hint ? el('span', { class: 'muted' }, hint) : null)));
}

function cards(data, render) {
    return el('div', { class: 'community-cards' }, data.cards.map((card) => {
        const open = state.kind === card.kind;
        const how = card.approval === null ? 'publica direto' : card.approval ? 'exige aprovação' : 'envio automático';
        return el('button', { type: 'button', class: `community-card compact${open ? ' open' : ''}${card.pendentes || card.prioridade ? ' hot' : ''}`, 'aria-pressed': String(open), title: `${card.label}: ${fmt(card.total)} no ar, ${fmt(card.novos_hoje)} hoje, ${how}`, onclick: () => { state.kind = card.kind; state.page = 1; state.section = 'items'; state.scope = 'kind'; if (card.pendentes && !card.novos) state.tab = 'pendente'; else if (state.tab === 'pendente' && !card.pendentes) state.tab = 'novo'; render(); } },
            el('span', { class: 'cc-name' }, card.label),
            el('span', { class: 'cc-line' }, el('strong', {}, fmt(card.novos)), el('small', {}, ' novos'),
                card.pendentes ? el('span', { class: 'pill hot' }, `${card.pendentes} aguard.`) : null,
                card.prioridade ? el('span', { class: 'pill hot' }, `${card.prioridade} prior.`) : card.reportados ? el('span', { class: 'pill' }, `${card.reportados} den.`) : null),
            el('small', { class: 'muted' }, how));
    }));
}

async function globalSearch(data, q, order) {
    const parts = await Promise.all(data.cards.map((c) => call(`/community/items?kind=${c.kind}&state=todos&page_size=10&order=${order}&q=${encodeURIComponent(q)}`).then((r) => ({ card: c, ...r })).catch(() => ({ card: c, items: [], total: 0 }))));
    return parts.filter((p) => p.items.length);
}

async function itemsSection(data, render) {
    const card = data.cards.find((c) => c.kind === state.kind);
    const refresh = () => render();
    const everywhere = state.scope === 'all' && state.q;
    const selected = new Set();
    const bar = el('div', { class: 'bulk-bar', hidden: true });
    const updateBar = () => {
        const items = [...selected];
        bar.hidden = !items.length;
        const pending = items.length && items.every((i) => i.pending);
        const hasReports = items.some((i) => i.reports.open);
        bar.replaceChildren(el('strong', {}, `${items.length} marcado(s)`),
            pending ? el('button', { type: 'button', class: 'primary', onclick: () => decidePending(items, 'approve', refresh) }, 'Aprovar e publicar marcados') : el('button', { type: 'button', class: 'primary', disabled: items.some((i) => i.pending), onclick: () => approve(items, refresh) }, 'Aprovar marcados'),
            pending ? el('button', { type: 'button', class: 'danger', onclick: () => decidePending(items, 'reject', refresh) }, 'Recusar marcados') : el('button', { type: 'button', class: 'danger', disabled: items.some((i) => i.pending), onclick: () => removeMany(items, refresh) }, 'Excluir marcados'),
            ...(hasReports && !pending ? [el('button', { type: 'button', onclick: () => dismissReports(items.filter((i) => i.reports.open), refresh) }, 'Dispensar denúncias dos marcados')] : []),
            el('button', { type: 'button', onclick: () => { selected.clear(); document.querySelectorAll('.row-check').forEach((c) => { c.checked = false; }); updateBar(); } }, 'Limpar seleção'));
    };
    selected.notify = updateBar;
    const searchBox = el('input', { type: 'search', placeholder: 'Buscar por palavra no título ou no texto…', value: state.q, 'aria-label': 'Buscar', autocomplete: 'off' });
    // só ao confirmar: buscar enquanto a pessoa digita redesenhava a tela e tirava o cursor do campo
    const go = () => { state.q = searchBox.value.trim(); state.page = 1; render(); };
    searchBox.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); go(); } });
    const scope = el('select', { 'aria-label': 'Onde buscar', onchange: (e) => { state.scope = e.target.value; if (state.q) render(); } },
        el('option', { value: 'kind', selected: state.scope === 'kind' }, `Só em ${card.label}`), el('option', { value: 'all', selected: state.scope === 'all' }, 'Em todos os tipos'));
    const order = el('select', { 'aria-label': 'Ordem', onchange: (e) => { state.order = e.target.value; state.page = 1; render(); } },
        el('option', { value: 'newest', selected: state.order === 'newest' }, 'Mais recentes primeiro'), el('option', { value: 'oldest', selected: state.order === 'oldest' }, 'Mais antigos primeiro'));
    const approvalSwitch = card.approval === null ? null : el('label', { class: 'switch mini-switch', 'data-help': 'Ligado: o envio só aparece no aplicativo depois que você aprovar. Desligado: publica direto e você confere depois aqui.' },
        el('span', {}, 'Exigir aprovação'),
        el('input', { type: 'checkbox', role: 'switch', checked: card.approval, disabled: !hasPermission('configure'), onchange: async (event) => {
            const wanted = event.target.checked;
            const sure = await confirmation(
                wanted ? `Exigir aprovação em “${card.label}”?` : `Publicar “${card.label}” na hora?`,
                wanted ? 'A partir de agora, tudo o que os alunos enviarem neste tipo fica esperando a sua aprovação e só aparece no aplicativo depois de aprovado. O aluno vê o aviso de que o envio passa por análise e o tempo médio. O que já está no ar não muda.'
                    : 'A partir de agora, os envios deste tipo aparecem no aplicativo assim que o aluno enviar, sem passar por aprovação. Os que já estão esperando continuam na fila até você decidir. Você ainda confere tudo depois, aqui na Central.',
                { label: wanted ? 'Exigir aprovação' : 'Publicar direto' });
            if (!sure) { event.target.checked = !wanted; return; }
            try { await call(`/community/approval/${state.kind}`, { method: 'PUT', body: JSON.stringify({ on: event.target.checked }) }); notice(event.target.checked ? 'Agora os envios esperam aprovação.' : 'Agora os envios são publicados na hora.'); render(); } catch (error) { event.target.checked = !event.target.checked; notice(error.message, true); }
        } }));
    const finder = el('div', { class: 'finder' }, el('div', { class: 'toolbar' }, searchBox, el('button', { type: 'button', onclick: go }, 'Buscar'), scope, order, approvalSwitch,
        state.q ? el('button', { type: 'button', onclick: () => { state.q = ''; state.page = 1; render(); } }, 'Limpar busca') : null),
    state.q ? el('p', { class: 'muted' }, `Buscando por “${state.q}” ${everywhere ? 'em todos os tipos' : `em ${card.label}`}. Procura no título, no texto e nos detalhes.`) : null);
    const states = [
        { key: 'novo', title: 'Novos', hint: 'ainda não conferidos', count: fmt(card.novos), hot: card.novos > 0 },
        { key: 'pendente', title: 'Aguardando aprovação', hint: 'não estão no ar', count: fmt(card.pendentes), hot: card.pendentes > 0 },
        { key: 'prioridade', title: 'Prioridade', hint: `${data.strong_reports}+ denúncias`, count: fmt(card.prioridade), hot: card.prioridade > 0 },
        { key: 'reportado', title: 'Denunciados', hint: 'com denúncia aberta', count: fmt(card.reportados), hot: card.reportados > 0 },
        { key: 'suspeito', title: 'Suspeitos de spam', hint: 'pela nota do filtro', count: '·' },
        { key: 'aprovado', title: 'Aprovados', hint: 'já conferidos', count: fmt(card.aprovados) },
        { key: 'alterado', title: 'Alterados depois', hint: 'mudaram após aprovar', count: '·' },
        { key: 'todos', title: 'Todos', hint: 'tudo que está no ar', count: fmt(card.total) },
    ];
    const tabs = tabbar(states, state.tab, (key) => { state.tab = key; state.page = 1; state.q = ''; render(); }, 'Estado dos itens');
    const exporter = el('button', { type: 'button', 'data-help': 'Baixa esta lista em planilha (CSV), com título, texto, estado, denúncias e nota de spam. Não há autoria: ela não existe no sistema.', onclick: () => exportList(card, state.tab, state.q).catch((error) => notice(error.message, true)) }, 'Exportar lista');
    const brtDay = (date) => date.toLocaleDateString('sv-SE', { timeZone: 'America/Sao_Paulo' });
    const days = Array.from({ length: card.serie.length }, (_, n) => { const d = new Date(); d.setDate(d.getDate() - (card.serie.length - 1 - n)); return brtDay(d); });
    const trend = el('details', { class: 'panel trend' }, el('summary', {}, `Envios por dia nos últimos 14 dias: ${card.label} (${fmt(card.serie.reduce((a, b) => a + b, 0))})`),
        chart(days, card.serie, { unit: 'envios em 14 dias', height: 150, name: `Envios por dia de ${card.label}`, types: false }));
    if (everywhere) {
        const parts = await globalSearch(data, state.q, state.order);
        return el('section', { class: 'grid' }, finder, bar,
            ...(parts.length ? parts.flatMap((p) => [el('h3', { class: 'result-head' }, `${p.card.label} · ${p.total} resultado(s)`), ...p.items.map((item) => row(item, refresh, selected, { kind: p.card.label, q: state.q }))]) : [el('p', { class: 'panel muted' }, 'Nada encontrado em nenhum tipo de conteúdo.')]));
    }
    const list = await call(`/community/items?kind=${state.kind}&state=${state.tab}&page=${state.page}&page_size=20&order=${state.order}${state.q ? `&q=${encodeURIComponent(state.q)}` : ''}`);
    const last = lastPage(list, state.page);
    if (last) { state.page = last; return itemsSection(data, render); }
    const pages = Math.max(1, Math.ceil(list.total / list.page_size));
    const all = el('label', { class: 'inline-check' }, el('input', { type: 'checkbox', 'aria-label': 'Marcar todos desta página', onchange: (e) => { document.querySelectorAll('.row-check').forEach((c, i) => { c.checked = e.target.checked; if (e.target.checked) selected.add(list.items[i]); else selected.delete(list.items[i]); }); updateBar(); } }), ' Marcar todos desta página');
    return el('section', { class: 'grid tight' }, tabs,
        card.approval ? el('p', { class: 'muted' }, 'A aprovação prévia está ligada: o envio só aparece no aplicativo depois de aprovado em “Aguardando aprovação”.') : el('p', { class: 'muted' }, 'Este tipo é publicado na hora. Aqui você confere depois: aprovar só tira o item da lista de novos, ele continua no aplicativo.'),
        finder,
        el('div', { class: 'toolbar' }, all, el('span', { class: 'grow' }), exporter),
        bar,
        ...(list.items.length ? list.items.map((item) => row(item, refresh, selected, { q: state.q })) : [el('p', { class: 'panel muted' }, state.q ? 'Nenhum item com essa busca nesta lista.' : 'Nada nesta lista.')]),
        el('div', { class: 'toolbar' }, el('button', { type: 'button', disabled: state.page <= 1, onclick: () => { state.page -= 1; render(); } }, 'Anterior'), el('span', { class: 'muted' }, `Página ${state.page} de ${pages} · ${fmt(list.total)} item(ns)`), el('button', { type: 'button', disabled: state.page >= pages, onclick: () => { state.page += 1; render(); } }, 'Próxima')),
        trend);
}

function askCode(title, description) {
    return new Promise((resolve) => {
        const dialog = $('#confirmation');
        let answer = null;
        const input = el('input', { 'aria-label': 'Código do autenticador', placeholder: 'Código de 6 dígitos', inputmode: 'numeric', autocomplete: 'one-time-code', maxlength: 8 });
        const errorText = el('p', { class: 'muted', role: 'alert', hidden: true });
        const form = el('form', { class: 'field-stack', onsubmit: (event) => {
            event.preventDefault();
            if (input.value.trim().length < 6) {
                errorText.hidden = false;
                errorText.textContent = 'Digite o código de 6 dígitos.';
                input.focus();
                return;
            }
            answer = input.value.trim();
            dialog.close();
        } },
            el('h2', {}, title),
            el('p', { class: 'muted' }, description),
            input,
            errorText,
            el('div', { class: 'toolbar end' },
                el('button', { type: 'button', onclick: () => dialog.close() }, 'Cancelar'),
                el('button', { type: 'submit', class: 'primary' }, 'Zerar agora')));
        dialog.replaceChildren(form);
        dialog.addEventListener('close', () => { dialog.replaceChildren(); resolve(answer); }, { once: true });
        dialog.showModal();
        input.focus();
    });
}

async function resetSection(render) {
    const info = await call('/community/reset');
    const total = info.tables.reduce((sum, t) => sum + t.count, 0);
    return el('section', { class: 'panel field-stack reset-panel' },
        el('h3', {}, 'Zerar a comunidade (só no seu computador)'),
        el('p', { class: 'muted' }, 'Apaga todo o conteúdo que os alunos enviam, os arquivos guardados, as denúncias e os dados de demonstração. Não mexe em turmas, matérias, docentes nem contas. Só o Owner, só em desenvolvimento local, e sempre pede o código do autenticador.'),
        el('div', { class: 'choice-row' }, info.tables.map((t) => el('div', { class: `choice static${t.count ? ' hot' : ''}` }, el('span', { class: 'choice-title' }, t.label), el('span', { class: 'n' }, fmt(t.count))))),
        info.available ? el('button', { class: 'danger', type: 'button', disabled: !total, onclick: async () => {
            const ok = await confirmation('Zerar toda a comunidade?', `Isso apaga ${fmt(total)} registro(s) e os arquivos guardados, e não dá para desfazer.`, { text: info.phrase, label: 'Continuar' });
            if (!ok) return;
            const code = await askCode('Confirme com o autenticador', 'Digite o código atual do seu aplicativo autenticador. Cada código vale uma vez.');
            if (!code) return;
            try { await call('/community/reset', { method: 'POST', body: JSON.stringify({ confirm: info.phrase, code }) }); notice('Comunidade zerada.'); render(); } catch (error) { notice(error.message, true); }
        } }, total ? 'Zerar tudo' : 'Nada para zerar') : el('p', { class: 'notice' }, `Indisponível: este recurso só liga em desenvolvimento local (ambiente atual: ${info.environment}).`));
}

export async function communityView(render, editTutorial) {
    const [data, summary] = await Promise.all([call('/community/overview'), call('/moderation/summary').catch(() => ({}))]);
    const t = data.totals;
    const reports = (summary.reports || 0) + (summary.tutorials || 0);
    const modeText = { off: 'Desligado', mark: 'Só sinaliza', hold: 'Segura', block: 'Recusa' }[data.spam_mode];
    const canConfigure = hasPermission('configure');
    const sections = [
        { key: 'items', title: 'Conteúdo', hint: 'cartões, listas e conferência', count: fmt(t.novos), hot: t.novos > 0 },
        { key: 'moderation', title: 'Denúncias e guias', hint: 'decidir o que fica', count: fmt(reports), hot: reports > 0 },
        { key: 'approvals', title: 'Aprovação de envios', hint: 'fila e regras de aprovação', count: fmt(summary.submissions || 0), hot: (summary.submissions || 0) > 0 },
        { key: 'rules', title: 'Spam e limites', hint: `filtro: ${modeText}`, count: fmt(t.prioridade), hot: t.prioridade > 0 },
        ...(hasPermission('owner') ? [{ key: 'reset', title: 'Zerar dados de teste', hint: 'só local, com 2FA' }] : []),
    ];
    const embedded = async (view) => el('div', { class: 'grid' }, ...(await view()).slice(1));
    const body = state.section === 'rules' ? el('div', { class: 'grid' }, await rulesPanel(render), ...(canConfigure ? [el('h2', {}, 'Limites de tamanho e quantidade'), ...(await limitsView(render)).slice(1)] : []))
        : state.section === 'reset' ? await resetSection(render)
            : state.section === 'moderation' ? await embedded(() => moderationView(render, editTutorial, { rules: false }))
                : state.section === 'approvals' ? await embedded(() => approvalsView(render, { rules: false }))
                    : await itemsSection(data, render);
    return el('div', { class: 'grid' },
        pageHeader('Central da comunidade', `${fmt(t.novos)} novos · ${fmt(t.pendentes)} aguardando aprovação · ${fmt(t.prioridade)} em prioridade · ${fmt(t.novos_hoje)} chegaram hoje · filtro de spam: ${modeText.toLowerCase()}`),
        cards(data, render),
        tabbar(sections, state.section, (key) => { state.section = key; render(); }, 'Seção'),
        el('p', { class: 'muted section-note' }, SECTION_NOTES[state.section]),
        body);
}
