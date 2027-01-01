import { call, callDetail, closeDrawer, confirmation, counted, currentUser, el, hasPermission, lastPage, notice, openDrawer, when } from './dashboard-core.js';
import { pageHeader, tile } from './dashboard-ui.js';

const STATUS = { open: 'Aberto', in_review: 'Em análise', waiting_student: 'Aguardando aluno', answered: 'Respondido', resolved: 'Resolvido', closed: 'Encerrado' };
const STATUS_FILTER = { all: 'Todos (incluir encerrados)', ...STATUS };
const CATEGORY = { bug: 'Problema no app', help: 'Ajuda', suggestion: 'Sugestão', praise: 'Elogio', complaint: 'Reclamação', review_question: 'Questionar avaliação', material_problem: 'Problema em material', group_problem: 'Problema em grupo', lost_item_problem:'Achados e perdidos', moderation_review: 'Revisão de moderação', personal_data_error: 'Dado pessoal por engano', other: 'Outro' };
const AREA = { forum: 'Dúvidas e posts', reply: 'Respostas do fórum', reviews: 'Avaliações de docentes', materials: 'Materiais', 'lost-items': 'Achados e perdidos', groups: 'Grupos das turmas', tutorials: 'Guias', reports: 'Denúncias', support: 'Chamados', other: 'Outro lugar' };
const PRIORITY = { low: 'Baixa', normal: 'Normal', high: 'Alta', urgent: 'Urgente' };
const RELATED = { notice: 'um aviso de achados e perdidos', review: 'uma avaliação', group: 'um grupo', material: 'um material', post: 'uma publicação', reply: 'uma resposta', tutorial: 'um guia', report: 'uma denúncia' };
const SENDER = { student: 'Aluno', staff: 'Atendimento', note: 'Nota interna' };
const filters = { status: '', category: '', priority: '', assignee: '', q: '', page: 1 };

const select = (label, key, options, emptyLabel = 'Todos') => el('label', {}, label,
    el('select', { onchange: (event) => { filters[key] = event.target.value; filters.page = 1; filters.refresh(); } },
        el('option', { value: '' }, emptyLabel),
        Object.entries(options).map(([value, text]) => el('option', { value, selected: filters[key] === value }, text))));

