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
// a mesma conta do aplicativo (lib/recap/window.ts)
const addDays = (day, days) => isoDay(Date.parse(day) + days * DAY);
const lastDay = (month) => addDays(`${shiftMonth(month, 1)}-01`, -1);
const monthOfPeriod = (opens, fixed = 'auto') => (fixed !== 'auto' ? fixed : Number(opens.slice(8, 10)) >= 15 ? opens.slice(0, 7) : shiftMonth(opens.slice(0, 7), -1));
const isSkipped = (config, month) => config.skip_months.includes(Number(month.slice(5, 7)));
const isBlocked = (config, day) => config.blocked.some((item) => day >= item.starts && day <= item.ends);

function openingOf(config, month, terms) {
    const valid = terms.filter((term) => config.include_summer || !term.semester.endsWith('.4'));
    if (config.follow_calendar && !valid.some((term) => term.start <= lastDay(month) && term.end >= `${month}-01`)) return null;
    const length = config.days_before + config.days_after;
    const ending = config.follow_calendar ? valid.find((term) => term.end.startsWith(month)) : undefined;
    if (ending && config.semester_end === 'after_classes') {
        const opens = addDays(ending.end, 1);
        return { month, opens, closes: addDays(opens, length - 1) };
    }
    if (ending && config.semester_end === 'date') {
        const marked = config.semester_ends.find((item) => item.semester === ending.semester);
        if (marked) return { month, opens: marked.opens, closes: marked.closes };
    }
    const last = lastDay(month);
    return { month, opens: addDays(last, 1 - config.days_before), closes: addDays(last, config.days_after) };
}

/** As próximas janelas que a configuração produz (a atual, se houver, vem primeiro). */
export function upcomingWindows(config, now, terms = [], count = 8) {
    let windows = [];
    if (config.mode === 'dates') {
        windows = config.periods
            .filter((item) => item.opens && item.closes && item.closes >= now)
            .map((item) => ({ opens: item.opens, closes: item.closes, month: monthOfPeriod(item.opens, item.month) }));
    } else if (config.mode === 'monthly') {
        for (let delta = -6; delta <= 30 && windows.length < count; delta += 1) {
            const opening = openingOf(config, shiftMonth(now.slice(0, 7), delta), terms);
            if (opening && opening.closes >= now) windows.push({ ...opening, month: config.month === 'auto' ? opening.month : config.month });
        }
    }
    return windows.sort((a, b) => a.opens.localeCompare(b.opens)).slice(0, count).map((item) => {
        const skipped = isSkipped(config, item.month);
        const blocked = isBlocked(config, item.opens <= now ? now : item.opens);
        return { ...item, skipped, blocked, open: !skipped && !blocked && now >= item.opens && now <= item.closes };
    });
}

