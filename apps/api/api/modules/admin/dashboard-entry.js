import { call, el, hasPermission, notice } from './dashboard-core.js';
import { pageHeader } from './dashboard-ui.js';

const PAGES = [['/mais', 'Mais (todas as opções)'], ['/', 'Início'], ['/buscar', 'Buscar'], ['/ru', 'Restaurante Universitário'], ['/comunidade', 'Comunidade'], ['/calendario', 'Calendário'], ['/mural-unb', 'Mural UnB'], ['/guias', 'Guias'], ['/monitor-de-vagas', 'Monitor de vagas']];
const MEMBER = [['/turmas', 'Turmas'], ['/perfil', 'Meu perfil']];
const SCALE_PRESETS = [80, 85, 90, 95, 100, 105, 110];
const SCALE_MODES = [
    { name: 'ui_scale_auto', label: 'Automático', fallback: 90, hint: 'Segue o tamanho da tela do aparelho (padrão 90%).' },
    { name: 'ui_scale_mobile', label: 'Celular', fallback: 85, hint: 'Quando a visualização de celular estiver ativa (padrão 85%).' },
    { name: 'ui_scale_desktop', label: 'Computador', fallback: 100, hint: 'Quando a visualização de computador estiver ativa (padrão 100%).' },
];

const clampScale = (value) => Math.max(75, Math.min(120, Math.round(Number(value) / 5) * 5));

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
        const readout = el('strong', {}, `${state[name]}%`);
        const hidden = el('input', { type: 'hidden', name, value: state[name] });
        const minus = el('button', { type: 'button', class: 'ghost', disabled: !editable, 'aria-label': `Diminuir ${label}`, onclick: () => set(state[name] - 5) }, '−');
        const plus = el('button', { type: 'button', class: 'ghost', disabled: !editable, 'aria-label': `Aumentar ${label}`, onclick: () => set(state[name] + 5) }, '+');
        const presets = SCALE_PRESETS.map((preset) => el('button', {
            type: 'button',
            disabled: !editable,
            'aria-pressed': String(state[name] === preset),
            onclick: () => set(preset),
        }, `${preset}%`));
        const set = (next) => {
            const clamped = clampScale(next);
            state[name] = clamped;
            hidden.value = String(clamped);
            readout.textContent = `${clamped}%`;
            minus.disabled = !editable || clamped <= 75;
            plus.disabled = !editable || clamped >= 120;
            presets.forEach((button, index) => button.setAttribute('aria-pressed', String(SCALE_PRESETS[index] === clamped)));
        };
        set(state[name] ?? fallback);
        updaters.push(() => set(fallback));
        return el('div', { class: 'form-field' },
            el('div', { class: 'fact' }, el('span', {}, label), readout),
            el('div', { class: 'toolbar' },
                minus,
                el('div', { class: 'segmented', role: 'group', 'aria-label': `Proporção ${label}` }, ...presets),
                plus),
            el('small', { class: 'muted' }, hint),
            hidden);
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
                }) });
                notice('Salvo e registrado na auditoria.');
            } catch (error) {
                notice(error.message, true);
            }
            render();
        } },
        el('h3', {}, 'Página inicial'),
        el('p', { class: 'muted' }, 'Vale quando o app é aberto. Navegando, o botão Início continua levando ao Início.'),
        el('div', { class: 'grid g2' },
            el('label', { class: 'form-field' }, 'Quem abre sem login', select('anonymous_page', PAGES, data.anonymous_page)),
            el('label', { class: 'form-field' }, 'Quem já entrou', select('logged_page', [...PAGES, ...MEMBER], data.logged_page))),
        el('h3', {}, 'Tamanho padrão por visualização'),
        el('p', { class: 'muted' }, 'Proporção inicial do app em cada modo (75% a 120%). Cada pessoa pode ajustar a sua no aparelho.'),
        ...SCALE_MODES.map(scaleRow),
        editable ? el('div', { class: 'toolbar' },
            el('button', { type: 'button', class: 'ghost', onclick: () => updaters.forEach((reset) => reset()) }, 'Restaurar padrões (90% / 85% / 100%)'),
            el('button', { type: 'submit', class: 'primary' }, 'Salvar')) : null),
    ];
}
