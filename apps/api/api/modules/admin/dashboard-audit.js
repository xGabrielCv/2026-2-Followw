import { call, downloadData, el, notice, ROLES, when } from './dashboard-core.js';
import { actionName, pageHeader } from './dashboard-ui.js';

const state = { page: 1, page_size: 20, order: 'newest' };

export async function auditView(render) {
    const query = new URLSearchParams(Object.entries(state).filter(([, value]) => value !== '').map(([key, value]) => [key, String(value)]));
    const result = await call('/log?' + query);
    const field = (name, label, type = 'text') => el('label', {}, label,
        el('input', { name, type, value: state[name] || '', maxlength: name === 'actor' ? 64 : 80 }));
    const select = (name, label, options) => el('label', {}, label, el('select', { name }, options.map(([value, title]) => el('option', { value, selected: String(state[name] ?? '') === value }, title))));
    const exportRows = () => result.items.map((item) => ({
        created_at: item.created_at,
        actor: item.actor || 'legado',
        actor_role: item.actor_role || '',
        action: item.action,
        target_type: item.target_type || '',
        target_id: item.target_id || '',
        detail: item.detail || '',
    }));
    const filters = el('form', { class: 'toolbar filters', onsubmit: (event) => {
        event.preventDefault();
        const chosen = Object.fromEntries(new FormData(event.currentTarget));
        if (chosen.since && chosen.until && chosen.since > chosen.until) { notice('O início precisa vir antes do fim.', true); return; }
        Object.assign(state, chosen, { page: 1 });
        void render();
    } }, field('action', 'Ação'), field('actor', 'Conta administrativa'), field('target', 'Tipo de alvo'),
    select('role', 'Cargo', [['', 'Todos'], ['owner', 'Owner'], ['administrator', 'Administrador'], ['moderator', 'Moderador']]),
    field('since', 'De (UTC)', 'date'), field('until', 'Até (UTC)', 'date'),
    select('order', 'Ordem', [['newest', 'Mais recentes'], ['oldest', 'Mais antigos']]),
    select('page_size', 'Por página', [['10', '10'], ['20', '20'], ['50', '50'], ['100', '100']]),
    el('button', { type: 'submit', class: 'primary' }, 'Filtrar'),
    el('button', { type: 'button', onclick: () => {
        for (const key of Object.keys(state)) delete state[key];
        Object.assign(state, { page: 1, page_size: 20, order: 'newest' });
        void render();
    } }, 'Limpar filtros'),
    el('button', { type: 'button', onclick: () => downloadData('followw-auditoria', exportRows(), 'csv') }, 'Exportar CSV'),
    el('button', { type: 'button', onclick: () => downloadData('followw-auditoria', exportRows(), 'json') }, 'Exportar JSON'));
    const pages = Math.max(1, Math.ceil(result.total / result.page_size));
    return [pageHeader('Auditoria', 'O que a administração fez e por quê. Só leitura. As datas do filtro usam o horário UTC.'),
        el('div', { class: 'panel' }, filters,
            result.items.length ? el('div', { class: 'table-scroll', tabindex: 0, 'aria-label': 'Registros de auditoria' }, el('table', {},
                el('thead', {}, el('tr', {}, ['Quando', 'Conta / cargo', 'Ação', 'Alvo', 'Justificativa'].map((label) => el('th', {}, label)))),
                el('tbody', {}, result.items.map((item) => el('tr', {}, el('td', {}, when(item.created_at)), el('td', {}, [item.actor || 'Registro antigo', ROLES[item.actor_role] || item.actor_role].filter(Boolean).join(' · ')), el('td', {}, el('span', { title: item.action }, actionName(item.action))), el('td', {}, [item.target_type, item.target_id].filter(Boolean).join(' · ')), el('td', {}, item.detail || '—'))))))
                : el('p', { role: 'status', class: 'muted' }, 'Nenhum registro corresponde aos filtros.'),
            el('div', { class: 'pager' }, el('button', { disabled: result.page <= 1, onclick: () => { state.page--; void render(); } }, 'Anterior'),
                el('span', { role: 'status' }, `Página ${result.page} de ${pages} · ${result.total} registros`),
                el('button', { disabled: result.page >= pages, onclick: () => { state.page++; void render(); } }, 'Próxima')))
    ];
}
