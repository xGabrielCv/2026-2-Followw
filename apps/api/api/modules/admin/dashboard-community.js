// Central da comunidade: tudo o que os alunos enviam, com cartões, conferência, edição e filtros.
import { call, confirmation, closeDrawer, downloadData, el, hasPermission, notice, openDrawer, when } from './dashboard-core.js';
import { chart, fmt, pageHeader, tile } from './dashboard-ui.js';
import { attachments } from './dashboard-files.js';
import { moderationView } from './dashboard-moderation.js';
import { approvalsView } from './dashboard-approvals.js';

const TABS = [
    ['novo', 'Novos'], ['pendente', 'Aguardando aprovação'], ['prioridade', 'Prioridade'], ['reportado', 'Denunciados'],
    ['suspeito', 'Suspeitos de spam'], ['aprovado', 'Aprovados'], ['alterado', 'Alterados depois'], ['todos', 'Todos'],
];
const STATE = { novo: ['Novo', 'warn'], pendente: ['Aguardando aprovação', 'warn'], aprovado: ['Aprovado', 'ok'], editado: ['Aprovado e editado', 'ok'], alterado: ['Mudou depois de aprovado', 'warn'] };
const REASONS = { spam: 'Spam', abuse: 'Ofensivo', personal_data: 'Dado pessoal', wrong: 'Informação errada', other: 'Outro' };
const state = { kind: 'review', tab: 'novo', q: '', page: 1, section: 'items' };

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
    if (!item.pending) { try { detail = await call(`/community/item/${item.kind}/${item.id}`); } catch (error) { notice(error.message, true); return; } }
    const canEdit = detail && Object.keys(detail.edit).length > 0;
    const inputs = {};
    const form = canEdit ? el('form', { class: 'field-stack' },
        ...Object.entries(detail.edit).map(([name, f]) => {
            const input = f.multiline ? el('textarea', { rows: 6, maxlength: 6000 }, f.value) : el('input', { value: f.value, maxlength: 6000 });
            inputs[name] = input;
            return el('label', {}, f.label, input);
        }),
        el('label', {}, 'Anotação para o registro (opcional, sem dado pessoal)', el('input', { name: 'note', maxlength: 300 })),
        el('button', { class: 'primary', type: 'submit' }, 'Salvar edição e marcar como aprovado')) : null;
    form?.addEventListener('submit', async (event) => {
        event.preventDefault();
        const fields = Object.fromEntries(Object.entries(inputs).map(([k, v]) => [k, v.value]));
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
    const reason = action === 'reject' ? await confirmation('Recusar este envio?', 'Ele não vai subir para o aplicativo.', { reason: true, label: 'Recusar' }) : true;
    if (!reason) return;
    try {
        await call('/approvals', { method: 'POST', body: JSON.stringify({ action, ids: items.map((i) => i.id), reason: action === 'reject' ? reason : undefined }) });
        notice(action === 'approve' ? 'Publicado.' : 'Recusado.'); await refresh();
    } catch (error) { notice(error.message, true); }
}

async function dismissReports(items, refresh) {
    const reason = await confirmation('Dispensar as denúncias?', 'As denúncias abertas são encerradas como sem fundamento. O conteúdo continua no aplicativo.', { reason: true, label: 'Dispensar denúncias' });
    if (!reason) return;
    const byKind = new Map();
    for (const item of items) byKind.set(item.kind, [...(byKind.get(item.kind) || []), item.id]);
    try {
        for (const [kind, ids] of byKind) await call(`/community/${kind}/dismiss-reports`, { method: 'POST', body: JSON.stringify({ ids, reason }) });
        notice('Denúncias dispensadas.'); await refresh();
    } catch (error) { notice(error.message, true); }
}

async function exportList(card, tab, q) {
    const rows = [];
    for (let page = 1; page <= 20; page += 1) {
        const part = await call(`/community/items?kind=${card.kind}&state=${tab}&page=${page}&page_size=50${q ? `&q=${encodeURIComponent(q)}` : ''}`);
        rows.push(...part.items.map((i) => ({ tipo: card.label, titulo: i.title, texto: i.detail || '', estado: i.state, criado_em: i.created_at, denuncias_abertas: i.reports.open, nota_spam: i.spam.score, motivos_spam: i.spam.reasons.join(' | ') })));
        if (rows.length >= part.total) break;
    }
    downloadData(`comunidade-${card.kind}-${tab}`, rows, 'csv');
}

async function remove(item, refresh) {
    const reason = await confirmation('Excluir este conteúdo?', 'Ele sai do aplicativo para todos e não dá para desfazer.', { reason: true, label: 'Sim, excluir' });
    if (!reason) return;
    try {
        await call(`/content/${item.kind}/${item.id}`, { method: 'DELETE', body: JSON.stringify({ reason }) });
        notice('Conteúdo excluído.'); await refresh();
    } catch (error) { notice(error.message, true); }
}

function row(item, refresh, selected) {
    const [label, tone] = STATE[item.state] || [item.state, ''];
    const check = el('input', { type: 'checkbox', 'aria-label': 'Selecionar', onchange: (e) => (e.target.checked ? selected.add(item) : selected.delete(item)) });
    const actions = item.pending ? [
        hasPermission('moderate') ? el('button', { class: 'primary', type: 'button', onclick: () => decidePending([item], 'approve', refresh) }, 'Aprovar e publicar') : null,
        el('button', { type: 'button', onclick: () => decidePending([item], 'reject', refresh) }, 'Recusar'),
    ] : [
        item.reports.open ? el('button', { type: 'button', onclick: () => dismissReports([item], refresh) }, 'Dispensar denúncias') : null,
        item.state === 'aprovado' || item.state === 'editado' ? null : el('button', { class: 'primary', type: 'button', onclick: () => approve([item], refresh) }, 'Aprovar'),
        el('button', { type: 'button', onclick: () => remove(item, refresh) }, 'Excluir'),
    ];
    return el('article', { class: `panel community-item${item.priority ? ' priority' : ''}` },
        item.pending ? null : check,
        el('div', { class: 'grow' },
            el('div', {}, el('strong', {}, item.title || '(sem título)'), ' ',
                el('span', { class: `badge ${tone}` }, label), spamBadge(item.spam),
                item.priority ? el('span', { class: 'badge warn' }, 'Prioridade: muito denunciado') : item.reports.open ? el('span', { class: 'badge' }, `${item.reports.open} denúncia(s)`) : null,
                item.photos ? el('span', { class: 'badge' }, `${item.photos} foto(s)`) : null, item.filename ? el('span', { class: 'badge' }, item.filename) : null),
            el('p', { class: 'muted community-text' }, (item.detail || '').slice(0, 280)),
            el('p', { class: 'muted' }, when(item.created_at), item.reviewed_at ? ` · conferido em ${when(item.reviewed_at)}` : '')),
        el('div', { class: 'toolbar' }, el('button', { type: 'button', onclick: () => openItem(item, refresh) }, item.kind === 'material' || item.photos ? 'Ver e editar' : 'Ler e editar'), ...actions));
}

function cards(data, render) {
    return el('div', { class: 'community-cards' }, data.cards.map((card) => {
        const open = state.kind === card.kind;
        return el('button', { type: 'button', class: `panel community-card${open ? ' open' : ''}`, 'aria-pressed': open, onclick: () => { state.kind = card.kind; state.page = 1; state.section = 'items'; if (card.pendentes && !card.novos) state.tab = 'pendente'; render(); } },
            el('strong', {}, card.label),
            el('span', { class: 'value' }, fmt(card.novos), el('small', {}, ' novos')),
            el('span', { class: 'muted' }, `${fmt(card.total)} no ar · ${fmt(card.novos_hoje)} hoje`),
            el('span', {}, card.pendentes ? el('span', { class: 'badge warn' }, `${card.pendentes} aguardando`) : null, card.prioridade ? el('span', { class: 'badge warn' }, `${card.prioridade} prioridade`) : card.reportados ? el('span', { class: 'badge' }, `${card.reportados} denunciado(s)`) : null),
            card.approval === null ? el('span', { class: 'muted' }, 'Publica direto') : el('span', { class: `badge ${card.approval ? 'warn' : 'ok'}` }, card.approval ? 'Exige aprovação' : 'Envio automático'));
    }));
}

async function itemsSection(data, render) {
    const card = data.cards.find((c) => c.kind === state.kind);
    const refresh = () => render();
    const list = await call(`/community/items?kind=${state.kind}&state=${state.tab}&page=${state.page}&page_size=20${state.q ? `&q=${encodeURIComponent(state.q)}` : ''}`);
    const selected = new Set();
    const tabs = el('div', { class: 'tabs', role: 'group', 'aria-label': 'Estado' }, TABS.map(([key, label]) => {
        const counts = { novo: card.novos, pendente: card.pendentes, prioridade: card.prioridade, reportado: card.reportados, aprovado: card.aprovados, todos: card.total };
        return el('button', { type: 'button', 'aria-pressed': state.tab === key, onclick: () => { state.tab = key; state.page = 1; render(); } }, label, counts[key] ? ` (${counts[key]})` : '');
    }));
    const search = el('input', { type: 'search', placeholder: 'Buscar no texto', value: state.q, 'aria-label': 'Buscar' });
    search.addEventListener('keydown', (e) => { if (e.key === 'Enter') { state.q = search.value.trim(); state.page = 1; render(); } });
    const bulk = !['pendente', 'aprovado'].includes(state.tab) ? el('button', { type: 'button', class: 'primary', onclick: () => (selected.size ? approve([...selected], refresh) : notice('Marque os itens que quer aprovar.', true)) }, 'Aprovar marcados') : null;
    const dismiss = ['reportado', 'prioridade'].includes(state.tab) ? el('button', { type: 'button', onclick: () => (selected.size ? dismissReports([...selected], refresh) : notice('Marque os itens cujas denúncias não têm fundamento.', true)) }, 'Dispensar denúncias dos marcados') : null;
    const exporter = el('button', { type: 'button', 'data-help': 'Baixa esta lista em planilha (CSV), com título, texto, estado, denúncias e nota de spam. Não há autoria: ela não existe no sistema.', onclick: () => exportList(card, state.tab, state.q).catch((error) => notice(error.message, true)) }, 'Exportar lista');
    const days = Array.from({ length: card.serie.length }, (_, n) => { const d = new Date(); d.setDate(d.getDate() - (card.serie.length - 1 - n)); return d.toISOString().slice(0, 10); });
    const pages = Math.max(1, Math.ceil(list.total / list.page_size));
    const approvalSwitch = card.approval === null ? null : el('label', { class: 'switch', 'data-help': 'Ligado: o envio só aparece no aplicativo depois que você aprovar. Desligado: publica direto e você confere depois aqui.' },
        el('span', {}, `Exigir aprovação antes de publicar (${card.label})`),
        el('input', { type: 'checkbox', role: 'switch', checked: card.approval, disabled: !hasPermission('configure'), onchange: async (event) => {
            try { await call(`/community/approval/${state.kind}`, { method: 'PUT', body: JSON.stringify({ on: event.target.checked }) }); notice(event.target.checked ? 'Agora os envios esperam aprovação.' : 'Agora os envios são publicados na hora.'); render(); } catch (error) { event.target.checked = !event.target.checked; notice(error.message, true); }
        } }));
    return el('section', { class: 'grid' },
        approvalSwitch ? el('div', { class: 'panel' }, approvalSwitch) : null,
        el('div', { class: 'panel' }, el('h3', {}, `Envios por dia: ${card.label}`), chart(days, card.serie, { unit: 'envios em 14 dias', height: 160, name: `Envios por dia de ${card.label}`, types: false })),
        el('div', { class: 'toolbar' }, tabs, el('span', { class: 'grow' }), search, bulk, dismiss, exporter),
        card.approval === false || card.approval === null ? el('p', { class: 'muted' }, 'Este tipo é publicado na hora. Aqui você confere depois: aprovar só tira o item da lista de novos, ele continua no aplicativo.') : el('p', { class: 'muted' }, 'A aprovação prévia está ligada: o envio só aparece no aplicativo depois de aprovado em “Aguardando aprovação”.'),
        ...(list.items.length ? list.items.map((item) => row(item, refresh, selected)) : [el('p', { class: 'panel muted' }, 'Nada nesta lista.')]),
        el('div', { class: 'toolbar' }, el('button', { type: 'button', disabled: state.page <= 1, onclick: () => { state.page -= 1; render(); } }, 'Anterior'), el('span', { class: 'muted' }, `Página ${state.page} de ${pages} · ${fmt(list.total)} item(ns)`), el('button', { type: 'button', disabled: state.page >= pages, onclick: () => { state.page += 1; render(); } }, 'Próxima')));
}

async function rulesSection(render) {
    const [{ hub, spam }, { quotas }] = await Promise.all([call('/community/settings'), call('/community/quotas')]);
    const canEdit = hasPermission('configure');
    const num = (value, min, max, name) => el('input', { type: 'number', name, min, max, value, disabled: !canEdit, required: true });
    const check = (name, value, label) => el('label', { class: 'switch' }, el('span', {}, label), el('input', { type: 'checkbox', role: 'switch', name, checked: value, disabled: !canEdit }));
    const form = el('form', { class: 'panel field-stack' },
        el('h3', {}, 'Filtro de spam'),
        el('p', { class: 'muted' }, 'Todo envio passa por ele. “Só sinalizar” mantém tudo como era: o item entra, mas aparece em “Suspeitos de spam”.'),
        el('label', {}, 'O que fazer com spam', el('select', { name: 'mode', disabled: !canEdit },
            [['off', 'Desligado'], ['mark', 'Só sinalizar (padrão)'], ['hold', 'Segurar para aprovação'], ['block', 'Recusar o muito suspeito e segurar o suspeito']].map(([v, l]) => el('option', { value: v, selected: spam.mode === v }, l)))),
        el('div', { class: 'grid cols-3' }, el('label', {}, 'Segurar a partir da nota', num(spam.hold_score, 10, 100, 'hold_score')), el('label', {}, 'Recusar a partir da nota', num(spam.block_score, 20, 100, 'block_score')), el('label', {}, 'Máximo de links por texto', num(spam.max_links, 0, 20, 'max_links'))),
        el('div', { class: 'grid cols-3' }, el('label', {}, 'Textos idênticos em 10 min (0 = desliga)', num(spam.duplicate_limit, 0, 50, 'duplicate_limit')), el('label', {}, 'Modo enxurrada: novos do mesmo tipo em 10 min (0 = desliga)', num(spam.flood_threshold, 0, 500, 'flood_threshold')), el('label', {}, 'Denúncias para subir na prioridade', num(hub.strong_reports, 1, 20, 'strong_reports'))),
        check('flag_shorteners', spam.flag_shorteners, 'Desconfiar de link encurtado'), check('flag_commercial', spam.flag_commercial, 'Desconfiar de propaganda, golpe e apostas'),
        check('flag_repetition', spam.flag_repetition, 'Desconfiar de repetição e texto sem sentido'), check('flag_caps', spam.flag_caps, 'Desconfiar de texto gritado'),
        el('label', {}, 'Endereços sempre bloqueados (um por linha)', el('textarea', { name: 'domains', rows: 4, disabled: !canEdit, placeholder: 'exemplo.com' }, spam.blocked_domains.join('\n'))),
        canEdit ? el('button', { class: 'primary', type: 'submit' }, 'Salvar regras') : null);
    form.addEventListener('submit', async (event) => {
        event.preventDefault();
        const f = form.elements;
        const body = { hub: { strong_reports: Number(f.strong_reports.value) }, spam: { mode: f.mode.value, hold_score: Number(f.hold_score.value), block_score: Number(f.block_score.value), max_links: Number(f.max_links.value), duplicate_limit: Number(f.duplicate_limit.value), flood_threshold: Number(f.flood_threshold.value), flag_shorteners: f.flag_shorteners.checked, flag_commercial: f.flag_commercial.checked, flag_repetition: f.flag_repetition.checked, flag_caps: f.flag_caps.checked, blocked_domains: f.domains.value.split('\n').map((s) => s.trim()).filter(Boolean) } };
        try { await call('/community/settings', { method: 'PUT', body: JSON.stringify(body) }); notice('Regras salvas.'); render(); } catch (error) { notice(error.message, true); }
    });
    const sample = el('textarea', { rows: 3, placeholder: 'Cole aqui um texto para ver a nota do filtro (nada é salvo)' });
    const result = el('p', { class: 'muted', role: 'status' });
    const tryIt = el('button', { type: 'button', onclick: async () => {
        try {
            const r = await call('/community/spam/test', { method: 'POST', body: JSON.stringify({ text: sample.value }) });
            result.replaceChildren(el('strong', {}, `Nota ${r.score}/100 (${r.level}) — ${r.action}.`), el('ul', {}, r.reasons.map((x) => el('li', {}, x))));
        } catch (error) { notice(error.message, true); }
    } }, 'Testar texto');
    const edits = {};
    const quotaRows = quotas.map((q) => {
        const hour = el('input', { type: 'number', min: 1, max: 2000, value: q.hour, disabled: !canEdit });
        const dayInput = el('input', { type: 'number', min: 0, max: 20000, value: q.day, disabled: !canEdit });
        edits[q.key] = { q, hour, dayInput };
        return el('tr', {}, el('td', {}, q.label, q.custom ? el('span', { class: 'badge warn' }, 'personalizado') : null), el('td', {}, hour), el('td', {}, dayInput), el('td', { class: 'muted' }, `padrão ${q.default_hour}/h · ${q.default_day}/dia`));
    });
    const saveQuotas = el('button', { class: 'primary', type: 'button', hidden: !canEdit, onclick: async () => {
        const overrides = {};
        for (const [key, { q, hour, dayInput }] of Object.entries(edits)) {
            if (Number(hour.value) !== q.default_hour || Number(dayInput.value) !== q.default_day) overrides[key] = { hour: Number(hour.value), day: Number(dayInput.value) };
        }
        try { await call('/community/quotas', { method: 'PUT', body: JSON.stringify({ overrides }) }); notice('Limites salvos.'); render(); } catch (error) { notice(error.message, true); }
    } }, 'Salvar limites');
    return el('section', { class: 'grid' }, form,
        el('div', { class: 'panel field-stack' }, el('h3', {}, 'Testar o filtro'), sample, el('div', { class: 'toolbar' }, tryIt), result),
        el('div', { class: 'panel field-stack' }, el('h3', {}, 'Limites de criação por rede'),
            el('p', { class: 'muted' }, 'Quantos envios cada rede pode fazer por hora e por dia (0 em “dia” tira o teto diário). Vale em até 30 segundos.'),
            el('table', {}, el('thead', {}, el('tr', {}, ['Tipo', 'Por hora', 'Por dia', ''].map((h) => el('th', {}, h)))), el('tbody', {}, quotaRows)), saveQuotas));
}

async function resetSection(render) {
    const info = await call('/community/reset');
    return el('section', { class: 'panel field-stack' },
        el('h3', {}, 'Zerar a comunidade (só no seu computador)'),
        el('p', { class: 'muted' }, 'Apaga todo o conteúdo que os alunos enviam, os arquivos guardados, as denúncias e os dados de demonstração. Não mexe em turmas, matérias, docentes nem contas.'),
        el('table', {}, el('tbody', {}, info.tables.map((t) => el('tr', {}, el('td', {}, t.label), el('td', {}, fmt(t.count)))))),
        info.available ? el('button', { class: 'danger', type: 'button', onclick: async () => {
            const ok = await confirmation('Zerar toda a comunidade?', 'Isso apaga tudo da lista acima e não dá para desfazer.', { text: info.phrase, label: 'Zerar tudo' });
            if (!ok) return;
            try { await call('/community/reset', { method: 'POST', body: JSON.stringify({ confirm: info.phrase }) }); notice('Comunidade zerada.'); render(); } catch (error) { notice(error.message, true); }
        } }, 'Zerar tudo') : el('p', { class: 'notice' }, `Indisponível: este recurso só liga em desenvolvimento local (ambiente atual: ${info.environment}).`));
}

export async function communityView(render, editTutorial) {
    const data = await call('/community/overview');
    const t = data.totals;
    const summary = await call('/moderation/summary').catch(() => ({}));
    const count = (n) => (n ? ` (${n})` : '');
    const sections = [['items', 'Conteúdo'], ['moderation', `Denúncias e guias${count((summary.reports || 0) + (summary.tutorials || 0))}`], ['approvals', `Aprovação de envios${count(summary.submissions)}`], ['rules', 'Spam e limites'], ...(hasPermission('owner') ? [['reset', 'Zerar dados de teste']] : [])];
    const embedded = async (view) => el('div', { class: 'grid' }, ...(await view()).slice(1));
    const body = state.section === 'rules' ? await rulesSection(render)
        : state.section === 'reset' ? await resetSection(render)
            : state.section === 'moderation' ? await embedded(() => moderationView(render, editTutorial))
                : state.section === 'approvals' ? await embedded(() => approvalsView(render))
                    : await itemsSection(data, render);
    return el('div', { class: 'grid' },
        pageHeader('Central da comunidade', 'Tudo o que os alunos enviam: confira, aprove, edite ou exclua. O que tem muitas denúncias sobe sozinho.'),
        el('div', { class: 'grid g4' }, tile('Novos para conferir', fmt(t.novos)), tile('Aguardando aprovação', fmt(t.pendentes), { warn: t.pendentes > 0 }), tile('Prioridade (denúncias)', fmt(t.prioridade), { warn: t.prioridade > 0, hint: `${data.strong_reports}+ denúncias abertas` }), tile('Chegaram hoje', fmt(t.novos_hoje), { hint: `Filtro de spam: ${{ off: 'desligado', mark: 'só sinaliza', hold: 'segura', block: 'recusa' }[data.spam_mode]}` })),
        cards(data, render),
        el('div', { class: 'tabs' }, sections.map(([key, label]) => el('button', { type: 'button', 'aria-pressed': state.section === key, onclick: () => { state.section = key; render(); } }, label))),
        body);
}
