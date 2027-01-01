import { call, el, hasPermission, notice } from './dashboard-core.js';
import { pageHeader } from './dashboard-ui.js';

const PAGES = [['/mais', 'Mais (todas as opções)'], ['/', 'Início'], ['/buscar', 'Buscar'], ['/ru', 'Restaurante Universitário'], ['/comunidade', 'Comunidade'], ['/calendario', 'Calendário'], ['/mural-unb', 'Mural UnB'], ['/guias', 'Guias'], ['/monitor-de-vagas', 'Monitor de vagas'], ['/comparar-cursos', 'Comparar cursos'], ['/simulador-pas', 'Simulador de nota do PAS']];
const MEMBER = [['/turmas', 'Turmas'], ['/perfil', 'Meu perfil']];
const DPO_MODES = [['incluir', 'Incluir edição preliminar no destaque (com selo de prévia)'], ['fechados', 'Mostrar apenas anos fechados por padrão']];
const SUMMER_MODES = [['desligado', 'Não contar (mostra só as datas)'], ['todos', 'Contar para todos'], ['turmas', 'Contar só para quem tem turma no verão']];
// a agenda do dia não entra: é o que a tela Início tem de próprio
const HOME_SECTIONS = [['noticias', 'Últimas notícias'], ['lembretes', 'Lembretes'], ['ru', 'Cardápio do RU'], ['semestre', 'Semestre'], ['desempenho', 'Desempenho']];
const CAMPUS_MODES = [['meu', 'No campus do aluno'], ['todos', 'Com todos os campi']];
const SCALE_PRESETS = [80, 85, 90, 95, 100, 110];
const SCALE_MODES = [
    { name: 'ui_scale_auto', label: 'Automático', fallback: 90, hint: 'Segue a largura da tela (padrão 90%).' },
    { name: 'ui_scale_mobile', label: 'Celular', fallback: 85, hint: 'Quando a visualização de celular estiver ativa (padrão 85%).' },
    { name: 'ui_scale_desktop', label: 'Computador', fallback: 100, hint: 'Quando a visualização de computador estiver ativa (padrão 100%).' },
];

const clampScale = (value) => Math.max(75, Math.min(120, Math.round(Number(value) || 90)));

