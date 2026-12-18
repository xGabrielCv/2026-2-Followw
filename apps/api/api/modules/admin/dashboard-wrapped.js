// Wrapped: liga e desliga a retrospectiva, define o período e libera as cartas extras.
import { base, call, el, hasPermission, notice } from './dashboard-core.js';
import { pageHeader } from './dashboard-ui.js';

const MAIN = [
    ['wrapped', 'Wrapped ligado (chave geral)', 'Desligado: some tudo (cartão da Início, item em Conta e o próprio endereço do Wrapped). Ligado: valem as duas opções abaixo.'],
    ['wrapped_home_card', 'Cartão na Início', 'Ligado: o cartão aparece na Início dentro da janela de datas. Desligado: o Wrapped atual deixa de ser oferecido; dá para manter só o item em Conta.'],
    ['wrapped_account', 'Item "Wrapped" em Conta', 'Ligado: Conta lista os Wrappeds dos períodos anteriores (e o atual quando o cartão está ligado e na janela). Desligado: o item some de Conta.'],
    ['wrapped_classmates', 'Cartas com colegas de turma', 'Ligado: o Wrapped mostra com quem a pessoa mais dividiu turmas, com as fotos. Desligado: essas cartas somem e a lista de colegas nem é buscada.'],
];
// o terceiro item de cada carta é o nome da imagem de exemplo (dados de mentira)
const EXTRAS = [
    ['wrapped_card_busy_day', 'Dia mais cheio', 'O dia da semana em que a pessoa teve mais aulas registradas no período.'],
    ['wrapped_card_busy_month', 'Mês mais cheio', 'O mês com mais aulas registradas.'],
    ['wrapped_card_streak', 'Sequência sem faltas', 'A maior sequência de dias de aula seguidos sem nenhuma falta registrada.'],
    ['wrapped_card_timeline', 'Linha do tempo dos semestres', 'Compara os semestres do período (matérias, horas e SS). Só aparece quando o período tem mais de um semestre.'],
    ['wrapped_card_campus_days', 'Dias em que foi à aula', 'Quantos dias diferentes a pessoa teve aula registrada.'],
    ['wrapped_card_hours', 'Horas em sala de aula', 'Soma das horas-aula em que a pessoa esteve presente, pelas aulas registradas.'],
];

const DAY = 86400000;
const between = (from, to) => Math.round((Date.parse(to) - Date.parse(from)) / DAY);
const isoDay = (ms) => new Date(ms).toISOString().slice(0, 10);
const dayLabel = (iso) => iso.split('-').reverse().join('/');
const isRegular = (name) => /\.[12]$/.test(name);
const DATE = /^\d{4}-\d{2}-\d{2}$/;

/** "98%@2026.2" ou "2026-12-20" ou "auto" para o estado do editor. */
function parseRule(value) {
    if (DATE.test(value || '')) return { mode: 'date', date: value, pct: 98, sem: '' };
    const match = /^(\d{1,3})%(?:@(\d{4}\.\d))?$/.exec(value || '');
    if (match) return { mode: 'percent', date: '', pct: Number(match[1]), sem: match[2] || '' };
    return { mode: 'auto', date: '', pct: 98, sem: '' };
}
function ruleText(rule) {
    if (rule.mode === 'date') return rule.date || 'auto';
    if (rule.mode === 'percent') return `${rule.pct}%${rule.sem ? `@${rule.sem}` : ''}`;
    return 'auto';
}
/** Primeiro dia em que o semestre chega ao percentual das aulas (a mesma conta do aplicativo). */
function dateAtProgress(semester, pct) {
    const total = Math.max(1, between(semester.start, semester.end) + 1);
    const offset = Math.max(0, Math.ceil((pct / 100) * total) - 1);
    return isoDay(Date.parse(semester.start) + offset * DAY);
}

