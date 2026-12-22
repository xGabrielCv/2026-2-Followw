// Recap mensal: liga e desliga, define a janela de datas e escolhe os cartões do resumo do mês.
import { call, confirmation, el, hasPermission, notice } from './dashboard-core.js';
import { pageHeader } from './dashboard-ui.js';

const DAY = 86400000;
const MONTHS = ['Janeiro', 'Fevereiro', 'Março', 'Abril', 'Maio', 'Junho', 'Julho', 'Agosto', 'Setembro', 'Outubro', 'Novembro', 'Dezembro'];
const isoDay = (ms) => new Date(ms).toISOString().slice(0, 10);
const dayLabel = (iso) => iso.split('-').reverse().join('/');
const today = () => new Date().toLocaleDateString('sv-SE', { timeZone: 'America/Sao_Paulo' });
const monthLabel = (month) => `${MONTHS[Number(month.slice(5, 7)) - 1]} de ${month.slice(0, 4)}`;
const shiftMonth = (month, delta) => isoDay(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5, 7)) - 1 + delta, 1)).slice(0, 7);
// a mesma conta do aplicativo: abrindo na primeira quinzena, o resumo é do mês que acabou
const monthOfOpening = (opens) => (Number(opens.slice(8, 10)) >= 15 ? opens.slice(0, 7) : shiftMonth(opens.slice(0, 7), -1));

/** As próximas janelas que a configuração produz (a atual, se houver, vem primeiro). */
export function upcomingWindows(config, now, count = 6) {
    const resolve = (opens, closes) => {
        const month = config.month === 'auto' ? monthOfOpening(opens) : config.month;
        const skipped = config.skip_months.includes(Number(month.slice(5, 7)));
        return { opens, closes, month, skipped, open: !skipped && now >= opens && now <= closes };
    };
    if (config.mode === 'dates') return config.opens && config.closes ? [resolve(config.opens, config.closes)] : [];
    if (config.mode !== 'monthly') return [];
    const windows = [];
    for (let delta = -1; windows.length < count && delta < count + 2; delta += 1) {
        const opens = `${shiftMonth(now.slice(0, 7), delta)}-${String(config.start_day).padStart(2, '0')}`;
        const closes = isoDay(Date.parse(opens) + (config.duration_days - 1) * DAY);
        if (closes >= now) windows.push(resolve(opens, closes));
    }
    return windows;
}

function statusText(config, enabled, now) {
    if (!enabled) return 'Desligado: ninguém vê o recap.';
    if (config.mode === 'always') {
        const month = config.month === 'auto' ? now.slice(0, 7) : config.month;
        const skipped = config.skip_months.includes(Number(month.slice(5, 7)));
        return skipped ? `Hoje: fechado, ${monthLabel(month)} está nos meses pulados.` : `Hoje: aberto o tempo todo, resumindo ${monthLabel(month)}.`;
    }
    const current = upcomingWindows(config, now).find((item) => item.open);
    if (current) return `Hoje: aberto, resumindo ${monthLabel(current.month)}. Fecha depois de ${dayLabel(current.closes)}.`;
    const next = upcomingWindows(config, now).find((item) => !item.skipped && item.opens > now);
    return next ? `Hoje: fechado. Abre em ${dayLabel(next.opens)}, resumindo ${monthLabel(next.month)}.` : 'Hoje: fechado, sem próxima janela.';
}

const CARDS = [
    ['card_summary', 'Cartão do mês em números', 'Horas de aula previstas, dias de aula e matérias. Vem do horário das turmas e do calendário, então existe desde o primeiro mês.'],
    ['card_subjects', 'Matérias com mais horas', 'Lista, no cartão do mês em números, até cinco matérias com mais horas no mês.'],
    ['card_rhythm', 'Cartão do ritmo da semana', 'Dia da semana mais cheio, horas por turno e dias sem aula.'],
    ['card_attendance', 'Cartão de presença', 'Só aparece quando há chamadas lançadas no mês o bastante. Sem isso, o cartão não é mostrado.'],
];

const EXPLAIN = [
    ['Mês em números', 'O horário de cada turma do aluno e o calendário acadêmico, até o dia de hoje.', 'Cada horário que cai num dia com aula soma a sua duração. Feriados, recessos e dias fora do período letivo não contam.'],
    ['Ritmo da semana', 'O mesmo horário e calendário.', 'O dia da semana com mais horas e a soma por turno: manhã (antes do meio-dia), tarde e noite (a partir das 18h).'],
    ['Presença', 'A chamada que o professor lança no SIGAA, só com as aulas do mês.', 'Presenças ÷ (presenças + faltas). Muitos professores lançam só no fim do semestre, por isso há um mínimo de aulas.'],
];

