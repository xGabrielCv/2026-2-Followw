import { call, confirmation, el, notice } from './dashboard-core.js';
import { day } from './dashboard-ui.js';

const SOURCES = { manual: ['Manual', 'warn'], saa: ['Automática (SAA)', 'ok'], app: ['Automática (app)', ''] };
const today = () => new Date().toLocaleDateString('sv-SE', { timeZone: 'America/Sao_Paulo' });
const between = (from, to) => Math.round((Date.parse(to) - Date.parse(from)) / 86400000);

export function semesterSummary(semester) {
    const now = today();
    if (now < semester.start) return `Começa em ${between(now, semester.start)} dia(s)`;
    if (now > semester.end) return 'Aulas encerradas';
    const left = between(now, semester.end);
    return left ? `Faltam ${left} dia(s) para o último dia` : 'Hoje é o último dia de aula';
}

const previousRegular = (name) => {
    const [year, term] = name.split('.').map(Number);
    return term === 2 ? `${year}.1` : `${year - 1}.2`;
};

/** Cartão do semestre em andamento: as duas datas que movem os lembretes. */
export function currentSemester(calendar, progress) {
    const semester = calendar?.semesters?.find((item) => item.current);
    if (!semester) return null;
    return el('div', { class: 'timeline' },
        el('div', {}, el('span', { class: 'muted' }, 'Primeiro dia de aula'), el('strong', {}, day(semester.start))),
        el('div', { class: 'timeline-middle' },
            el('strong', {}, progress === null || progress === undefined ? semesterSummary(semester) : `${progress}% do período de aulas`),
            el('div', { class: 'meter' }, el('span', { widthPercent: progress ?? (today() > semester.end ? 100 : 0) })),
            el('small', { class: 'muted' }, `${semester.semester} · ${semesterSummary(semester)}. No primeiro dia, o convite é sobre ${previousRegular(semester.semester)}.`)),
        el('div', {}, el('span', { class: 'muted' }, 'Último dia de aula'), el('strong', {}, day(semester.end))));
}

export function datesEditor(calendar, refresh, { collecting = false } = {}) {
    if (!calendar?.semesters) return null;
    const save = async (semester, start, end) => {
        if (!start || !end) return notice('Preencha o primeiro e o último dia de aula.', true);
        if (!await confirmation(`Salvar as datas de ${semester}?`, `Aulas de ${day(start)} a ${day(end)}. O app passa a usar essas datas em até 1 minuto.`)) return;
        try {
            await call('/calendar/dates', { method: 'PUT', body: JSON.stringify({ semester, start, end }) });
            notice(`Datas de ${semester} salvas.`);
            void refresh();
        } catch (error) { notice(error.message, true); }
    };
    const reset = async (semester) => {
        if (!await confirmation(`Voltar ${semester} para as datas automáticas?`, 'O ajuste manual será apagado.')) return;
        try {
            await call(`/calendar/dates/${semester}`, { method: 'DELETE' });
            notice(`${semester} voltou a usar as datas automáticas.`);
            void refresh();
        } catch (error) { notice(error.message, true); }
    };
    const input = (label, value) => el('input', { type: 'date', value: value || '', 'aria-label': label });
    const row = (item) => {
        const start = input(`Primeiro dia de aula de ${item.semester}`, item.start);
        const end = input(`Último dia de aula de ${item.semester}`, item.end);
        const [label, tone] = SOURCES[item.source];
        return el('tr', { class: item.current ? 'current' : '' },
            el('td', {}, el('strong', {}, item.semester), item.current ? el('span', { class: 'badge ok' }, 'Atual') : null),
            el('td', {}, start),
            el('td', {}, end),
            el('td', {}, el('span', { class: `badge ${tone}` }, label)),
            el('td', {}, el('div', { class: 'actions' },
                el('button', { type: 'button', onclick: () => save(item.semester, start.value, end.value) }, 'Salvar datas'),
                item.source === 'manual' ? el('button', { type: 'button', class: 'ghost', onclick: () => reset(item.semester) }, 'Voltar ao automático') : null)));
    };
    const limit = `${Number(today().slice(0, 4)) - 1}`;
    const visible = calendar.semesters.filter((item) => item.current || item.end >= today() || (item.source === 'manual' && item.end.slice(0, 4) >= limit));
    const name = el('input', { placeholder: 'Ex.: 2028.1', pattern: '\\d{4}\\.[124]', maxlength: 6, 'aria-label': 'Semestre novo' });
    const start = input('Primeiro dia de aula do semestre novo');
    const end = input('Último dia de aula do semestre novo');
    return el('div', { class: 'dates-editor' },
        el('div', { class: 'toolbar' },
            el('h4', { class: 'grow' }, 'Datas de aulas'),
            el('button', { type: 'button', disabled: collecting, 'data-help': 'Consulta agora a página oficial de calendários da SAA. A rotina automática do catálogo já faz isso nos horários definidos.', onclick: async () => {
                try {
                    await call('/sync/catalog/run?resource=calendar', { method: 'POST' });
                    notice('Consulta ao calendário oficial iniciada. Atualize a tela em alguns segundos.');
                } catch (error) { notice(error.message, true); }
            } }, 'Buscar datas na SAA agora')),
        el('p', { class: 'muted' }, 'As datas chegam sozinhas pela consulta do calendário. Se algo estiver errado, corrija aqui: o que você cadastrar vale mais que o automático.'),
        el('div', { class: 'table-scroll' }, el('table', {},
            el('thead', {}, el('tr', {}, ['Semestre', 'Primeiro dia de aula', 'Último dia de aula', 'De onde veio', 'Ações'].map((label) => el('th', {}, label)))),
            el('tbody', {}, visible.map(row)))),
        el('details', {}, el('summary', { 'data-help': 'Cadastre um semestre que ainda não apareceu na lista.' }, 'Cadastrar outro semestre'),
            el('div', { class: 'toolbar' },
                el('label', {}, 'Semestre', name), el('label', {}, 'Primeiro dia de aula', start), el('label', {}, 'Último dia de aula', end),
                el('button', { type: 'button', class: 'primary', onclick: () => (/^\d{4}\.[124]$/.test(name.value) ? save(name.value, start.value, end.value) : notice('Escreva o semestre como 2028.1 (ou .4 para o verão).', true)) }, 'Cadastrar semestre'))));
}