/** Datas que a configuração produz hoje, com o calendário acadêmico do painel. */
function resolveWindow(opens, closes, periodText, calendar) {
    const semesters = calendar?.semesters || [];
    if (!semesters.length) return null;
    const find = (name) => semesters.find((item) => item.semester === name);
    const value = (periodText || 'auto').trim();
    const year = /^\d{4}/.test(value) ? value.slice(0, 4) : String(calendar.current_semester || '').slice(0, 4);
    const lastName = /^\d{4}\.\d$/.test(value) ? value : `${year}.2`;
    const last = find(lastName);
    const next = last ? semesters.filter((item) => isRegular(item.semester) && item.start > last.end).sort((a, b) => a.start.localeCompare(b.start))[0] : undefined;
    const open = parseRule(opens);
    const close = parseRule(closes);
    const openOn = open.mode === 'percent' ? (open.sem ? find(open.sem) : last) : null;
    const closeOn = close.mode === 'percent' ? (close.sem ? find(close.sem) : next) : null;
    const openDate = open.mode === 'date' ? open.date : openOn ? dateAtProgress(openOn, open.pct) : null;
    // data fixa fecha depois do dia; percentual fecha ao atingi-lo
    const closeDate = close.mode === 'date' ? close.date : closeOn ? dateAtProgress(closeOn, close.pct) : null;
    return { openDate, closeDate, closeIsDay: close.mode === 'date', openOn, closeOn, open, close, last, next };
}

function windowSummary(opens, closes, periodText, calendar) {
    const resolved = resolveWindow(opens, closes, periodText, calendar);
    if (!resolved) return 'Sem o calendário acadêmico carregado, não dá para calcular as datas.';
    const today = new Date().toLocaleDateString('sv-SE', { timeZone: 'America/Sao_Paulo' });
    const { openDate, closeDate, closeIsDay, open, close, openOn, closeOn } = resolved;
    const parts = [];
    parts.push(open.mode === 'auto' ? 'Abre: sempre aberto.'
        : openDate ? `Abre em ${dayLabel(openDate)}${open.mode === 'percent' ? ` (${open.pct}% de ${openOn.semester})` : ''}.`
        : 'Abre: o semestre pedido não tem calendário, então não restringe nada.');
    parts.push(close.mode === 'auto' ? 'Fecha: nunca.'
        : closeDate ? `Fecha ${closeIsDay ? 'depois de' : 'em'} ${dayLabel(closeDate)}${close.mode === 'percent' ? ` (${close.pct}% de ${closeOn.semester})` : ''}.`
        : 'Fecha: o semestre pedido não tem calendário, então não fecha.');
    const opened = !openDate || today >= openDate;
    const closed = closeDate ? (closeIsDay ? today > closeDate : today >= closeDate) : false;
    parts.push(`Hoje (${dayLabel(today)}): ${opened && !closed ? 'aberto' : 'fechado'}.`);
    if (openDate && closeDate && openDate > closeDate) parts.push('Atenção: abre depois de fechar, então nunca fica aberto.');
    return parts.join(' ');
}

const semesterLabel = (item) => `${item.semester} · aulas ${dayLabel(item.start).slice(0, 5)} a ${dayLabel(item.end).slice(0, 5)}${isRegular(item.semester) ? '' : ' · férias/verão'}`;

/** Um lado da janela: modo (automático, data ou percentual), valor e semestre de referência. */
function ruleEditor({ title, rule, calendar, editable, defaultLabel, onChange, help }) {
    const set = (patch) => { Object.assign(rule, patch); onChange(true); };
    const semesters = [...(calendar?.semesters || [])].sort((a, b) => a.start.localeCompare(b.start));
    const mode = el('select', { disabled: !editable, 'aria-label': `${title}: como definir`, onchange: (event) => set({ mode: event.target.value }) },
        ...[['auto', 'Automático (sem limite)'], ['date', 'Data exata'], ['percent', 'Percentual das aulas de um semestre']]
            .map(([value, label]) => el('option', { value, selected: rule.mode === value }, label)));
    const date = el('input', { type: 'date', value: rule.date, disabled: !editable, 'aria-label': `${title}: data`, onchange: (event) => set({ date: event.target.value }) });
    const number = el('input', { type: 'number', min: 0, max: 100, step: 1, value: rule.pct, disabled: !editable, 'aria-label': `${title}: percentual`, oninput: (event) => { rule.pct = Math.max(0, Math.min(100, Number(event.target.value) || 0)); range.value = rule.pct; onChange(false); }, onchange: () => onChange(true) });
    const range = el('input', { type: 'range', min: 0, max: 100, step: 1, value: rule.pct, disabled: !editable, 'aria-label': `${title}: percentual (controle deslizante)`, oninput: (event) => { rule.pct = Number(event.target.value); number.value = rule.pct; onChange(false); }, onchange: () => onChange(true) });
    const semester = el('select', { disabled: !editable, 'aria-label': `${title}: semestre de referência`, onchange: (event) => set({ sem: event.target.value }) },
        el('option', { value: '', selected: !rule.sem }, defaultLabel),
        ...semesters.map((item) => el('option', { value: item.semester, selected: rule.sem === item.semester }, semesterLabel(item))));
    return el('div', { class: 'panel wrapped-rule', 'data-help': help },
        el('h4', {}, title),
        el('label', { class: 'form-field' }, 'Como definir', mode),
        rule.mode === 'date' ? el('label', { class: 'form-field' }, 'Data', date) : null,
        rule.mode === 'percent' ? el('div', {},
            el('label', { class: 'form-field' }, 'Percentual das aulas (%)', number, range),
            el('label', { class: 'form-field' }, 'Semestre de referência', semester)) : null);
}

