// Wrapped: liga e desliga a retrospectiva, define o período e libera as cartas extras.
import { base, call, el, hasPermission, notice } from './dashboard-core.js';
import { pageHeader } from './dashboard-ui.js';

const MAIN = [
    ['wrapped', 'Wrapped ligado', 'Ligado: aparece o cartão do Wrapped na Início e o item em Conta. Desligado: some tudo e quem abrir o endereço volta para a Início.'],
    ['wrapped_classmates', 'Cartas com colegas de turma', 'Ligado: o Wrapped mostra com quem a pessoa mais dividiu turmas. Desligado: essas cartas somem e a lista de colegas nem é buscada.'],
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
        el('form', { class: 'panel', onsubmit: async (event) => {
            event.preventDefault();
            const values = new FormData(event.currentTarget);
            const read = (name) => String(values.get(name) || 'auto').trim().toLowerCase() || 'auto';
            try {
                await call('/app-entry', { method: 'PUT', body: JSON.stringify({
                    anonymous_page: entry.anonymous_page,
                    logged_page: entry.logged_page,
                    ui_scale_auto: entry.ui_scale_auto,
                    ui_scale_mobile: entry.ui_scale_mobile,
                    ui_scale_desktop: entry.ui_scale_desktop,
                    dpo_preliminar_padrao: entry.dpo_preliminar_padrao,
                    wrapped_period: read('wrapped_period'),
                    wrapped_opens: read('wrapped_opens'),
                    wrapped_closes: read('wrapped_closes'),
                }) });
                notice('Período e janela salvos e registrados na auditoria.');
            } catch (error) {
                notice(error.message, true);
            }
            render();
        } },
        el('h3', {}, 'Período e janela'),
        el('p', { class: 'muted' }, 'Automático segue o calendário acadêmico: usa o ano do semestre atual e, no primeiro semestre, o semestre anterior. Também aceita um ano (2026) ou um semestre (2026.2). Os períodos passados continuam disponíveis em Conta.'),
        el('label', { class: 'form-field' }, 'Período do Wrapped',
            el('input', { name: 'wrapped_period', value: entry.wrapped_period || 'auto', disabled: !editable, maxlength: 6, pattern: '(auto|[0-9]{4}([.][123])?)', 'data-help': 'auto, um ano como 2026 ou um semestre como 2026.2.' })),
        el('h3', {}, 'Quando abre e quando fecha'),
        el('p', { class: 'muted' }, 'Cada campo aceita: auto (sem restrição), uma data como 2026-12-20, ou um percentual como 98%. Na abertura, o percentual é das aulas do último semestre do período (98% = quase no fim dele). No fechamento, é do semestre seguinte (10% = quando ele estiver no começo). Fechado, o cartão da Início some e o período atual sai de Conta; os períodos anteriores continuam disponíveis lá.'),
        el('div', { class: 'grid g2' },
            el('label', { class: 'form-field' }, 'Abre',
                el('input', { name: 'wrapped_opens', value: entry.wrapped_opens || 'auto', disabled: !editable, maxlength: 10, pattern: '(auto|[0-9]{4}-[0-9]{2}-[0-9]{2}|(100|[1-9]?[0-9])%)', 'data-help': 'auto, uma data (2026-12-20) ou um percentual das aulas do último semestre do período (98%).' })),
            el('label', { class: 'form-field' }, 'Fecha',
                el('input', { name: 'wrapped_closes', value: entry.wrapped_closes || 'auto', disabled: !editable, maxlength: 10, pattern: '(auto|[0-9]{4}-[0-9]{2}-[0-9]{2}|(100|[1-9]?[0-9])%)', 'data-help': 'auto (nunca), uma data (2027-03-25) ou um percentual das aulas do semestre seguinte (10%).' }))),
        editable ? el('div', { class: 'toolbar' }, el('button', { type: 'submit', class: 'primary' }, 'Salvar configuração')) : null),
        el('section', { class: 'panel' },
            el('h3', {}, 'Cartas extras'),
            el('p', { class: 'muted' }, 'O padrão são só as cartas do projeto original. Estas nascem desligadas: ligue uma por uma para testar. Cada carta só aparece quando há dado suficiente.'),
            el('details', { class: 'alert-version', open: true }, el('summary', {}, 'Cartas extras (em teste)'), EXTRAS.map(extra)),
            editable ? el('div', { class: 'toolbar' },
                el('button', { type: 'button', 'data-help': 'Liga as seis cartas extras de uma vez.', onclick: () => void setAll(true) }, 'Ligar todas'),
                el('button', { type: 'button', 'data-help': 'Volta ao padrão: só as cartas originais.', onclick: () => void setAll(false) }, 'Desligar todas')) : null),
    ];
}
