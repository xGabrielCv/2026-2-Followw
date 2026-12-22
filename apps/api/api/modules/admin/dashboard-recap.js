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
    const resolve = (opens, closes, fixed) => {
        const month = fixed === 'auto' ? monthOfOpening(opens) : fixed;
        const skipped = config.skip_months.includes(Number(month.slice(5, 7)));
        return { opens, closes, month, skipped, open: !skipped && now >= opens && now <= closes };
    };
    if (config.mode === 'dates') {
        return config.periods
            .filter((item) => item.opens && item.closes && item.closes >= now)
            .sort((a, b) => a.opens.localeCompare(b.opens))
            .map((item) => resolve(item.opens, item.closes, item.month));
    }
    if (config.mode !== 'monthly') return [];
    const windows = [];
    for (let delta = -1; windows.length < count && delta < count + 2; delta += 1) {
        const opens = `${shiftMonth(now.slice(0, 7), delta)}-${String(config.start_day).padStart(2, '0')}`;
        const closes = isoDay(Date.parse(opens) + (config.duration_days - 1) * DAY);
        if (closes >= now) windows.push(resolve(opens, closes, config.month));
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

// na ordem em que o aluno vê
const CARDS = [
    ['card_hours', 'Carta 1: tempo em aula', 'Horas e dias de aula previstos no mês. Vem do horário e do calendário, então existe desde o primeiro mês.'],
    ['card_subjects', 'Carta 2: matérias do mês', 'As matérias com mais horas no mês.'],
    ['card_rhythm', 'Carta 3: ritmo da semana', 'O dia mais puxado no calendário e as horas por turno.'],
    ['card_attendance', 'Carta 4: presença ou folgas', 'Mostra a presença quando há chamada lançada o bastante; sem isso, mostra os dias sem aula do mês, se houver.'],
    ['card_summary', 'Carta 5: resumo do mês', 'Uma folha com todos os números, boa para compartilhar.'],
];

const EXPLAIN = [
    ['Tempo em aula', 'O horário de cada turma do aluno e o calendário acadêmico, até o dia de hoje.', 'Cada horário que cai num dia com aula soma a sua duração. Feriados, recessos e dias fora do período letivo não contam.'],
    ['Matérias e ritmo', 'O mesmo horário e calendário.', 'Matérias ordenadas por horas; o dia da semana com mais horas; soma por turno: manhã (antes do meio-dia), tarde e noite (a partir das 18h).'],
    ['Presença', 'A chamada que o professor lança no SIGAA, só com as aulas do mês.', 'Presenças ÷ (presenças + faltas). Muitos professores lançam só no fim do semestre, por isso há um mínimo de aulas.'],
];

export async function recapView(render) {
    const [flags, config] = await Promise.all([call('/flags'), call('/recap')]);
    const editable = hasPermission('configure');
    const draft = { ...config, skip_months: [...config.skip_months], periods: config.periods.map((item) => ({ ...item })) };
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
            : el('p', { class: 'muted' }, draft.mode === 'always' ? 'Sempre aberto: não há janelas.' : 'Nenhum período em curso ou futuro.'));
    };

    const field = (label, control, help) => el('label', { class: 'form-field', 'data-help': help }, label, control);
    const number = (key, min, max, label, help) => field(label, el('input', {
        type: 'number', min, max, step: 1, value: draft[key], disabled: !editable,
        oninput: (event) => { draft[key] = Math.max(min, Math.min(max, Math.round(Number(event.target.value) || min))); refresh(); },
        onchange: (event) => { event.target.value = draft[key]; },
    }), help);
    const periods = () => {
        const list = el('div', {});
        const paint = () => {
            list.replaceChildren(...draft.periods.map((period, index) => {
                const input = (key, type, label, help) => field(label, el('input', {
                    type, disabled: !editable, value: key === 'month' && period[key] === 'auto' ? '' : period[key],
                    'aria-label': `Período ${index + 1}: ${label}`,
                    onchange: (event) => { period[key] = event.target.value || (key === 'month' ? 'auto' : ''); refresh(); },
                }), help);
                return el('div', { class: 'panel wrapped-rule' },
                    el('h4', {}, `Período ${index + 1}`),
                    el('div', { class: 'grid g2' },
                        input('opens', 'date', 'Abre em', 'Primeiro dia em que o recap aparece.'),
                        input('closes', 'date', 'Fecha depois de', 'Último dia em que o recap aparece.')),
                    input('month', 'month', 'Mês resumido neste período (vazio: automático)', 'Vazio, o mês é calculado pela abertura.'),
                    editable ? el('div', { class: 'toolbar' }, el('button', { type: 'button', class: 'danger', 'data-help': 'Tira este período da lista. Só vale depois de salvar.', onclick: () => { draft.periods.splice(index, 1); paint(); refresh(); } }, 'Remover período')) : null);
            }));
            if (!draft.periods.length) list.replaceChildren(el('p', { class: 'muted' }, 'Nenhum período marcado.'));
        };
        paint();
        const add = () => {
            if (draft.periods.length >= 24) return notice('São no máximo 24 períodos.', true);
            draft.periods.push({ opens: now, closes: isoDay(Date.parse(now) + 9 * DAY), month: 'auto' });
            paint();
            refresh();
        };
        return el('div', {}, list, editable ? el('div', { class: 'toolbar' }, el('button', { type: 'button', 'data-help': 'Marca outra data de abertura e fechamento. Começa de hoje, por dez dias.', onclick: add }, 'Adicionar período')) : null);
    };

    const modeFields = () => {
        if (draft.mode === 'monthly') {
            return el('div', { class: 'grid g2' },
                number('start_day', 1, 28, 'Abre no dia do mês', 'Dia em que o recap abre, todo mês. Do dia 15 em diante resume o próprio mês; antes disso, o mês anterior.'),
                number('duration_days', 1, 31, 'Fica aberto por (dias)', 'Quantos dias o recap fica disponível a partir da abertura.'));
        }
        if (draft.mode === 'dates') return periods();
        return el('p', { class: 'muted' }, 'O recap fica disponível o tempo todo. Útil para testar.');
    };
    const mode = el('select', { disabled: !editable, onchange: (event) => { draft.mode = event.target.value; redraw(); } });
    const month = el('input', { type: 'month', disabled: !editable, onchange: (event) => { draft.month = event.target.value || 'auto'; refresh(); } });
    const monthField = field('Mês resumido (vazio: automático)', month, 'Vazio, o mês é calculado pela abertura. Preenchido, resume sempre esse mês.');
    const redraw = () => {
        mode.replaceChildren(...[['monthly', 'Todo mês, por alguns dias'], ['dates', 'Em datas marcadas'], ['always', 'Sempre aberto']]
            .map(([value, label]) => el('option', { value, selected: draft.mode === value }, label)));
        month.value = draft.month === 'auto' ? '' : draft.month;
        slot.replaceChildren(modeFields());
        monthField.hidden = draft.mode === 'dates';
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
        if (draft.mode === 'dates' && !draft.periods.length) return notice('Cadastre ao menos um período.', true);
        if (draft.periods.some((item) => !item.opens || !item.closes)) return notice('Preencha a abertura e o fechamento de cada período.', true);
        if (draft.periods.some((item) => item.closes < item.opens)) return notice('Em cada período, o fechamento precisa ser depois da abertura.', true);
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
            preset('10 dias a partir de hoje', 'Marca um único período, de hoje até daqui a nove dias.', () => ({ mode: 'dates', periods: [{ opens: now, closes: isoDay(Date.parse(now) + 9 * DAY), month: 'auto' }] })),
            preset('Sempre aberto (teste)', 'Sem datas, para ver o recap agora.', () => ({ mode: 'always' }))) : null,
        field('Como a janela funciona', mode, 'Repetir todo mês, usar um intervalo único de datas ou deixar sempre aberto.'),
        slot,
        monthField,
        el('h4', {}, 'Meses sem recap'),
        el('p', { class: 'muted' }, 'Meses marcados não abrem, por exemplo os de férias.'),
        months,
        el('h4', {}, 'Próximas janelas'),
        upcoming),
    el('section', { class: 'panel' },
        el('h3', {}, 'O que aparece'),
        check(['home_card', 'Cartão do recap na Início', 'Ligado: dentro da janela, o cartão aparece na Início, no lugar do Wrapped.']),
        CARDS.map(check),
        check(['allow_share', 'Botão de compartilhar nas cartas', 'Ligado: cada carta pode virar imagem no aparelho do aluno.']),
        number('subjects_limit', 3, 8, 'Matérias listadas na carta 2', 'Quantas matérias aparecem na lista.'),
        number('min_days', 1, 20, 'Mínimo de dias de aula para o recap aparecer', 'Com menos dias de aula que isso no mês, por exemplo no começo das aulas, o recap não é oferecido.'),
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
