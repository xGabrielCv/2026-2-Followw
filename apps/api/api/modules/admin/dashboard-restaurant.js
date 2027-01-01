// Restaurante universitário: o que o cardápio não diz. Horários, preços, dias e fechamentos.
import { call, el, hasPermission, notice } from './dashboard-core.js';
import { day as dayLabel, pageHeader } from './dashboard-ui.js';

const MEALS = [['breakfast', 'Café da manhã'], ['lunch', 'Almoço'], ['dinner', 'Jantar']];
const CAMPUSES = [['Darcy', 'Darcy Ribeiro'], ['Gama', 'Gama'], ['Ceilandia', 'Ceilândia'], ['Planaltina', 'Planaltina'], ['Fazenda', 'Fazenda Água Limpa']];
const KINDS = [['weekdays', 'Segunda a sexta'], ['saturday', 'Sábado'], ['sunday', 'Domingo']];
const MAX_CLOSURES = 20;

const today = () => new Date().toLocaleDateString('sv-SE', { timeZone: 'America/Sao_Paulo' });
const addDays = (date, days) => {
    const value = new Date(`${date}T00:00:00Z`);
    value.setUTCDate(value.getUTCDate() + days);
    return value.toISOString().slice(0, 10);
};
const kindOf = (date) => ['sunday', 'weekdays', 'weekdays', 'weekdays', 'weekdays', 'weekdays', 'saturday'][new Date(`${date}T00:00:00Z`).getUTCDay()];
const closureOf = (config, campus, date) => config.closures.find((item) => (item.campus === 'todos' || item.campus === campus) && item.starts <= date && date <= item.ends);

/** O que um campus serve num dia, pelo que está preenchido. */
function serves(config, campus, date) {
    if (closureOf(config, campus, date)) return 'Fechado';
    const meals = MEALS.filter(([key]) => config.campuses[campus][kindOf(date)].includes(key)).map(([, label]) => label);
    return meals.length ? meals.join(', ') : 'Não abre';
}

/** O que impede salvar, em palavras; vazio quando está tudo certo. */
function problemOf(draft) {
    const times = MEALS.map(([key, label]) => ({ label, ...draft.times[key] }));
    const open = times.find((item) => !item.start || !item.end);
    if (open) return `Preencha os dois horários: ${open.label}.`;
    const inverted = times.find((item) => item.end <= item.start);
    if (inverted) return `O fim precisa ser depois do começo: ${inverted.label}.`;
    const over = times.find((item, index) => index && item.start < times[index - 1].end);
    if (over) return `${over.label} não pode começar antes de a refeição anterior acabar.`;
    if (draft.closures.some((item) => !item.starts || !item.ends)) return 'Preencha as duas datas de cada fechamento.';
    if (draft.closures.some((item) => item.ends < item.starts)) return 'A data final do fechamento precisa ser depois da inicial.';
    return '';
}

