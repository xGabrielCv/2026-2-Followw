import { call, callDetail, confirmation, counted, downloadData, el, hasPermission, notice, openDrawer, when } from './dashboard-core.js';
import { fmt, pageHeader, tile } from './dashboard-ui.js';

const PAGE_SIZE = 40;
const LEVEL = { problem: ['warn', 'Com problema'], warning: ['', 'Conferir'], ok: ['ok', 'Sem problema'] };
const KINDS = { required: 'Obrigatória', optional: 'Optativa', complementary: 'Complementar' };
const ISSUE_FILTERS = [
    ['required', 'Obrigatória sem cadastro'],
    ['optional', 'Optativa sem cadastro'],
    ['mismatch', 'Soma das obrigatórias diverge'],
    ['empty', 'Sem obrigatórias'],
    ['workload', 'Sem carga horária total'],
    ['hidden', 'Fora do seletor'],
];
// Primeiro ingresso que o servidor simula: uma faixa que começa nele não tem começo.
const OPEN_START = '1990.1';
const EMPTY_FILTERS = { text: '', course: '', status: '', level: '', issue: '', shown: '' };

// Os filtros sobrevivem ao "Atualizar" e à troca de tela.
const filters = { ...EMPTY_FILTERS };
let page = 1;

const plain = (text) => String(text).normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
const courseLabel = (row) => `${row.course} · ${row.unit} · ${row.course_shift.toLowerCase()} · ${row.degree}`;
const badge = (text, tone = '', help) => el('span', { class: `badge ${tone}`.trim(), 'data-help': help }, text);

function automaticText(row) {
    if (!row.automatic_from) return 'Só consulta (nenhum ingresso cai nela)';
    if (row.automatic_from === OPEN_START) return row.automatic_until ? `Automática: ingressos até ${row.automatic_until}` : 'Automática: qualquer ingresso';
    if (!row.automatic_until) return `Automática: ingressos de ${row.automatic_from} em diante`;
    if (row.automatic_from === row.automatic_until) return `Automática: ingresso ${row.automatic_from}`;
    return `Automática: ingressos de ${row.automatic_from} a ${row.automatic_until}`;
}

function matches(row) {
    if (filters.text && !plain(`${courseLabel(row)} ${row.code} ${row.valid_from} ${row.matrix}`).includes(plain(filters.text))) return false;
    if (filters.course && String(row.course_id) !== filters.course) return false;
    if (filters.status === 'retired' && !row.course_retired) return false;
    if (filters.status && filters.status !== 'retired' && String(row.active) !== filters.status) return false;
    if (filters.level && row.level !== filters.level) return false;
    if (filters.issue && !row.issues.some((issue) => issue.kind === filters.issue)) return false;
    if (filters.shown === 'selector') return row.in_selector;
    if (filters.shown === 'hidden') return !row.in_selector;
    if (filters.shown === 'automatic') return Boolean(row.automatic_from);
    if (filters.shown === 'consult') return row.in_selector && !row.automatic_from;
    return true;
}

async function openMatrix(row) {
    let detail;
    try { detail = await callDetail(`/curricula/${row.id}`); }
    catch (error) { notice(error.message, true); return; }
    const groups = new Map();
    for (const subject of detail.subjects) {
        const title = subject.kind === 'required' ? `${subject.period}º semestre` : subject.kind === 'optional' ? 'Optativas' : 'Complementares';
        if (!groups.has(title)) groups.set(title, []);
        groups.get(title).push(subject);
    }
    openDrawer(
        el('h2', {}, `${row.course} · matriz ${row.code}`),
        el('p', { class: 'muted' }, row.matrix),
        el('div', { class: 'facts' },
            [['Vigência', row.valid_from], ['Situação no SIGAA', row.active ? 'Ativa' : 'Inativa'], ['Carga total', row.total_workload ? `${fmt(row.total_workload)}h` : '—'], ['Obrigatória (SIGAA)', row.required_workload ? `${fmt(row.required_workload)}h` : '—'], ['No app', automaticText(row)]]
                .map(([label, value]) => el('div', { class: 'fact' }, el('span', {}, label), el('strong', {}, value)))),
        row.issues.length
            ? el('ul', {}, row.issues.map((issue) => el('li', {}, badge(issue.level === 'problem' ? 'Problema' : 'Conferir', issue.level === 'problem' ? 'warn' : ''), ' ', issue.text)))
            : el('p', {}, badge('Sem problema', 'ok')),
        row.sigaa_url ? el('p', {}, el('a', { href: row.sigaa_url, target: '_blank', rel: 'noopener noreferrer' }, 'Conferir as estruturas deste curso no SIGAA público ↗')) : null,
        [...groups].map(([title, subjects]) => el('details', { class: 'group', open: title.endsWith('semestre') },
            el('summary', {}, `${title} (${subjects.length})`),
            el('div', { class: 'table-scroll' }, el('table', {},
                el('thead', {}, el('tr', {}, ['Código', 'Matéria', 'Horas', 'Tipo'].map((label) => el('th', {}, label)))),
                el('tbody', {}, subjects.map((subject) => el('tr', {},
                    el('td', {}, subject.code),
                    el('td', {}, subject.name || badge('Sem cadastro', 'warn', 'O SIGAA público não devolveu o nome nem as horas desta matéria.')),
                    el('td', { class: 'num' }, subject.hours ? `${subject.hours}h` : '—'),
                    el('td', {}, KINDS[subject.kind] || subject.kind)))))))));
}