/** Período e janela de abertura/fechamento, com presets e a prévia das datas calculadas. */
function windowPanel(entry, calendar, editable, render) {
    const rules = { opens: parseRule(entry.wrapped_opens), closes: parseRule(entry.wrapped_closes) };
    const periodInput = el('input', { name: 'wrapped_period', value: entry.wrapped_period || 'auto', disabled: !editable, maxlength: 6, pattern: '(auto|[0-9]{4}([.][123])?)', 'data-help': 'auto, um ano como 2026 ou um semestre como 2026.2.', oninput: () => redraw(false) });
    const summary = el('p', { class: 'alert-status', role: 'status' });
    const slot = el('div', { class: 'grid g2' });
    const update = () => { summary.textContent = windowSummary(ruleText(rules.opens), ruleText(rules.closes), periodInput.value, calendar); };
    function redraw(rebuild = true) {
        if (rebuild) {
            slot.replaceChildren(
                ruleEditor({ title: 'Abre', rule: rules.opens, calendar, editable, defaultLabel: 'Último semestre do período (padrão)', onChange: redraw, help: 'Quando o Wrapped passa a aparecer. Percentual: dia em que o semestre chega a essa parte das aulas.' }),
                ruleEditor({ title: 'Fecha', rule: rules.closes, calendar, editable, defaultLabel: 'Semestre regular seguinte, sem contar o de férias (padrão)', onChange: redraw, help: 'Quando o Wrapped atual deixa de aparecer. Percentual: dia em que o semestre seguinte chega a essa parte das aulas.' }));
        }
        update();
    }
    const preset = (label, help, apply) => el('button', { type: 'button', disabled: !editable, 'data-help': help, onclick: () => { apply(); redraw(); } }, label);
    redraw();
    return el('form', { class: 'panel', onsubmit: async (event) => {
        event.preventDefault();
        const period = String(periodInput.value || 'auto').trim().toLowerCase() || 'auto';
        if (rules.opens.mode === 'date' && !rules.opens.date) return notice('Escolha a data de abertura.', true);
        if (rules.closes.mode === 'date' && !rules.closes.date) return notice('Escolha a data de fechamento.', true);
        try {
            await call('/app-entry', { method: 'PUT', body: JSON.stringify({
                anonymous_page: entry.anonymous_page,
                logged_page: entry.logged_page,
                ui_scale_auto: entry.ui_scale_auto,
                ui_scale_mobile: entry.ui_scale_mobile,
                ui_scale_desktop: entry.ui_scale_desktop,
                dpo_preliminar_padrao: entry.dpo_preliminar_padrao,
                wrapped_period: period,
                wrapped_opens: ruleText(rules.opens),
                wrapped_closes: ruleText(rules.closes),
            }) });
            notice('Período e janela salvos e registrados na auditoria.');
        } catch (error) {
            notice(error.message, true);
        }
        render();
    } },
    el('h3', {}, 'Período e janela'),
    el('label', { class: 'form-field' }, 'Período do Wrapped', periodInput),
    el('p', { class: 'muted' }, 'Automático usa o ano do semestre atual. Também aceita um ano (2026) ou um semestre (2026.2). Os períodos passados continuam disponíveis em Conta.'),
    el('h4', {}, 'Quando abre e quando fecha'),
    el('p', { class: 'muted' }, 'Escolha data exata ou percentual das aulas de um semestre. A regra base abre aos 98% do último semestre do período e fecha aos 10% do semestre seguinte; o semestre de férias é ignorado a menos que você o escolha. Fechado, o cartão da Início some e o período atual sai de Conta; os anteriores continuam lá.'),
    editable ? el('div', { class: 'toolbar' },
        preset('Regra base (98% e 10%)', 'Abre aos 98% do último semestre do período e fecha aos 10% do semestre regular seguinte.', () => { rules.opens = { mode: 'percent', date: '', pct: 98, sem: '' }; rules.closes = { mode: 'percent', date: '', pct: 10, sem: '' }; }),
        preset('Sempre aberto', 'Sem limite de datas: o Wrapped fica disponível o tempo todo.', () => { rules.opens = parseRule('auto'); rules.closes = parseRule('auto'); }),
        preset('Fixar as datas de hoje', 'Troca as regras por percentual pelas datas que elas produzem hoje, para ajustar o dia à mão.', () => {
            const resolved = resolveWindow(ruleText(rules.opens), ruleText(rules.closes), periodInput.value, calendar);
            if (resolved?.openDate) rules.opens = { mode: 'date', date: resolved.openDate, pct: 98, sem: '' };
            if (resolved?.closeDate) rules.closes = { mode: 'date', date: resolved.closeDate, pct: 10, sem: '' };
        })) : null,
    slot,
    summary,
    editable ? el('div', { class: 'toolbar' }, el('button', { type: 'submit', class: 'primary' }, 'Salvar configuração')) : null);
}

