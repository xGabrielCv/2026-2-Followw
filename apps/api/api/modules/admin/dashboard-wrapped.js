// Wrapped: liga e desliga a retrospectiva, define o período e libera as cartas extras.
import { call, el, hasPermission, notice } from './dashboard-core.js';
import { pageHeader } from './dashboard-ui.js';

const MAIN = [
    ['wrapped', 'Wrapped ligado', 'Ligado: aparece o cartão do Wrapped na Início e o item em Conta. Desligado: some tudo e quem abrir o endereço volta para a Início.'],
    ['wrapped_classmates', 'Cartas com colegas de turma', 'Ligado: o Wrapped mostra com quem a pessoa mais dividiu turmas. Desligado: essas cartas somem e a lista de colegas nem é buscada.'],
];
const EXTRAS = [
    ['wrapped_card_busy_day', 'Dia mais cheio', 'O dia da semana em que a pessoa teve mais aulas registradas no período.'],
    ['wrapped_card_busy_month', 'Mês mais cheio', 'O mês com mais aulas registradas.'],
    ['wrapped_card_streak', 'Sequência sem faltas', 'A maior sequência de dias de aula seguidos sem nenhuma falta registrada.'],
    ['wrapped_card_timeline', 'Linha do tempo dos semestres', 'Compara os semestres do período (matérias, horas e SS). Só aparece quando o período tem mais de um semestre.'],
    ['wrapped_card_campus_days', 'Dias em que foi à aula', 'Quantos dias diferentes a pessoa teve aula registrada.'],
    ['wrapped_card_hours', 'Horas em sala de aula', 'Soma das horas-aula em que a pessoa esteve presente, pelas aulas registradas.'],
];

export async function wrappedView(render) {
    const [flags, entry] = await Promise.all([call('/flags'), call('/app-entry')]);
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
        el('form', { class: 'panel', onsubmit: async (event) => {
            event.preventDefault();
            const period = String(new FormData(event.currentTarget).get('wrapped_period') || 'auto').trim() || 'auto';
            try {
                await call('/app-entry', { method: 'PUT', body: JSON.stringify({
                    anonymous_page: entry.anonymous_page,
                    logged_page: entry.logged_page,
                    ui_scale_auto: entry.ui_scale_auto,
                    ui_scale_mobile: entry.ui_scale_mobile,
                    ui_scale_desktop: entry.ui_scale_desktop,
                    dpo_preliminar_padrao: entry.dpo_preliminar_padrao,
                    wrapped_period: period,
                }) });
                notice('Período salvo e registrado na auditoria.');
            } catch (error) {
                notice(error.message, true);
            }
            render();
        } },
        el('h3', {}, 'Período'),
        el('p', { class: 'muted' }, 'Automático segue o calendário acadêmico: usa o ano do semestre atual e, no primeiro semestre, o semestre anterior. Também aceita um ano (2026) ou um semestre (2026.2). Os períodos passados continuam disponíveis em Conta.'),
        el('label', { class: 'form-field' }, 'Período do Wrapped',
            el('input', { name: 'wrapped_period', value: entry.wrapped_period || 'auto', disabled: !editable, maxlength: 6, pattern: '(auto|[0-9]{4}([.][123])?)', 'data-help': 'auto, um ano como 2026 ou um semestre como 2026.2.' })),
        editable ? el('div', { class: 'toolbar' }, el('button', { type: 'submit', class: 'primary' }, 'Salvar período')) : null),
        el('section', { class: 'panel' },
            el('h3', {}, 'Cartas extras'),
            el('p', { class: 'muted' }, 'O padrão são só as cartas do projeto original. Estas nascem desligadas: ligue uma por uma para testar. Cada carta só aparece quando há dado suficiente.'),
            EXTRAS.map(toggle),
            editable ? el('div', { class: 'toolbar' },
                el('button', { type: 'button', 'data-help': 'Liga as seis cartas extras de uma vez.', onclick: () => void setAll(true) }, 'Ligar todas'),
                el('button', { type: 'button', 'data-help': 'Volta ao padrão: só as cartas originais.', onclick: () => void setAll(false) }, 'Desligar todas')) : null),
    ];
}