async function open(id, render) {
    const [ticket, team] = await Promise.all([
        callDetail(`/tickets/${id}`),
        hasPermission('accounts') ? call('/accounts').catch(() => []) : Promise.resolve([]),
    ]);
    const field = el('textarea', { rows: 4, maxlength: 4000, 'aria-label': 'Mensagem', placeholder: 'Resposta ao aluno ou nota interna' });
    const status = el('select', { 'aria-label': 'Estado depois da resposta' }, ['answered', 'waiting_student', 'resolved', 'closed'].map((value) => el('option', { value }, STATUS[value])));
    const outcome = el('select', { 'aria-label': 'Decisão do recurso' }, [['', 'Análise em andamento'], ['accepted', 'Recurso aceito'], ['rejected', 'Recurso não acolhido']].map(([value, label]) => el('option', { value }, label)));
    const send = async (path, body, message) => {
        if (field.value.trim().length < 5) return notice('Escreva ao menos 5 caracteres.', true);
        try { await call(`/tickets/${id}${path}`, { method: 'POST', body: JSON.stringify(body) }); notice(message); closeDrawer(); render(); }
        catch (error) { notice(error.message, true); }
    };
    const change = async (body) => {
        try { await call(`/tickets/${id}`, { method: 'PATCH', body: JSON.stringify(body) }); notice('Chamado atualizado.'); closeDrawer(); render(); }
        catch (error) { notice(error.message, true); }
    };
    const activeTeam = team.filter((a) => a.enabled);
    const assignSelect = activeTeam.length ? el('label', {}, 'Atribuir a',
        el('select', { 'aria-label': 'Atribuir responsável', onchange: (event) => change({ assign: true, assigned_to: event.target.value || null }) },
            el('option', { value: '', selected: !ticket.assigned_to }, 'Sem responsável'),
            activeTeam.map((a) => el('option', { value: a.id, selected: ticket.assigned_to === a.id }, a.username)))) : null;
    let blocked = null;
    if (ticket.blocked) {
        const settings = await call('/approvals/settings').catch(() => null);
        const stop = async (rule) => {
            if (!await confirmation('Parar de bloquear esta grafia?', `"${rule.label}" deixa de ser recusada em todo o aplicativo.`)) return;
            const rules = settings.personal_data;
            if (rule.code === 'phone_landline') rules.landline = false;
            else rules.formats = { ...rules.formats, [rule.code]: false };
            const body = { kinds: Object.fromEntries(settings.kinds.map((k) => [k.kind, k.held])), review_hours: settings.review_hours, max_pending_per_kind: settings.max_pending_per_kind ?? 500, blocked_terms: settings.blocked_terms, hold_links: settings.hold_links, expire_days: settings.expire_days, personal_data: rules };
            try { await call('/approvals/settings', { method: 'PUT', body: JSON.stringify(body) }); notice('Grafia liberada.'); closeDrawer(); render(); }
            catch (error) { notice(error.message, true); }
        };
        const found = (settings?.personal_formats || []).filter((f) => ticket.blocked.formats.includes(f.code));
        blocked = el('section', { class: 'panel field-stack' },
            el('h3', {}, 'Envio barrado vinculado'),
            el('p', {}, `Onde: ${AREA[ticket.blocked.area] || 'Outro lugar'}`),
            ticket.blocked.shapes.length ? el('p', { class: 'pre' }, `Desenho do trecho (# número, x letra): ${ticket.blocked.shapes.join('  ·  ')}`) : null,
            el('p', { class: 'muted' }, 'O texto original não foi guardado.'),
            found.map((rule) => el('div', { class: 'toolbar' }, el('span', { class: 'grow' }, `${rule.label} (${rule.example})`),
                rule.on && hasPermission('configure') ? el('button', { type: 'button', onclick: () => void stop(rule) }, 'Parar de bloquear') : el('span', { class: 'badge' }, rule.on ? 'Bloqueando' : 'Liberada'))),
            el('div', { class: 'toolbar end' }, el('button', { type: 'button', onclick: () => { closeDrawer(); document.querySelector('nav [data-view="approvals"]').click(); } }, 'Ajustar regras de dados pessoais')));
    }
    openDrawer(
        el('h2', {}, `#${ticket.number} · ${ticket.title}`),
        blocked,
        el('p', { class: 'muted' }, `${CATEGORY[ticket.category] || ticket.category} · aberto em ${when(ticket.created_at)}`
            + (ticket.related_type ? ` · refere-se a ${RELATED[ticket.related_type] || 'um conteúdo'}` : '')),
        ticket.related_label ? el('p', { class: 'item' }, ticket.related_label) : null,
        ticket.category === 'moderation_review' ? el('p', { class: 'muted' }, `${ticket.appeal_author_proven ? 'Posse de credencial de autoria comprovada.' : 'Autoria não comprovada; pedido de revisão permitido.'} ${ticket.appeal_decision_id ? `Decisão vinculada: ${ticket.appeal_decision_id}. Outro integrante deve concluir o recurso da própria decisão.` : 'Sem decisão vinculada automaticamente; conferir a referência.'}`) : null,
        el('div', { class: 'toolbar' },
            el('label', {}, 'Prioridade', el('select', { onchange: (event) => change({ priority: event.target.value }) },
                Object.entries(PRIORITY).map(([value, text]) => el('option', { value, selected: ticket.priority === value }, text)))),
            assignSelect,
            el('span', { class: 'badge' }, STATUS[ticket.status]),
            !assignSelect ? el('span', { class: 'muted' }, ticket.assigned_name ? `Responsável: ${ticket.assigned_name}` : 'Sem responsável') : null,
            el('button', { onclick: () => change({ assign: true, assigned_to: null }), hidden: !ticket.assigned_to }, 'Liberar'),
            el('button', { onclick: () => change({ assign: true, assigned_to: currentUser()?.id }), hidden: !currentUser()?.id || ticket.assigned_to === currentUser()?.id }, 'Assumir')),
        el('div', { class: 'list' }, ticket.messages.map((m) => el('div', {}, el('div', { class: 'item' },
            el('span', { class: 'badge' }, SENDER[m.sender]), m.admin ? el('span', { class: 'muted' }, m.admin + ' · ') : null, el('span', { class: 'muted' }, when(m.created_at)),
            el('p', { class: 'pre' }, m.body))))),
        field,
        el('div', { class: 'toolbar' }, status,
            ticket.category === 'moderation_review' ? outcome : null,
            el('button', { class: 'primary', onclick: () => send('/reply', { body: field.value.trim(), status: status.value, appeal_outcome: outcome.value || null }, 'Resposta enviada ao aluno.') }, 'Responder ao aluno'),
            el('button', { onclick: () => send('/note', { body: field.value.trim() }, 'Nota interna salva.') }, 'Salvar nota interna'),
            el('button', { onclick: () => change({ status: 'in_review' }) }, 'Marcar em análise')));
}