export async function restaurantView(render) {
    const config = await call('/restaurant');
    const editable = hasPermission('configure');
    let draft = structuredClone(config);
    const now = today();

    const field = (label, control, help) => el('label', { class: 'form-field', 'data-help': help }, label, control);
    const preview = el('div', {});
    const meals = el('div', {});
    const campuses = el('div', {});
    const closures = el('div', {});
    const warning = el('input', { type: 'checkbox', role: 'switch', disabled: !editable, 'aria-label': 'Avisar de saldo baixo', onchange: (event) => { draft.low_balance = event.target.checked; } });

    const paintPreview = () => {
        const days = [[now, 'Hoje'], [addDays(now, 1), 'Amanhã']];
        preview.replaceChildren(el('div', { class: 'table-scroll', tabindex: 0, role: 'region', 'aria-label': 'Hoje e amanhã' }, el('table', {},
            el('thead', {}, el('tr', {}, el('th', {}, 'Campus'), days.map(([date, label]) => el('th', {}, `${label}, ${dayLabel(date)}`)))),
            el('tbody', {}, CAMPUSES.map(([key, label]) => el('tr', {}, el('td', {}, label), days.map(([date]) => el('td', {}, serves(draft, key, date)))))))));
    };

    const clock = (meal, label, edge, name, help) => field(name, el('input', {
        type: 'time', required: true, disabled: !editable, value: draft.times[meal][edge], 'aria-label': `${label}: ${name.toLowerCase()}`,
        onchange: (event) => { draft.times[meal][edge] = event.target.value; },
    }), help);
    const price = (meal, label, group, name) => field(name, el('input', {
        type: 'number', min: 0, max: 100, step: '0.05', required: true, disabled: !editable, value: (draft[group][meal] / 100).toFixed(2), 'aria-label': `${label}: ${name.toLowerCase()}`,
        oninput: (event) => { draft[group][meal] = Math.max(0, Math.min(10000, Math.round(Number(event.target.value || 0) * 100))); },
        onchange: (event) => { event.target.value = (draft[group][meal] / 100).toFixed(2); },
    }), 'Quanto a pessoa desse grupo paga. Serve só para o aviso de saldo baixo.');
    const paintMeals = () => meals.replaceChildren(...MEALS.map(([key, label]) => el('div', { class: 'panel wrapped-rule' },
        el('h4', {}, label),
        el('div', { class: 'grid g4' },
            clock(key, label, 'start', 'Começa', 'Hora em que a refeição começa a ser servida.'),
            clock(key, label, 'end', 'Termina', 'Depois dessa hora o app já mostra a refeição seguinte.'),
            price(key, label, 'group_2', 'Preço no Grupo 2 (R$)'),
            price(key, label, 'group_4', 'Preço no Grupo 4 (R$)')))));

    const chips = (campus, campusLabel, kind, kindLabel) => el('div', { class: 'scale-chips', role: 'group', 'aria-label': `${campusLabel}, ${kindLabel.toLowerCase()}` }, MEALS.map(([meal, label]) => el('button', {
        type: 'button', disabled: !editable, 'aria-label': label, 'aria-pressed': String(draft.campuses[campus][kind].includes(meal)),
        onclick: (event) => {
            const served = draft.campuses[campus][kind];
            const on = served.includes(meal);
            draft.campuses[campus][kind] = MEALS.map(([key]) => key).filter((key) => (key === meal ? !on : served.includes(key)));
            event.currentTarget.setAttribute('aria-pressed', String(!on));
            paintPreview();
        },
    }, label.split(' ')[0])));
    const paintCampuses = () => campuses.replaceChildren(el('div', { class: 'table-scroll', tabindex: 0, role: 'region', 'aria-label': 'Refeições de cada campus' }, el('table', {},
        el('thead', {}, el('tr', {}, el('th', {}, 'Campus'), KINDS.map(([, label]) => el('th', {}, label)))),
        el('tbody', {}, CAMPUSES.map(([key, label]) => el('tr', {}, el('td', {}, label), KINDS.map(([kind, kindLabel]) => el('td', {}, chips(key, label, kind, kindLabel)))))))));

    const paintClosures = () => {
        const items = draft.closures.map((item, index) => {
            const name = `Fechamento ${index + 1}`;
            const change = (key) => (event) => { item[key] = event.target.value; paintPreview(); };
            return el('div', { class: 'panel wrapped-rule' },
                el('h4', {}, name, item.ends && item.ends < now ? ' (já passou)' : ''),
                el('div', { class: 'grid g2' },
                    field('Campus', el('select', { disabled: !editable, 'aria-label': `${name}: campus`, onchange: change('campus') },
                        [['todos', 'Todos'], ...CAMPUSES].map(([value, label]) => el('option', { value, selected: item.campus === value }, label))), 'Onde o RU não abre.'),
                    field('Motivo (opcional)', el('input', { type: 'text', maxlength: 140, value: item.message, placeholder: 'Recesso de fim de ano.', disabled: !editable, 'aria-label': `${name}: motivo`, oninput: (event) => { item.message = event.target.value; } }), 'Aparece para o aluno depois das datas. Não escreva dados de pessoas.'),
                    field('Fechado de', el('input', { type: 'date', value: item.starts, disabled: !editable, 'aria-label': `${name}: fechado de`, onchange: change('starts') }), 'Primeiro dia sem atendimento.'),
                    field('Fechado até', el('input', { type: 'date', value: item.ends, disabled: !editable, 'aria-label': `${name}: fechado até`, onchange: change('ends') }), 'Último dia sem atendimento.')),
                editable ? el('div', { class: 'toolbar' }, el('button', { type: 'button', class: 'danger', 'data-help': 'Tira este fechamento da lista. Só vale depois de salvar.', onclick: () => { draft.closures.splice(index, 1); paintClosures(); paintPreview(); } }, 'Remover fechamento')) : null);
        });
        closures.replaceChildren(...(items.length ? items : [el('p', { class: 'muted' }, 'Nenhum fechamento marcado.')]));
    };
    const paint = () => {
        warning.checked = draft.low_balance;
        paintMeals();
        paintCampuses();
        paintClosures();
        paintPreview();
    };
    paint();

    return [
        pageHeader('Restaurante universitário', 'O cardápio vem do site do RU. Aqui fica o que ele não traz: horários, preços, dias e fechamentos.'),
        el('section', { class: 'panel' },
            el('h3', {}, 'Hoje e amanhã'),
            preview,
            el('div', { class: 'toolbar' }, el('a', { href: '/ru', target: '_blank', rel: 'noopener', 'data-help': 'Abre o cardápio do app numa aba nova.' }, 'Abrir o cardápio'))),
        el('form', { onsubmit: async (event) => {
            event.preventDefault();
            const problem = problemOf(draft);
            if (problem) return notice(problem, true);
            const submit = event.submitter;
            if (submit) submit.disabled = true;
            try {
                await call('/restaurant', { method: 'PUT', body: JSON.stringify(draft) });
                notice('Restaurante salvo e registrado na auditoria.');
                render();
            } catch (error) {
                notice(error.message, true);
            } finally {
                if (submit) submit.disabled = false;
            }
        } },
        el('section', { class: 'panel' },
            el('h3', {}, 'Fechamentos'),
            el('p', { class: 'muted' }, 'Recesso, feriado ou obra. Nesses dias o app diz que o RU está fechado, mesmo que haja cardápio publicado.'),
            closures,
            editable ? el('div', { class: 'toolbar' }, el('button', { type: 'button', 'data-help': 'Começa de hoje, em todos os campi.', onclick: () => {
                if (draft.closures.length >= MAX_CLOSURES) return notice('A lista chegou ao limite.', true);
                draft.closures.push({ campus: 'todos', starts: now, ends: now, message: '' });
                paintClosures();
                paintPreview();
            } }, 'Adicionar fechamento')) : null),
        el('section', { class: 'panel' },
            el('h3', {}, 'Horários e preços'),
            el('p', { class: 'muted' }, 'Os horários valem para todos os campi.'),
            meals,
            el('label', { class: 'switch', 'data-help': 'Ligado: na conta do RU, o saldo fica vermelho e um texto avisa quando ele não paga a próxima refeição. Vale para os grupos 2 e 4, os que têm preço aqui.' }, el('span', {}, 'Avisar de saldo baixo'), warning)),
        el('section', { class: 'panel' },
            el('h3', {}, 'Dias de cada campus'),
            el('p', { class: 'muted' }, 'Toque para ligar ou desligar cada refeição. É o que o app responde quando não há cardápio para o dia; cardápio publicado sempre aparece.'),
            campuses),
        editable ? el('div', { class: 'toolbar' },
            el('button', { type: 'submit', class: 'primary' }, 'Salvar configuração'),
            el('button', { type: 'button', 'data-help': 'Preenche tudo com o que a UnB publica no site do RU. Só vale depois de salvar.', onclick: async () => {
                try {
                    draft = { ...(await call('/restaurant/default')), closures: draft.closures };
                    paint();
                    notice('Padrão da UnB preenchido. Salve para valer.');
                } catch (error) {
                    notice(error.message, true);
                }
            } }, 'Preencher com o padrão da UnB')) : null),
    ];
}