function statusText(config, enabled, now, terms) {
    if (!enabled) return 'Desligado: ninguém vê o recap.';
    if (config.mode === 'always') {
        if (isBlocked(config, now)) return 'Hoje: fechado por um bloqueio.';
        return config.month === 'auto' ? 'Hoje: aberto o tempo todo, resumindo o mês mais recente com aulas.' : `Hoje: aberto o tempo todo, resumindo ${monthLabel(config.month)}.`;
    }
    const windows = upcomingWindows(config, now, terms);
    const current = windows.find((item) => item.open);
    if (current) return `Hoje: aberto, resumindo ${monthLabel(current.month)}. Fecha depois de ${dayLabel(current.closes)}.`;
    if (isBlocked(config, now)) return 'Hoje: fechado por um bloqueio.';
    const next = windows.find((item) => !item.skipped && !item.blocked && item.opens > now);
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
    const [flags, config, terms] = await Promise.all([call('/flags'), call('/recap'), call('/recap/semesters')]);
    const editable = hasPermission('configure');
    const draft = { ...config, skip_months: [...config.skip_months], periods: config.periods.map((item) => ({ ...item })), blocked: config.blocked.map((item) => ({ ...item })), semester_ends: config.semester_ends.map((item) => ({ ...item })) };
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
    let previewCount = 8;
    const refresh = () => {
        status.textContent = statusText(draft, Boolean(flags.recap), now, terms);
        const windows = upcomingWindows(draft, now, terms, previewCount);
        upcoming.replaceChildren(windows.length
            ? el('div', { class: 'table-wrap' }, el('table', {},
                el('thead', {}, el('tr', {}, ['Abre', 'Fecha', 'Resume', 'Situação'].map((title) => el('th', {}, title)))),
                el('tbody', {}, windows.map((item) => el('tr', {},
                    el('td', {}, dayLabel(item.opens)), el('td', {}, dayLabel(item.closes)), el('td', {}, monthLabel(item.month)),
                    el('td', {}, item.skipped ? 'Mês pulado' : item.blocked ? 'Bloqueada' : item.open ? 'Aberto agora' : item.opens > now ? 'Agendado' : 'Encerrado'))))))
            : el('p', { class: 'muted' }, draft.mode === 'always' ? 'Sempre aberto: não há janelas.' : 'Nenhum período em curso ou futuro.'));
    };

    const field = (label, control, help) => el('label', { class: 'form-field', 'data-help': help }, label, control);
    const number = (key, min, max, label, help) => field(label, el('input', {
        type: 'number', min, max, step: 1, value: draft[key], disabled: !editable,
        oninput: (event) => { draft[key] = Math.max(min, Math.min(max, Math.round(Number(event.target.value || min)))); refresh(); },
        onchange: (event) => { event.target.value = draft[key]; },
    }), help);
    // lista editável de intervalos: períodos, bloqueios e fins de semestre
    const intervals = ({ key, title, empty, add, addHelp, fields, create }) => {
        const list = el('div', {});
        const paint = () => {
            list.replaceChildren(...draft[key].map((item, index) => el('div', { class: 'panel wrapped-rule' },
                el('h4', {}, `${title} ${index + 1}`),
                el('div', { class: 'grid g2' }, fields.map(([name, type, label, help, options]) => {
                    const id = `${title} ${index + 1}: ${label}`;
                    const onchange = (event) => { item[name] = event.target.value || (name === 'month' ? 'auto' : ''); refresh(); };
                    const control = options
                        ? el('select', { disabled: !editable, 'aria-label': id, onchange }, options.map((value) => el('option', { value, selected: item[name] === value }, value)))
                        : el('input', { type, disabled: !editable, 'aria-label': id, value: name === 'month' && item[name] === 'auto' ? '' : item[name], onchange });
                    return field(label, control, help);
                })),
                editable ? el('div', { class: 'toolbar' }, el('button', { type: 'button', class: 'danger', 'data-help': 'Tira este item da lista. Só vale depois de salvar.', onclick: () => { draft[key].splice(index, 1); paint(); refresh(); } }, `Remover ${title.toLowerCase()}`)) : null)));
            if (!draft[key].length) list.replaceChildren(el('p', { class: 'muted' }, empty));
        };
        paint();
        const append = () => {
            if (draft[key].length >= (key === 'semester_ends' ? 12 : 24)) return notice('A lista chegou ao limite.', true);
            draft[key].push(create());
            paint();
            refresh();
        };
        return el('div', {}, list, editable ? el('div', { class: 'toolbar' }, el('button', { type: 'button', 'data-help': addHelp, onclick: append }, add)) : null);
    };
    const tenDays = () => ({ opens: now, closes: addDays(now, 9) });
    const openClose = [
        ['opens', 'date', 'Abre em', 'Primeiro dia em que o recap aparece.'],
        ['closes', 'date', 'Fecha depois de', 'Último dia em que o recap aparece.'],
    ];
    const periods = () => intervals({
        key: 'periods', title: 'Período', empty: 'Nenhum período marcado.', add: 'Adicionar período',
        addHelp: 'Marca outra data de abertura e fechamento. Começa de hoje, por dez dias.',
        fields: [...openClose, ['month', 'month', 'Mês resumido neste período (vazio: automático)', 'Vazio, o mês é calculado pela abertura.']],
        create: () => ({ ...tenDays(), month: 'auto' }),
    });
    const blocked = intervals({
        key: 'blocked', title: 'Bloqueio', empty: 'Nenhum bloqueio.', add: 'Adicionar bloqueio',
        addHelp: 'Marca um intervalo em que o recap nunca abre, como as férias.',
        fields: [['starts', 'date', 'Fechado de', 'Primeiro dia do bloqueio.'], ['ends', 'date', 'Fechado até', 'Último dia do bloqueio.']],
        create: () => ({ starts: now, ends: addDays(now, 9) }),
    });
    const semesterCodes = terms.map((term) => term.semester).filter((code) => !code.endsWith('.4'));
    const semesterDates = () => intervals({
        key: 'semester_ends', title: 'Fim de semestre', empty: 'Nenhuma data marcada: vale o fim do mês.', add: 'Marcar fim de semestre',
        addHelp: 'Escolhe quando abre o recap do último mês de um semestre.',
        fields: [['semester', 'text', 'Semestre', 'Semestre do calendário.', semesterCodes], ...openClose],
        create: () => {
            const next = terms.find((term) => term.end >= now && !term.semester.endsWith('.4')) ?? terms.at(-1);
            return { semester: next?.semester ?? `${now.slice(0, 4)}.${now.slice(5, 7) < '07' ? 1 : 2}`, opens: addDays(next?.end ?? now, 1), closes: addDays(next?.end ?? now, 10) };
        },
    });

    const modeFields = () => {
        if (draft.mode === 'monthly') {
            return el('div', { class: 'grid g2' },
                number('days_before', 1, 15, 'Abre nos últimos dias do mês (quantos)', 'Cinco abre no dia 27 de um mês de 31 dias. O recap é sempre do mês que está terminando.'),
                number('days_after', 0, 15, 'Segue aberto no mês seguinte (dias)', 'Quantos dias do mês seguinte o recap do mês anterior continua disponível.'));
        }
        if (draft.mode === 'dates') return periods();
        return el('p', { class: 'muted' }, 'O recap fica disponível o tempo todo. Útil para testar.');
    };
    const mode = el('select', { disabled: !editable, onchange: (event) => { draft.mode = event.target.value; redraw(); } });
    const month = el('input', { type: 'month', disabled: !editable, onchange: (event) => { draft.month = event.target.value || 'auto'; refresh(); } });
    const monthField = field('Mês resumido (vazio: automático)', month, 'Vazio, o mês é calculado pela abertura. Preenchido, resume sempre esse mês.');
    const redraw = () => {
        mode.replaceChildren(...[['monthly', 'Automático, no fim de cada mês'], ['dates', 'Em datas marcadas'], ['always', 'Sempre aberto']]
            .map(([value, label]) => el('option', { value, selected: draft.mode === value }, label)));
        month.value = draft.month === 'auto' ? '' : draft.month;
        slot.replaceChildren(modeFields());
        monthField.hidden = draft.mode === 'dates';
        calendar.hidden = draft.mode !== 'monthly';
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

    const semesterSlot = el('div', {});
    const semesterEnd = el('select', { disabled: !editable, onchange: (event) => { draft.semester_end = event.target.value; paintSemester(); refresh(); } },
        [['month', 'Como nos outros meses, no fim do mês'], ['after_classes', 'Assim que as aulas acabarem'], ['date', 'Em uma data que eu marcar']]
            .map(([value, label]) => el('option', { value, selected: draft.semester_end === value }, label)));
    const paintSemester = () => semesterSlot.replaceChildren(...(draft.semester_end === 'date' ? [semesterDates()] : []));
    const calendarSwitch = ([key, label, help]) => el('label', { class: 'switch', 'data-help': help },
        el('span', {}, label),
        el('input', { type: 'checkbox', role: 'switch', checked: Boolean(draft[key]), disabled: !editable, 'aria-label': label, onchange: (event) => { draft[key] = event.target.checked; refresh(); } }));
    const calendar = el('div', {},
        el('h4', {}, 'Calendário acadêmico'),
        calendarSwitch(['follow_calendar', 'Abrir só em mês com aula', 'Segue o calendário: meses de férias não abrem, e o primeiro e o último mês contam apenas os dias letivos.']),
        calendarSwitch(['include_summer', 'Incluir os cursos de verão', 'Ligado: janeiro e fevereiro de verão também têm recap.']),
        field('No último mês do semestre', semesterEnd, 'Quando abre o recap do mês em que as aulas terminam.'),
        semesterSlot);
    paintSemester();
    redraw();

    const form = el('form', { onsubmit: async (event) => {
        event.preventDefault();
        if (draft.mode === 'dates' && !draft.periods.length) return notice('Cadastre ao menos um período.', true);
        const ranges = [...draft.periods, ...draft.semester_ends, ...draft.blocked.map((item) => ({ opens: item.starts, closes: item.ends }))];
        if (ranges.some((item) => !item.opens || !item.closes)) return notice('Preencha as duas datas de cada item.', true);
        if (ranges.some((item) => item.closes < item.opens)) return notice('A data final precisa ser depois da inicial.', true);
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
            preset('Padrão: 5 + 5 dias', 'Abre nos últimos 5 dias do mês e segue até o dia 5 do seguinte, só em meses com aula.', () => ({ mode: 'monthly', days_before: 5, days_after: 5, month: 'auto', follow_calendar: true })),
            preset('Só o fim do mês (7 dias)', 'Abre nos últimos 7 dias do mês e fecha quando ele acaba.', () => ({ mode: 'monthly', days_before: 7, days_after: 0, month: 'auto' })),
            preset('10 dias a partir de hoje', 'Marca um único período, de hoje até daqui a nove dias.', () => ({ mode: 'dates', periods: [{ ...tenDays(), month: 'auto' }] })),
            preset('Sempre aberto (teste)', 'Sem datas, para ver o recap agora.', () => ({ mode: 'always' }))) : null,
        field('Como a janela funciona', mode, 'Repetir todo mês, usar um intervalo único de datas ou deixar sempre aberto.'),
        slot,
        monthField,
        calendar,
        el('h4', {}, 'Bloqueios'),
        el('p', { class: 'muted' }, 'Intervalos em que o recap não abre de jeito nenhum.'),
        blocked,
        el('h4', {}, 'Meses sem recap'),
        el('p', { class: 'muted' }, 'Meses marcados não abrem, por exemplo os de férias.'),
        months,
        el('h4', {}, 'Próximas janelas'),
        field('Quantidade de janelas na prévia', el('select', {
            onchange: (event) => { previewCount = Number(event.target.value); refresh(); },
        }, [8, 12, 24].map((size) => el('option', { value: size }, String(size)))),
        'Altera somente a tabela de prévia, sem mudar a configuração publicada.'),
        upcoming),
    el('section', { class: 'panel' },
        el('h3', {}, 'O que aparece'),
        check(['home_card', 'Cartão do recap na Início', 'Ligado: dentro da janela, o cartão aparece na Início, no lugar do Wrapped.']),
        CARDS.map(check),
        check(['allow_share', 'Botão de compartilhar nas cartas', 'Ligado: cada carta pode virar imagem no aparelho do aluno.']),
        number('subjects_limit', 0, 12, 'Matérias listadas na carta 2 (0: todas)', 'Zero mostra todas as matérias do mês.'),
        number('min_days', 1, 20, 'Mínimo de dias de aula para o recap aparecer', 'Com menos dias de aula que isso no mês, por exemplo no começo das aulas, o recap não é oferecido.'),
        number('min_lessons', 1, 200, 'Mínimo de aulas lançadas para mostrar presença', 'Abaixo desse número de chamadas lançadas no mês, o cartão de presença não aparece.')),
    el('section', { class: 'panel' },
        el('h3', {}, 'Meses anteriores'),
        check(['history', 'Rever recaps no Perfil', 'Ligado: em Retrospectivas, no Perfil, o aluno revê os meses anteriores em que teve aula. Desligado: lá aparece só o mês aberto. A página Conta do Perfil esconde o item inteiro.']),
        number('history_months', 1, 24, 'Quantos meses dá para rever', 'Contados a partir do mês atual.')),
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
