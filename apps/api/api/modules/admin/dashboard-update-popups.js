// Avisos de atualização: pop-ups quando sai algo novo e lembretes aleatórios.
import { call, el, notice } from './dashboard-core.js';
import { pageHeader } from './dashboard-ui.js';

const MODES = {
    off: 'Desligado',
    on: 'Ligado (só quando há novidade)',
    test: 'Teste (aparece em toda abertura)',
};
const REMINDER_MODES = {
    off: 'Desligado',
    on: 'Ligado (por sorteio)',
    test: 'Teste (aparece em toda abertura)',
};

const EVENTS = [
    ['offer', 'Oferta do próximo semestre', 'Avisa quando a oferta de turmas de um semestre novo é divulgada.'],
    ['calendar', 'Calendário novo', 'Avisa quando um calendário acadêmico novo é publicado.'],
    ['group', 'Grupo novo na sua turma', 'Avisa quando alguém cadastra o grupo de uma turma em que o aluno está.'],
    ['material', 'Material novo na sua matéria', 'Avisa quando um material novo entra numa matéria que o aluno cursa.'],
    ['internship', 'Estágio novo', 'Avisa quando aparece um estágio novo no mural, para quem está logado.'],
];
const REMINDERS = [
    ['remind_review', 'Lembrete: avaliar professores', 'Convida o aluno a avaliar os professores do semestre.'],
    ['remind_group', 'Lembrete: cadastrar o grupo da turma', 'Convida a cadastrar o grupo das turmas para ajudar os novatos.'],
    ['remind_material', 'Lembrete: compartilhar material', 'Convida a compartilhar materiais importantes das matérias.'],
];

export async function updatePopupsView(render) {
    const cfg = await call('/update-popups');
    const select = (value, labels, name) => el('select', { 'aria-label': name },
        Object.entries(labels).map(([key, label]) => el('option', { value: key, selected: value === key }, label)));
    const rows = new Map();
    const eventRow = ([key, title, help]) => {
        const mode = select(cfg[key].mode, MODES, `Modo: ${title}`);
        rows.set(key, { mode });
        return el('div', { class: 'field-stack' }, el('strong', {}, title), el('p', { class: 'muted' }, help), mode);
    };
    const reminderRow = ([key, title, help]) => {
        const mode = select(cfg[key].mode, REMINDER_MODES, `Modo: ${title}`);
        const chance = el('input', { type: 'number', min: 0, max: 100, step: 1, value: cfg[key].chance, 'aria-label': `Chance (%) de ${title}` });
        rows.set(key, { mode, chance });
        return el('div', { class: 'field-stack' }, el('strong', {}, title), el('p', { class: 'muted' }, help), mode,
            el('label', { class: 'form-field' }, 'Chance de aparecer a cada abertura (%)', chance));
    };
    const interval = el('input', { type: 'number', min: 1, max: 90, step: 1, value: cfg.reminder_interval_days, 'aria-label': 'Dias entre lembretes' });
    const payload = () => {
        const body = { reminder_interval_days: Number(interval.value) };
        for (const [key, row] of rows) {
            body[key] = { mode: row.mode.value };
            if (row.chance) body[key].chance = Number(row.chance.value);
        }
        return body;
    };
    return [
        pageHeader('Avisos de atualização', 'Pop-ups que o aluno vê quando sai algo novo, e lembretes raros para ajudar a comunidade. Só um pop-up aparece por vez.'),
        el('form', { class: 'stack', onsubmit: async (event) => {
            event.preventDefault();
            try {
                await call('/update-popups', { method: 'PUT', body: JSON.stringify(payload()) });
                notice('Avisos salvos.');
                await render();
            } catch (error) { notice(error.message, true); }
        } },
            el('div', { class: 'panel field-stack' },
                el('h2', {}, 'Avisos de novidade'),
                el('p', { class: 'muted' }, 'Cada aviso mostra "Ver agora", "Continuar" e "Não mostrar novamente". No modo teste ele aparece sempre, mesmo sem novidade e mesmo que o aluno tenha dispensado, e nada fica gravado.'),
                ...EVENTS.map(eventRow)),
            el('div', { class: 'panel field-stack' },
                el('h2', {}, 'Lembretes aleatórios'),
                el('p', { class: 'muted' }, 'Aparecem por sorteio (a chance é por abertura do app), no máximo um a cada intervalo, e só para quem está logado.'),
                ...REMINDERS.map(reminderRow),
                el('label', { class: 'form-field' }, 'Dias mínimos entre dois lembretes para a mesma pessoa', interval)),
            el('button', { type: 'submit' }, 'Salvar')),
    ];
}