export async function recapView(render) {
    const [flags, config] = await Promise.all([call('/flags'), call('/recap')]);
    const editable = hasPermission('configure');
    const draft = { ...config, skip_months: [...config.skip_months] };
    const now = today();

    const main = el('input', {
        type: 'checkbox', role: 'switch', checked: Boolean(flags.recap), disabled: !editable, 'aria-label': 'Recap mensal ligado',
        onchange: async (event) => {
            const input = event.currentTarget;
            const enabled = input.checked;
            if (enabled && flags.wrapped) {
                const accepted = await confirmation('Ligar o Recap mensal?', 'O Wrapped está ligado e será desligado agora. Os dois nunca ficam ligados juntos.', { label: 'Ligar o recap' });
                if (!accepted) { input.checked = false; return; }
            }
            input.disabled = true;
            try {
                await call('/flags/recap', { method: 'PUT', body: JSON.stringify({ enabled }) });
                notice(enabled ? 'Recap mensal ligado.' : 'Recap mensal desligado.');
                render();
            } catch (error) {
                input.checked = !enabled;
                input.disabled = false;
                notice(error.message, true);
            }
        },
    });

    const status = el('p', { class: 'alert-status', role: 'status' });
    const slot = el('div', {});
    const upcoming = el('div', {});
    const refresh = () => {
        status.textContent = statusText(draft, Boolean(flags.recap), now);
        const windows = upcomingWindows(draft, now);
        upcoming.replaceChildren(windows.length
            ? el('div', { class: 'table-wrap' }, el('table', {},
                el('thead', {}, el('tr', {}, ['Abre', 'Fecha', 'Resume', 'Situação'].map((title) => el('th', {}, title)))),
                el('tbody', {}, windows.map((item) => el('tr', {},
                    el('td', {}, dayLabel(item.opens)), el('td', {}, dayLabel(item.closes)), el('td', {}, monthLabel(item.month)),
                    el('td', {}, item.skipped ? 'Mês pulado' : item.open ? 'Aberto agora' : item.opens > now ? 'Agendado' : 'Encerrado'))))))
            : el('p', { class: 'muted' }, draft.mode === 'always' ? 'Sempre aberto: não há janelas.' : 'Preencha as duas datas para ver a janela.'));
    };

    const field = (label, control, help) => el('label', { class: 'form-field', 'data-help': help }, label, control);
    const number = (key, min, max, label, help) => field(label, el('input', {
        type: 'number', min, max, step: 1, value: draft[key], disabled: !editable,
        oninput: (event) => { draft[key] = Math.max(min, Math.min(max, Math.round(Number(event.target.value) || min))); refresh(); },
        onchange: (event) => { event.target.value = draft[key]; },
    }), help);
    const date = (key, label, help) => field(label, el('input', {
        type: 'date', value: draft[key], disabled: !editable, onchange: (event) => { draft[key] = event.target.value; refresh(); },
    }), help);

    const modeFields = () => {
        if (draft.mode === 'monthly') {
            return el('div', { class: 'grid g2' },
                number('start_day', 1, 28, 'Abre no dia do mês', 'Dia em que o recap abre, todo mês. Do dia 15 em diante resume o próprio mês; antes disso, o mês anterior.'),
                number('duration_days', 1, 31, 'Fica aberto por (dias)', 'Quantos dias o recap fica disponível a partir da abertura.'));
        }
        if (draft.mode === 'dates') {
            return el('div', { class: 'grid g2' },
                date('opens', 'Abre em', 'Primeiro dia em que o recap aparece.'),
                date('closes', 'Fecha depois de', 'Último dia em que o recap aparece.'));
        }
        return el('p', { class: 'muted' }, 'O recap fica disponível o tempo todo. Útil para testar.');
    };
    const mode = el('select', { disabled: !editable, onchange: (event) => { draft.mode = event.target.value; redraw(); } });
    const month = el('input', { type: 'month', disabled: !editable, onchange: (event) => { draft.month = event.target.value || 'auto'; refresh(); } });
    const redraw = () => {
        mode.replaceChildren(...[['monthly', 'Todo mês, por alguns dias'], ['dates', 'Entre duas datas'], ['always', 'Sempre aberto']]
            .map(([value, label]) => el('option', { value, selected: draft.mode === value }, label)));
        month.value = draft.month === 'auto' ? '' : draft.month;
        slot.replaceChildren(modeFields());
        refresh();
    };
    const preset = (label, help, values) => el('button', { type: 'button', disabled: !editable, 'data-help': help, onclick: () => { Object.assign(draft, values()); redraw(); } }, label);

    const check = ([key, label, help]) => el('label', { class: 'switch', 'data-help': help },
        el('span', {}, label),
        el('input', { type: 'checkbox', role: 'switch', checked: Boolean(draft[key]), disabled: !editable, 'aria-label': label, onchange: (event) => { draft[key] = event.target.checked; } }));
    const months = el('div', { class: 'scale-chips', role: 'group', 'aria-label': 'Meses sem recap' }, MONTHS.map((name, index) => {
        const value = index + 1;
        const button = el('button', {
            type: 'button', disabled: !editable, 'aria-pressed': String(draft.skip_months.includes(value)),
            onclick: () => {
                const skipped = draft.skip_months.includes(value);
                draft.skip_months = skipped ? draft.skip_months.filter((item) => item !== value) : [...draft.skip_months, value].sort((a, b) => a - b);
                button.setAttribute('aria-pressed', String(!skipped));
                refresh();
            },
        }, name.slice(0, 3));
        return button;
    }));
    const text = (key, max, label, placeholder, help) => field(label, el('input', {
        type: 'text', maxlength: max, value: draft[key], placeholder, disabled: !editable, oninput: (event) => { draft[key] = event.target.value; },
    }), help);

    redraw();

    const form = el('form', { onsubmit: async (event) => {
        event.preventDefault();
        if (draft.mode === 'dates' && !(draft.opens && draft.closes)) return notice('Preencha as datas de abertura e fechamento.', true);
        if (draft.mode === 'dates' && draft.closes < draft.opens) return notice('O fechamento precisa ser depois da abertura.', true);
        const submit = event.submitter;
        if (submit) submit.disabled = true;
        try {
            await call('/recap', { method: 'PUT', body: JSON.stringify(draft) });
            notice('Recap salvo e registrado na auditoria.');
            render();
        } catch (error) {
            notice(error.message, true);
        } finally {
            if (submit) submit.disabled = false;
        }
    } },
    el('section', { class: 'panel' },
        el('h3', {}, 'Quando abre e quando fecha'),
        editable ? el('div', { class: 'toolbar' },
            preset('Fim do mês (10 dias)', 'Abre no dia 25 e fica 10 dias, resumindo o mês que termina.', () => ({ mode: 'monthly', start_day: 25, duration_days: 10, month: 'auto' })),
            preset('Começo do mês (7 dias)', 'Abre no dia 1 e fica 7 dias, resumindo o mês que acabou.', () => ({ mode: 'monthly', start_day: 1, duration_days: 7, month: 'auto' })),
            preset('10 dias a partir de hoje', 'Abre uma janela única de hoje até daqui a nove dias.', () => ({ mode: 'dates', opens: now, closes: isoDay(Date.parse(now) + 9 * DAY), month: 'auto' })),
            preset('Sempre aberto (teste)', 'Sem datas, para ver o recap agora.', () => ({ mode: 'always' }))) : null,
        field('Como a janela funciona', mode, 'Repetir todo mês, usar um intervalo único de datas ou deixar sempre aberto.'),
        slot,
        field('Mês resumido (vazio: automático)', month, 'Vazio, o mês é calculado pela abertura. Preenchido, resume sempre esse mês.'),
        el('h4', {}, 'Meses sem recap'),
        el('p', { class: 'muted' }, 'Meses marcados não abrem, por exemplo os de férias.'),
        months,
        el('h4', {}, 'Próximas janelas'),
        upcoming),
    el('section', { class: 'panel' },
        el('h3', {}, 'O que aparece'),
        check(['home_card', 'Cartão do recap na Início', 'Ligado: dentro da janela, o cartão aparece na Início, no lugar do Wrapped.']),
        CARDS.map(check),
        number('min_lessons', 1, 200, 'Mínimo de aulas lançadas para mostrar presença', 'Abaixo desse número de chamadas lançadas no mês, o cartão de presença não aparece.')),
    el('section', { class: 'panel' },
        el('h3', {}, 'Textos do cartão da Início'),
        text('title', 60, 'Título (opcional)', 'Seu recap de Outubro de 2026', 'Vazio usa o título padrão, com o nome do mês.'),
        text('message', 140, 'Frase de apoio (opcional)', '19 dias de aula em um resumo rápido', 'Vazio usa a frase padrão. Não escreva dados de pessoas.')),
    editable ? el('div', { class: 'toolbar' }, el('button', { type: 'submit', class: 'primary' }, 'Salvar configuração')) : null);

    return [
        pageHeader('Recap mensal', 'Um resumo curto do mês, calculado no aparelho de cada aluno. Fica no mesmo lugar do Wrapped e nunca junto com ele.'),
        el('section', { class: 'panel' },
            el('h3', {}, 'Situação'),
            el('label', { class: 'switch', 'data-help': 'Ligar o recap desliga o Wrapped, e ligar o Wrapped desliga o recap.' }, el('span', {}, 'Recap mensal ligado'), main),
            status,
            el('div', { class: 'toolbar' }, el('a', { href: '/recap?exemplo=1', target: '_blank', rel: 'noopener', 'data-help': 'Abre o app numa aba nova com um exemplo de dados inventados.' }, 'Ver exemplo no app'))),
        form,
        el('section', { class: 'panel' },
            el('h3', {}, 'De onde vem cada número'),
            el('p', { class: 'muted' }, 'Tudo é calculado no aparelho da pessoa; o servidor não recebe o resultado.'),
            EXPLAIN.map(([name, source, how]) => el('details', { class: 'alert-version' },
                el('summary', {}, name),
                el('p', {}, el('strong', {}, 'De onde vêm os dados: '), source),
                el('p', {}, el('strong', {}, 'Como é calculado: '), how)))),
    ];
}
