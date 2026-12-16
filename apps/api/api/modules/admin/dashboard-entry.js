import { call, el, hasPermission, notice } from './dashboard-core.js';
import { pageHeader } from './dashboard-ui.js';

const PAGES = [['/mais', 'Mais (todas as opções)'], ['/', 'Início'], ['/buscar', 'Buscar'], ['/ru', 'Restaurante Universitário'], ['/comunidade', 'Comunidade'], ['/calendario', 'Calendário'], ['/mural-unb', 'Mural UnB'], ['/guias', 'Guias'], ['/monitor-de-vagas', 'Monitor de vagas']];
const MEMBER = [['/turmas', 'Turmas'], ['/perfil', 'Meu perfil']];

export async function entryView(render) {
    const data = await call('/app-entry');
    const editable = hasPermission('configure');
    const select = (name, options, value) => el('select', { name, disabled: !editable }, options.map(([path, label]) => el('option', { value: path, selected: path === value }, label)));
    const scale = el('input', { name: 'ui_scale', type: 'range', min: 80, max: 120, step: 5, value: data.ui_scale, disabled: !editable });
    const shown = el('strong', {}, `${data.ui_scale}%`);
    scale.addEventListener('input', () => { shown.textContent = `${scale.value}%`; });
    return [
        pageHeader('Entrada e aparência', 'O que cada pessoa vê ao abrir o app. Vale nos aparelhos em poucos segundos.'),
        el('form', { class: 'panel', onsubmit: async (event) => {
            event.preventDefault();
            const values = new FormData(event.currentTarget);
            try {
                await call('/app-entry', { method: 'PUT', body: JSON.stringify({ anonymous_page: values.get('anonymous_page'), logged_page: values.get('logged_page'), ui_scale: Number(values.get('ui_scale')) }) });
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
        el('h3', {}, 'Tamanho padrão'),
        el('label', { class: 'form-field' }, 'Proporção da tela do app', scale, el('small', { class: 'muted' }, shown, ' · cada pessoa pode mudar a sua no perfil.')),
        editable ? el('button', { type: 'submit', class: 'primary' }, 'Salvar') : null),
    ];
}
