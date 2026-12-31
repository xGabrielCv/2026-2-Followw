import { call, downloadData, el, notice, when } from './dashboard-core.js';
import { pageHeader, tile } from './dashboard-ui.js';

const state = { level: '', event: '', q: '', since: '', from: '', until: '', status_code: '', order: 'newest', page: 1 };
const LEVELS = [['', 'Todos os níveis'], ['INFO', 'Informação'], ['WARNING', 'Aviso'], ['ERROR', 'Erro'], ['CRITICAL', 'Crítico']];
const WINDOWS = [['', 'Todo o período'], ['1', 'Última hora'], ['24', 'Últimas 24 h'], ['168', 'Últimos 7 dias']];
const fmt = (value) => new Intl.NumberFormat('pt-BR').format(value ?? 0);
const HINTS = { level: 'Gravidade do acontecimento.', since: 'Atalho para um período recente.', order: 'Mais novos ou mais antigos primeiro.' };
const fields = (item) => Object.entries(item.fields).map(([key, value]) => `${key}=${value}`).join('  ');

// Eventos técnicos já filtrados no servidor: sem corpo de pedido, cookie, matrícula ou texto de usuário.
export async function logsView(render) {
    const query = new URLSearchParams({ page: String(state.page), page_size: '25' });
    if (state.level) query.set('level', state.level);
    if (state.event) query.set('event', state.event);
    if (state.q) query.set('q', state.q);
    const start = state.from ? new Date(state.from) : state.since ? new Date(Date.now() - Number(state.since) * 3600_000) : null;
    // o servidor recusa um intervalo invertido, e a página inteira viraria um erro sem saída
    if (start && state.until && start > new Date(state.until)) { notice('O início precisa vir antes do fim. O fim foi ignorado.', true); state.until = ''; }
    if (start) query.set('since', start.toISOString());
    if (state.until) query.set('until', new Date(state.until).toISOString());
    if (state.status_code) query.set('status_code', state.status_code);
    query.set('order', state.order);
    const [page, summary] = await Promise.all([call(`/logs?${query}`), call('/logs/summary')]);
    const pages = Math.max(1, Math.ceil(page.total / page.page_size));
    const select = (name, labelText, options) => el('label', { 'data-help': HINTS[name] }, labelText, el('select', { 'aria-label': labelText, onchange: (event) => { state[name] = event.target.value; state.page = 1; render(); } },
        options.map(([value, label]) => el('option', { value, selected: state[name] === value }, label))));
    const exportRows = () => page.items.map((item) => ({ at: item.at, level: item.level, event: item.event, fields: fields(item) }));
    return [
        pageHeader('Registros técnicos', `Avisos e erros do servidor, guardados por ${summary.retention_days} dias. Sem texto de aluno, matrícula ou cookie.`,
            el('button', { type: 'button', onclick: () => downloadData('followw-eventos-tecnicos', exportRows(), 'csv') }, 'Exportar CSV'),
            el('button', { type: 'button', onclick: () => downloadData('followw-eventos-tecnicos', exportRows(), 'json') }, 'Exportar JSON'),
            el('button', { onclick: render }, 'Atualizar')),
        el('div', { class: 'grid g4' }, ['INFO', 'WARNING', 'ERROR', 'CRITICAL'].map((level) =>
            tile(`${LEVELS.find(([value]) => value === level)[1]} (24 h)`, fmt(summary.last_24_hours[level]), { warn: (level === 'ERROR' || level === 'CRITICAL') && summary.last_24_hours[level] > 0 }))),
        summary.dropped_in_this_process ? el('p', { class: 'muted' }, `${fmt(summary.dropped_in_this_process)} evento(s) descartado(s) neste processo por excesso ou falha de gravação.`) : null,
        el('form', { class: 'panel toolbar filters', onsubmit: (event) => {
            event.preventDefault();
            const data = new FormData(event.currentTarget);
            state.q = String(data.get('q') || '').trim();
            state.event = String(data.get('event') || '').trim().toLowerCase();
            state.from = String(data.get('from') || ''); state.until = String(data.get('until') || ''); state.status_code = String(data.get('status_code') || '');
            state.page = 1;
            render();
        } },
            select('level', 'Nível', LEVELS), select('since', 'Período', WINDOWS),
            select('order', 'Ordem', [['newest', 'Mais recentes'], ['oldest', 'Mais antigos']]),
            el('label', {}, 'Início', el('input', { name: 'from', type: 'datetime-local', value: state.from })),
            el('label', {}, 'Fim', el('input', { name: 'until', type: 'datetime-local', value: state.until })),
            el('label', {}, 'Status HTTP', el('input', { name: 'status_code', type: 'number', min: 100, max: 599, placeholder: 'Status HTTP', 'aria-label': 'Status HTTP', value: state.status_code })),
            el('label', {}, 'Evento', el('input', { name: 'event', placeholder: 'Evento (ex.: sync.)', pattern: '[a-z0-9_.]{1,80}', value: state.event, 'aria-label': 'Evento' })),
            el('label', {}, 'Buscar', el('input', { name: 'q', placeholder: 'Buscar nos campos', maxlength: 64, value: state.q, 'aria-label': 'Buscar' })),
            el('button', { type: 'submit', class: 'primary' }, 'Filtrar')),
        el('div', { class: 'panel' }, page.items.length
            ? el('div', { class: 'table-scroll' }, el('table', {}, el('thead', {}, el('tr', {}, ['Quando', 'Nível', 'Evento', 'Campos'].map((label) => el('th', {}, label)))),
                el('tbody', {}, page.items.map((item) => el('tr', {}, el('td', {}, when(item.at)), el('td', {}, el('span', { class: `badge ${item.level === 'INFO' ? '' : 'warn'}` }, LEVELS.find(([value]) => value === item.level)?.[1] || item.level)), el('td', {}, item.event), el('td', { class: 'muted' }, fields(item)))))))
            : el('p', { class: 'muted' }, 'Nenhum registro com este filtro.'),
            el('div', { class: 'pager' }, el('button', { disabled: state.page <= 1, onclick: () => { state.page -= 1; render(); } }, 'Anterior'),
                el('span', { class: 'muted' }, `Página ${page.page} de ${pages} · ${fmt(page.total)} registro(s)`),
                el('button', { disabled: state.page >= pages, onclick: () => { state.page += 1; render(); } }, 'Próxima'))),
    ].filter(Boolean);
}
