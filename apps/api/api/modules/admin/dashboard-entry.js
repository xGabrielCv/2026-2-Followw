import { call, el, hasPermission, notice } from './dashboard-core.js';
import { pageHeader } from './dashboard-ui.js';

const PAGES = [['/mais', 'Mais (todas as opções)'], ['/', 'Início'], ['/buscar', 'Buscar'], ['/ru', 'Restaurante Universitário'], ['/comunidade', 'Comunidade'], ['/calendario', 'Calendário'], ['/mural-unb', 'Mural UnB'], ['/guias', 'Guias'], ['/monitor-de-vagas', 'Monitor de vagas'], ['/comparar-cursos', 'Comparar cursos'], ['/simulador-pas', 'Simulador de nota do PAS']];
const MEMBER = [['/turmas', 'Turmas'], ['/perfil', 'Meu perfil']];
const DPO_MODES = [['incluir', 'Incluir edição preliminar no destaque (com selo de prévia)'], ['fechados', 'Mostrar apenas anos fechados por padrão']];
const SCALE_PRESETS = [80, 85, 90, 95, 100, 110];
const SCALE_MODES = [
    { name: 'ui_scale_auto', label: 'Automático', fallback: 90, hint: 'Segue a largura da tela (padrão 90%).' },
    { name: 'ui_scale_mobile', label: 'Celular', fallback: 85, hint: 'Quando a visualização de celular estiver ativa (padrão 85%).' },
    { name: 'ui_scale_desktop', label: 'Computador', fallback: 100, hint: 'Quando a visualização de computador estiver ativa (padrão 100%).' },
];

const clampScale = (value) => Math.max(75, Math.min(120, Math.round(Number(value) || 90)));

const ACCESS = [
    ['multiple_links', 'Escolha de vínculo no login', 'Ligado: quem tem mais de um vínculo na UnB escolhe qual usar ao entrar. A escolha fica só no navegador da pessoa. Desligado: a entrada dessas contas falha, como antes.'],
    ['test_account', 'Conta de teste com dois vínculos', 'Ligado: a matrícula 000000000 com a senha teste123 entra numa conta falsa e vazia, sem consultar o SIGAA, para testar a escolha de vínculo. Nunca funciona em produção.'],
];

function accessPanel(flags, editable) {
    return el('section', { class: 'panel' },
        el('h3', {}, 'Vínculos e conta de teste'),
        ACCESS.map(([key, label, help]) => el('label', { class: 'switch', 'data-help': help },
            el('span', {}, label),
            el('input', {
                type: 'checkbox', role: 'switch', checked: Boolean(flags[key]), disabled: !editable, 'aria-label': label,
                onchange: async (event) => {
                    const input = event.currentTarget;
                    input.disabled = true;
                    try {
                        await call(`/flags/${key}`, { method: 'PUT', body: JSON.stringify({ enabled: input.checked }) });
                        notice(`${label}: ${input.checked ? 'ligado' : 'desligado'}.`);
                    } catch (error) {
                        input.checked = !input.checked;
                        notice(error.message, true);
                    } finally {
                        input.disabled = false;
                    }
                },
            }))),
        el('p', { class: 'muted' }, 'Para testar: ligue as duas opções e entre no app com a matrícula 000000000 e a senha teste123. A conta de teste não tem dados.'));
}

export async function entryView(render) {
    const [data, flags] = await Promise.all([call('/app-entry'), call('/flags')]);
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
            oninput: (event) => set(event.target.value),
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
        const set = (next) => {
            const clamped = clampScale(next);
            state[name] = clamped;
            numberInput.value = String(clamped);
            range.value = String(clamped);
            presets.forEach((button, index) => button.setAttribute('aria-pressed', String(SCALE_PRESETS[index] === clamped)));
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
        el('p', { class: 'muted' }, 'Define o padrão inicial para quem ainda não personalizou em Perfil › Conta (respeita a bandeira "Exibir edição preliminar do Anuário DPO" em Sistema).'),
        el('label', { class: 'form-field' }, 'Edição preliminar no destaque do DPO', select('dpo_preliminar_padrao', DPO_MODES, data.dpo_preliminar_padrao || 'incluir')),
        el('h3', {}, 'Tamanho padrão por visualização'),
        el('p', { class: 'muted' }, 'Proporção inicial do app em cada modo (75% a 120%). Cada pessoa pode ajustar a sua no aparelho.'),
        ...SCALE_MODES.map(scaleRow),
        editable ? el('div', { class: 'toolbar' },
            el('button', { type: 'button', class: 'ghost', onclick: () => updaters.forEach((reset) => reset()) }, 'Restaurar padrões (90% / 85% / 100%)'),
            el('button', { type: 'submit', class: 'primary' }, 'Salvar')) : null),
        accessPanel(flags, editable),
    ];
}