export async function wrappedView(render) {
    const [flags, entry, calendar] = await Promise.all([call('/flags'), call('/app-entry'), call('/calendar').catch(() => null)]);
    const editable = hasPermission('configure');
    const toggle = ([key, label, help]) => el('label', { class: 'switch', 'data-help': help },
        el('span', {}, label),
        el('input', {
            type: 'checkbox', role: 'switch', checked: Boolean(flags[key]), disabled: !editable, 'aria-label': label,
            onchange: async (event) => {
                try {
                    await call(`/flags/${key}`, { method: 'PUT', body: JSON.stringify({ enabled: event.target.checked }) });
                    notice(`${label}: ${event.target.checked ? 'ligado' : 'desligado'}.`);
                } catch (error) {
                    event.target.checked = !event.target.checked;
                    notice(error.message, true);
                }
            },
        }));
    const PREVIEWS = {
        wrapped_card_busy_day: 'busy_day', wrapped_card_busy_month: 'busy_month', wrapped_card_streak: 'streak',
        wrapped_card_timeline: 'timeline', wrapped_card_campus_days: 'campus_days', wrapped_card_hours: 'hours',
    };
    const extra = (item) => el('div', { class: 'wrapped-extra' }, toggle(item),
        el('details', { class: 'wrapped-preview' },
            el('summary', {}, 'Ver exemplo da carta'),
            el('img', { src: `${base}/wrapped-preview/${PREVIEWS[item[0]]}`, alt: `Exemplo da carta ${item[1]}, com dados de mentira`, loading: 'lazy', width: 220 }),
            el('p', { class: 'muted' }, 'Exemplo com dados de mentira, só para mostrar como a carta aparece.')));
    const setAll = async (enabled) => {
        try {
            for (const [key] of EXTRAS) await call(`/flags/${key}`, { method: 'PUT', body: JSON.stringify({ enabled }) });
            notice(enabled ? 'Todas as cartas extras ligadas.' : 'Todas as cartas extras desligadas.');
        } catch (error) {
            notice(error.message, true);
        }
        render();
    };
    return [
        pageHeader('Wrapped', 'A retrospectiva do período, calculada no aparelho de cada aluno. A mudança vale em poucos segundos.'),
        el('section', { class: 'panel' }, el('h3', {}, 'Retrospectiva'), MAIN.map(toggle)),
        windowPanel(entry, calendar, editable, render),
        el('section', { class: 'panel' },
            el('h3', {}, 'Cartas extras'),
            el('p', { class: 'muted' }, 'O padrão são só as cartas do projeto original. Estas nascem desligadas: ligue uma por uma para testar. Cada carta só aparece quando há dado suficiente.'),
            el('details', { class: 'alert-version', open: true }, el('summary', {}, 'Cartas extras (em teste)'), EXTRAS.map(extra)),
            editable ? el('div', { class: 'toolbar' },
                el('button', { type: 'button', 'data-help': 'Liga as seis cartas extras de uma vez.', onclick: () => void setAll(true) }, 'Ligar todas'),
                el('button', { type: 'button', 'data-help': 'Volta ao padrão: só as cartas originais.', onclick: () => void setAll(false) }, 'Desligar todas')) : null),
    ];
}
