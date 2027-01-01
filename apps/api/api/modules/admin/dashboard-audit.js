import { call, counted, downloadData, el, notice, ROLES, when } from './dashboard-core.js';
import { TARGET_OPTIONS, optionName, optionValue, targetName } from './dashboard-audit-names.js';
import { FLAG_INFO } from './dashboard-help.js';
import { actionCodes, actionName, fieldValue, pageHeader } from './dashboard-ui.js';

const state = { page: 1, page_size: 20, order: 'newest' };

const SHOWN = 4;
const short = (path, value) => {
    const text = fieldValue(optionValue(path, value));
    return text.length > 90 ? el('span', { title: text }, text.slice(0, 89) + '…') : text;
};
const line = (name, ...value) => el('li', {}, el('strong', {}, name), ' ', ...value);

function savedOptions(detail) {
    if (!detail?.startsWith('{')) return null;
    try {
        const flat = (value, path = []) => Object.entries(value).flatMap(([key, item]) => (item && typeof item === 'object' && !Array.isArray(item) ? flat(item, [...path, key]) : [[[...path, key], item]]));
        return flat(JSON.parse(detail));
    } catch { return null; }
}

/** O que mudou desde a gravação anterior; sem anterior, tudo o que foi salvo; fora isso, o motivo escrito. */
function detailCell(item) {
    if (item.changes) {
        if (!item.changes.length) return el('span', { class: 'muted' }, 'Salvo sem mudar nada.');
        const lines = item.changes.map((change) => line(optionName(change.path), short(change.path, change.before), ' → ', short(change.path, change.after)));
        const rest = lines.splice(SHOWN);
        return el('div', {}, el('ul', { class: 'audit-changes' }, lines),
            rest.length ? el('details', {}, el('summary', {}, rest.length === 1 ? 'mais 1 mudança' : `mais ${rest.length} mudanças`), el('ul', { class: 'audit-changes' }, rest)) : null);
    }
    const saved = savedOptions(item.detail);
    if (!saved) return item.detail || '—';
    return el('details', {}, el('summary', {}, 'Primeira gravação: ver as opções'), el('ul', { class: 'audit-changes' }, saved.map(([path, value]) => line(optionName(path), short(path, value)))));
}

export async function auditView(render) {
    const query = new URLSearchParams(Object.entries(state).filter(([, value]) => value !== '').map(([key, value]) => [key, String(value)]));
    if (state.action) query.set('action', actionCodes(state.action).join(',') || state.action);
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
        changes: (item.changes || []).map((change) => `${optionName(change.path)}: ${fieldValue(change.before)} → ${fieldValue(change.after)}`).join('; '),
    }));
    const filters = el('form', { class: 'toolbar filters', onsubmit: (event) => {
        event.preventDefault();
        const chosen = Object.fromEntries(new FormData(event.currentTarget));
        if (chosen.since && chosen.until && chosen.since > chosen.until) { notice('O início precisa vir antes do fim.', true); return; }
        Object.assign(state, chosen, { page: 1 });
        void render();
    } }, field('action', 'Ação'), field('actor', 'Conta administrativa'), select('target', 'Tipo de alvo', [['', 'Todos'], ...TARGET_OPTIONS]),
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
            result.items.length ? el('div', { class: 'table-scroll', tabindex: 0, role: 'region', 'aria-label': 'Registros de auditoria' }, el('table', {},
                el('thead', {}, el('tr', {}, ['Quando', 'Conta / cargo', 'Ação', 'Alvo', 'Justificativa ou mudança'].map((label) => el('th', {}, label)))),
                el('tbody', {}, result.items.map((item) => el('tr', {}, el('td', {}, when(item.created_at)), el('td', {}, [item.actor || 'Registro antigo', ROLES[item.actor_role] || item.actor_role].filter(Boolean).join(' · ')), el('td', {}, el('span', { title: item.action }, actionName(item.action))), el('td', {}, el('span', { title: item.target_type || '' }, [targetName(item.target_type), (item.target_type === 'flag' && FLAG_INFO[item.target_id]?.[0]) || item.target_id].filter(Boolean).join(' · ') || '—')), el('td', {}, detailCell(item)))))))
                : el('p', { role: 'status', class: 'muted' }, 'Nenhum registro corresponde aos filtros.'),
            el('div', { class: 'pager' }, el('button', { disabled: result.page <= 1, onclick: () => { state.page--; void render(); } }, 'Anterior'),
                el('span', { role: 'status' }, `Página ${result.page} de ${pages} · ${counted(result.total, 'registro', 'registros')}`),
                el('button', { disabled: result.page >= pages, onclick: () => { state.page++; void render(); } }, 'Próxima')))
    ];
}