function rowNode(row) {
    const [tone, label] = LEVEL[row.level];
    return el('tr', {},
        el('td', {}, el('strong', {}, row.course), el('div', { class: 'muted' }, `${row.unit} · ${row.course_shift.toLowerCase()} · ${row.degree} · ${row.modality}`)),
        el('td', {}, el('strong', {}, row.code), el('div', { class: 'muted' }, `desde ${row.valid_from}`)),
        el('td', {}, badge(row.active ? 'Ativa' : 'Inativa', row.active ? 'ok' : '')),
        el('td', {}, badge(row.in_selector ? 'No seletor' : 'Não aparece', row.in_selector ? 'ok' : 'warn'), el('div', { class: 'muted' }, row.in_selector ? automaticText(row) : 'Turno diferente do curso')),
        el('td', { class: 'num' }, `${row.required} obrig.`, el('div', { class: 'muted' }, `${row.optional} opt. · ${row.complementary} compl.`), el('div', { class: 'muted' }, row.total_workload ? `${fmt(row.total_workload)}h` : 'sem carga')),
        el('td', {}, badge(label, tone), row.issues.filter((issue) => issue.kind !== 'hidden').map((issue) => el('div', { class: 'muted' }, issue.text))),
        el('td', {}, el('button', { type: 'button', onclick: () => openMatrix(row) }, 'Ver matérias')));
}

function results(rows, rerender) {
    const found = rows.filter(matches);
    const pages = Math.max(1, Math.ceil(found.length / PAGE_SIZE));
    page = Math.min(page, pages);
    const go = (step) => { page += step; rerender(); };
    return [
        el('div', { class: 'toolbar' },
            el('p', { class: 'muted grow' }, `${fmt(found.length)} de ${counted(rows.length, 'matriz', 'matrizes')}`),
            el('button', { type: 'button', onclick: () => downloadData('matrizes-curriculares', found.map((row) => ({
                curso: row.course, unidade: row.unit, turno: row.course_shift, grau: row.degree, matriz: row.code, vigencia: row.valid_from,
                situacao: row.active ? 'Ativa' : 'Inativa', no_seletor: row.in_selector ? 'sim' : 'não', no_app: automaticText(row),
                carga_total: row.total_workload, obrigatorias: row.required, optativas: row.optional, complementares: row.complementary,
                avaliacao: LEVEL[row.level][1], problemas: row.issues.map((issue) => issue.text).join(' | '),
            })), 'csv') }, 'Exportar CSV')),
        found.length
            ? el('div', { class: 'table-scroll' }, el('table', { class: 'matrices' },
                el('thead', {}, el('tr', {}, ['Curso', 'Matriz', 'SIGAA', 'No app', 'Matérias', 'Avaliação', 'Ações'].map((title) => el('th', {}, title)))),
                el('tbody', {}, found.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE).map(rowNode))))
            : el('p', { class: 'muted' }, 'Nenhuma matriz com estes filtros.'),
        el('div', { class: 'pager' },
            el('button', { disabled: page <= 1, onclick: () => go(-1) }, 'Anterior'),
            el('span', { class: 'muted' }, `Página ${page} de ${pages}`),
            el('button', { disabled: page >= pages, onclick: () => go(1) }, 'Próxima')),
    ];
}