export async function supportView(render) {
    filters.refresh = render;
    const params = new URLSearchParams({ page: String(filters.page), page_size: '25' });
    for (const key of ['status', 'category', 'priority', 'assignee', 'q']) if (filters[key]) params.set(key, filters[key]);
    const [page, summary] = await Promise.all([call(`/tickets?${params}`), call('/tickets/summary')]);
    const last = lastPage(page, filters.page);
    if (last) { filters.page = last; return supportView(render); }
    const pages = Math.max(1, Math.ceil(page.total / page.page_size));
    return [
        pageHeader('Chamados de suporte', 'Mensagens dos alunos. Toque em um chamado para responder.', el('button', { onclick: render }, 'Atualizar')),
        el('div', { class: 'grid g6' }, Object.entries(STATUS).map(([key, label]) => tile(label, summary[key] ?? 0))),
        el('div', { class: 'panel' },
            el('div', { class: 'toolbar filters' },
                select('Estado', 'status', STATUS_FILTER, 'Ativos (exceto encerrados)'),
                select('Assunto', 'category', CATEGORY),
                select('Prioridade', 'priority', PRIORITY),
                select('Responsável', 'assignee', { me: 'Meus', none: 'Sem responsável' }),
                el('label', {}, 'Buscar', el('input', { type: 'search', 'aria-label': 'Buscar no título', placeholder: 'Título ou #número', value: filters.q, maxlength: 60,
                    onchange: (event) => { filters.q = event.target.value.trim(); filters.page = 1; render(); } }))),
            page.items.length
                ? el('div', { class: 'table-scroll' }, el('table', {}, el('thead', {}, el('tr', {}, ['Nº', 'Título', 'Assunto', 'Estado', 'Prioridade', 'Responsável', 'Atualizado'].map((h) => el('th', {}, h)))),
                    el('tbody', {}, page.items.map((t) => el('tr', { class: 'clickable', tabindex: 0, onclick: () => open(t.id, render), onkeydown: (event) => event.key === 'Enter' && open(t.id, render) },
                        el('td', {}, `#${t.number}`), el('td', { class: 'clip' }, t.title), el('td', {}, CATEGORY[t.category]), el('td', {}, STATUS[t.status]),
                        el('td', {}, PRIORITY[t.priority]), el('td', {}, t.assigned_name || '—'), el('td', {}, when(t.updated_at)))))))
                : el('p', { class: 'muted' }, 'Nenhum chamado com esses filtros.'),
            el('div', { class: 'pager' },
                el('button', { disabled: filters.page <= 1, onclick: () => { filters.page--; render(); } }, 'Anterior'),
                el('span', { class: 'muted' }, `Página ${filters.page} de ${pages} · ${counted(page.total, 'chamado', 'chamados')}`),
                el('button', { disabled: filters.page >= pages, onclick: () => { filters.page++; render(); } }, 'Próxima'))),
        hasPermission('support') ? null : el('p', { class: 'muted' }, 'Seu cargo não atende chamados.'),
    ];
}