export async function entryView(render) {
    const data = await call('/app-entry');
    const editable = hasPermission('configure');
    const select = (name, options, value) => el('select', { name, disabled: !editable }, options.map(([path, label]) => el('option', { value: path, selected: path === value }, label)));
    const state = {
        ui_scale_auto: data.ui_scale_auto ?? 90,
        ui_scale_mobile: data.ui_scale_mobile ?? 85,
        ui_scale_desktop: data.ui_scale_desktop ?? 100,
    };
    const updaters = [];

    function scaleRow({ name, label, fallback, hint }) {
        const listId = `${name}-ticks`;
        const numberInput = el('input', {
            type: 'number',
            name,
            min: 75,
            max: 120,
            step: 1,
            value: state[name],
            disabled: !editable,
            'aria-label': `Valor personalizado em % para ${label}`,
            // enquanto digita o campo é da pessoa: ajustar a cada tecla transformava 95 em 120
            oninput: (event) => { const typed = Number(event.target.value); if (Number.isInteger(typed) && typed >= 75 && typed <= 120) show(typed); },
            onchange: (event) => set(event.target.value || state[name]),
        });
        const range = el('input', {
            type: 'range',
            min: 75,
            max: 120,
            step: 1,
            list: listId,
            value: state[name],
            class: 'scale-slider',
            disabled: !editable,
            'aria-label': `Barra de proporção para ${label}`,
            oninput: (event) => set(event.target.value),
        });
        const ticks = el('datalist', { id: listId }, SCALE_PRESETS.map((preset) => el('option', { value: preset })));
        const presets = SCALE_PRESETS.map((preset) => el('button', {
            type: 'button',
            disabled: !editable,
            'aria-pressed': String(state[name] === preset),
            onclick: () => set(preset),
        }, `${preset}%`));
        const show = (value) => {
            state[name] = value;
            range.value = String(value);
            presets.forEach((button, index) => button.setAttribute('aria-pressed', String(SCALE_PRESETS[index] === value)));
        };
        const set = (next) => {
            const clamped = clampScale(next);
            numberInput.value = String(clamped);
            show(clamped);
        };
        set(state[name] ?? fallback);
        updaters.push(() => set(fallback));
        return el('div', { class: 'scale-row' },
            el('div', { class: 'scale-top' },
                el('div', {}, el('strong', {}, label), ' ', el('small', { class: 'muted' }, hint)),
                el('label', { class: 'scale-input-wrap' }, numberInput, el('span', {}, '%'))),
            range,
            ticks,
            el('div', { class: 'scale-chips', role: 'group', 'aria-label': `Valores inteiros para ${label}` }, ...presets));
    }

    return [
        pageHeader('Entrada e aparência', 'O que cada pessoa vê ao abrir o app. Vale nos aparelhos em poucos segundos.'),
        el('form', { class: 'panel', onsubmit: async (event) => {
            event.preventDefault();
            const values = new FormData(event.currentTarget);
            try {
                await call('/app-entry', { method: 'PUT', body: JSON.stringify({
                    anonymous_page: values.get('anonymous_page'),
                    logged_page: values.get('logged_page'),
                    ui_scale_auto: Number(values.get('ui_scale_auto')),
                    ui_scale_mobile: Number(values.get('ui_scale_mobile')),
                    ui_scale_desktop: Number(values.get('ui_scale_desktop')),
                    dpo_preliminar_padrao: values.get('dpo_preliminar_padrao'),
                    home_summer_countdown: values.get('home_summer_countdown'),
                    home_hidden: HOME_SECTIONS.map(([key]) => key).filter((key) => !values.has(`home_${key}`)),
                    community_campus: values.get('community_campus'),
                    wrapped_period: data.wrapped_period || 'auto',
                    wrapped_opens: data.wrapped_opens || 'auto',
                    wrapped_closes: data.wrapped_closes || 'auto',
                }) });
                notice('Salvo e registrado na auditoria.');
            } catch (error) {
                notice(error.message, true);
            }
            render();
        } },
        el('h3', {}, 'Página inicial'),
        el('p', { class: 'muted' }, 'Define para onde o app abre diretamente (no servidor e na primeira abertura da aba), sem piscar a tela de Início antes. Navegando depois, o botão Início continua levando ao Início.'),
        el('div', { class: 'grid g2' },
            el('label', { class: 'form-field' }, 'Quem abre sem login (visitantes)', select('anonymous_page', PAGES, data.anonymous_page)),
            el('label', { class: 'form-field' }, 'Quem já entrou (logados)', select('logged_page', [...PAGES, ...MEMBER], data.logged_page))),
        el('h3', {}, 'Dados preliminares do DPO por padrão'),
        el('p', { class: 'muted' }, 'Define o padrão inicial para quem ainda não escolheu em Estatísticas acadêmicas, no Perfil (respeita a bandeira "Exibir edição preliminar do Anuário DPO" em Sistema).'),
        el('label', { class: 'form-field' }, 'Edição preliminar no destaque do DPO', select('dpo_preliminar_padrao', DPO_MODES, data.dpo_preliminar_padrao || 'incluir')),
        el('h3', {}, 'Verão na tela Início'),
        el('p', { class: 'muted' }, 'Antes de as aulas de verão começarem, o cartão do semestre pode mostrar quantos dias faltam. As datas vêm do calendário (ajustáveis em Calendário).'),
        el('label', { class: 'form-field' }, 'Contagem até as aulas de verão', select('home_summer_countdown', SUMMER_MODES, data.home_summer_countdown || 'desligado')),
        el('h3', {}, 'O que aparece na Início'),
        el('p', { class: 'muted' }, 'Desligue o que não quer na primeira tela. A agenda do dia fica sempre. O que for escondido continua na página própria.'),
        ...HOME_SECTIONS.map(([key, label]) => el('label', { class: 'switch' }, el('span', {}, label),
            el('input', { type: 'checkbox', role: 'switch', name: `home_${key}`, checked: !data.home_hidden.includes(key), disabled: !editable, 'aria-label': label }))),
        el('h3', {}, 'Dúvidas e posts'),
        el('p', { class: 'muted' }, 'A lista da Comunidade abre filtrada pelo campus do aluno. Com poucas conversas, abrir com todos evita uma tela vazia. Cada pessoa troca na hora.'),
        el('label', { class: 'form-field' }, 'Campus com que a lista abre', select('community_campus', CAMPUS_MODES, data.community_campus)),
        el('h3', {}, 'Tamanho padrão por visualização'),
        el('p', { class: 'muted' }, 'Proporção inicial do app em cada modo (75% a 120%). Cada pessoa pode ajustar a sua no aparelho.'),
        ...SCALE_MODES.map(scaleRow),
        editable ? el('div', { class: 'toolbar' },
            el('button', { type: 'button', class: 'ghost', onclick: () => updaters.forEach((reset) => reset()) }, 'Restaurar padrões (90% / 85% / 100%)'),
            el('button', { type: 'submit', class: 'primary' }, 'Salvar')) : null),
    ];
}