export async function curriculaView(render) {
    const data = await call('/curricula');
    const rows = data.rows;
    const count = (test) => rows.filter(test).length;
    const courses = new Map(rows.map((row) => [String(row.course_id), courseLabel(row)]));
    const retired = new Set(rows.filter((row) => row.course_retired).map((row) => row.course_id));

    const list = el('div', {});
    const update = () => list.replaceChildren(...results(rows, update));
    const changed = () => { page = 1; update(); };

    const select = (key, label, options) => el('label', {}, label,
        el('select', { onchange: (event) => { filters[key] = event.target.value; changed(); } },
            options.map(([value, text]) => el('option', { value, selected: filters[key] === value }, text))));
    const search = el('input', { type: 'search', value: filters.text, placeholder: 'Curso, código ou vigência', oninput: (event) => { filters.text = event.target.value; changed(); } });
    const form = el('div', { class: 'grid g3' },
        el('label', {}, 'Buscar', search),
        select('course', 'Curso', [['', 'Todos os cursos'], ...[...courses].sort((a, b) => a[1].localeCompare(b[1], 'pt-BR'))]),
        select('status', 'Situação no SIGAA', [['', 'Ativas e inativas'], ['true', 'Só ativas'], ['false', 'Só inativas'], ['retired', 'De cursos sem matriz ativa']]),
        select('shown', 'Exibição no app', [['', 'Todas'], ['selector', 'No seletor do fluxo'], ['automatic', 'Automática para algum ingresso'], ['consult', 'Só para consulta'], ['hidden', 'Não aparece']]),
        select('level', 'Avaliação', [['', 'Todas'], ['problem', 'Com problema'], ['warning', 'Conferir'], ['ok', 'Sem problema']]),
        select('issue', 'Tipo de problema', [['', 'Qualquer'], ...ISSUE_FILTERS]));

    const quick = (patch) => () => { Object.assign(filters, EMPTY_FILTERS, patch); page = 1; void render(); };
    const card = (label, value, patch, options = {}) => {
        const node = tile(label, fmt(value), options);
        node.append(el('button', { type: 'button', class: 'ghost', onclick: quick(patch) }, 'Ver'));
        return node;
    };

    const reread = (resource, title) => async () => {
        if (!await confirmation(title, 'Roda em segundo plano, consultando só o SIGAA público. Acompanhe em Sincronização e catálogos.')) return;
        try { await call(`/sync/catalog/run?resource=${resource}`, { method: 'POST' }); notice('Sincronização iniciada em segundo plano.'); }
        catch (error) { notice(error.message, true); }
    };
    const readAt = (iso) => (iso ? when(iso) : 'ainda não registrado');
    update();
    return [
        pageHeader('Matrizes curriculares', 'Todas as matrizes publicadas pela UnB no SIGAA, o que o app exibe de cada uma e o que vale conferir.', el('button', { onclick: render }, 'Atualizar')),
        el('div', { class: 'grid g3' },
            card('Matrizes', rows.length, {}, { hint: `${counted(courses.size, 'curso', 'cursos')} · vigências desde ${rows.length ? rows.reduce((first, row) => (row.valid_from < first ? row.valid_from : first), rows[0].valid_from) : '—'}` }),
            card('Ativas no SIGAA', count((row) => row.active), { status: 'true' }),
            card('Inativas no SIGAA', count((row) => !row.active), { status: 'false' }, { hint: 'Guardadas: alunos antigos continuam nelas.' }),
            card('Com problema', count((row) => row.level === 'problem'), { level: 'problem' }, { warn: count((row) => row.level === 'problem') > 0 }),
            card('Para conferir', count((row) => row.level === 'warning'), { level: 'warning' }),
            card('Não aparecem no app', count((row) => !row.in_selector), { shown: 'hidden' })),
        el('section', { class: 'panel' },
            el('h3', {}, 'Atualização'),
            el('p', { class: 'muted' }, `Ativas relidas em: ${readAt(data.active_read_at)} · Inativas relidas em: ${readAt(data.inactive_read_at)}. Cursos sem nenhuma matriz ativa: ${fmt(retired.size)}.`),
            hasPermission('operations') ? el('div', { class: 'toolbar' },
                el('button', { type: 'button', onclick: reread('curricula', 'Reler as matrizes ativas agora?') }, 'Reler ativas agora'),
                el('button', { type: 'button', onclick: reread('old_curricula', 'Reler as matrizes inativas agora?') }, 'Reler inativas agora'),
                el('button', { type: 'button', class: 'ghost', onclick: () => document.querySelector('nav [data-view="sync"]').click() }, 'Ajustar o intervalo')) : null),
        el('section', { class: 'panel' },
            el('div', { class: 'toolbar' }, el('h3', { class: 'grow' }, 'Lista'),
                el('button', { type: 'button', class: 'ghost', onclick: quick({}) }, 'Limpar filtros')),
            form,
            list),
    ];
}
