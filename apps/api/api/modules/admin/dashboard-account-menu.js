// Conta do Perfil: que grupos e opções o aluno vê, em que ordem, com que nome e cor, e onde fica o convite para instalar.
import { call, confirmation, el, hasPermission, notice } from './dashboard-core.js';
import { PAGES, pageHeader } from './dashboard-ui.js';

const COLORS = { green: 'Verde', blue: 'Azul', purple: 'Roxo', amber: 'Amarelo', pink: 'Rosa', gray: 'Cinza' };
const ICONS = {
    edit_profile: 'M4 20l1-4L16 5l3 3L8 19z M14 7l3 3', course: 'M3 9l9-4 9 4-9 4z M7 11v5c3 2 7 2 10 0v-5', documents: 'M7 3h7l4 4v14H7z M10 12h5 M10 16h5',
    recaps: 'M4 12a8 8 0 1 0 3-6 M4 4v4h4 M12 8v4l3 2', statistics: 'M4 4v16h16 M9 16v-4 M13 16V8 M17 16v-6', appearance: 'M12 4a8 8 0 1 0 0 16c2 0 1-3 3-3h2c2 0 3-2 3-5 0-5-4-8-8-8z M8 12h0 M11 8h0 M15 9h0',
    data: 'M12 3l7 3v5c0 5-3 8-7 10-4-2-7-5-7-10V6z M9 12l2 2 4-4', whats_new: 'M4 10v4l11 4V6z M15 9c2 1 2 5 0 6',
};
const INVITE = 'Tenha o Followw na sua tela inicial';
const INVITE_PLACES = [['top', 'Em cima, logo abaixo do nome (padrão)'], ['bottom', 'Embaixo, depois da Conta'], ['off', 'Não mostrar']];
const BEHAVIOR = [
    ['Esconder um grupo', 'Some a linha inteira e tudo o que está dentro dela. Nada é apagado: ao mostrar de novo, volta como estava.'],
    ['Esconder uma opção', 'Some só ela. As outras do mesmo grupo continuam, e a descrição do grupo muda sozinha.'],
    ['Grupo sem nenhuma opção', 'Some sozinho. É o que acontece com Retrospectivas quando o Wrapped e o Recap mensal estão desligados.'],
    ['Quem já mudou uma preferência', 'Continua com a escolha que fez, mesmo sem ver mais a opção. Por isso, Tema e Tamanho da tela costumam ficar à mostra.'],
    ['Compartilhar índices', 'Escondido aqui, continua em Uso de dados: quem já compartilha precisa poder desligar.'],
    ['Uso de dados e Desconectar', 'Sempre à mostra. A política de privacidade indica o caminho até Uso de dados, e sem Desconectar a pessoa ficaria presa na conta.'],
    [INVITE, 'Só aparece para quem ainda não instalou e em navegador que instala o app. Quem fecha o convite não o vê de novo, qualquer que seja o lugar.'],
    ['Quem não entrou na conta', 'Vê no Mais só tema, visualização e tamanho da tela, com as mesmas regras daqui.'],
];

const sentence = (words) => {
    const text = new Intl.ListFormat('pt-BR', { type: 'conjunction' }).format(words);
    return text.charAt(0).toUpperCase() + text.slice(1);
};

const tileIcon = (key, color) => {
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('class', 'icon');
    svg.setAttribute('aria-hidden', 'true');
    const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
    path.setAttribute('d', ICONS[key]);
    svg.append(path);
    return el('i', { class: `account-tile ${color}` }, svg);
};

export async function accountMenuView(render) {
    const { config, defaults, groups, items, notes } = await call('/account-menu');
    const editable = hasPermission('configure');
    const info = { group: Object.fromEntries(groups.map((group) => [group.key, group])), item: Object.fromEntries(items.map((item) => [item.key, item])) };
    const draft = structuredClone(config);
    const saved = JSON.stringify(config);
    const expanded = new Set();
    const scene = { open: true, links: false };
    const list = el('div', { class: 'field-stack' });
    const preview = el('div', { class: 'phone-card account-preview' });
    const status = el('p', { class: 'alert-status', role: 'status' });

    const nameOf = (group) => group.label.trim() || info.group[group.key].label;
    /** As opções que o aluno da prévia veria neste grupo. */
    const seen = (group) => group.items.filter((item) => {
        if (!item.visible) return false;
        const note = notes[item.key];
        if (note?.state === 'off') return false;
        if (item.key === 'switch_link') return scene.links;
        if (item.when === 'open' || (item.key === 'recap' && note?.state === 'depends')) return scene.open;
        return true;
    });
    const summaryOf = (group) => group.description.trim() || sentence(seen(group).map((item) => info.item[item.key].short));

    const drawPreview = () => {
        const shown = draft.groups.filter((group) => group.visible && notes[group.key]?.state !== 'off' && (info.group[group.key].direct || seen(group).length));
        const direct = { edit_profile: 'Foto, nome de exibição e bio', whats_new: 'Veja as atualizações do Followw' };
        const invite = (place) => draft.install_card === place ? el('div', { class: 'account-invite' }, el('b', {}, INVITE), el('small', {}, 'Instalar app')) : null;
        preview.replaceChildren(
            el('div', { class: 'app' }, el('span', {}, 'Perfil'), el('span', {}, 'como o aluno vê')),
            invite('top') || '',
            el('div', { class: 'account-above' }, 'Desempenho e Progresso'),
            el('div', { class: 'app' }, el('span', {}, 'Conta')),
            ...shown.map((group) => el('details', { class: 'account-row' },
                el('summary', {}, tileIcon(group.key, group.color), el('div', {}, el('b', {}, nameOf(group)), el('small', {}, info.group[group.key].direct ? group.description.trim() || direct[group.key] : summaryOf(group)))),
                el('ul', {}, info.group[group.key].direct ? el('li', {}, 'Abre direto, sem opções dentro.') : seen(group).map((item) => el('li', {}, info.item[item.key].label, notes[item.key]?.state === 'paused' ? el('small', {}, ' (pausado)') : null))))),
            el('div', { class: 'account-row account-exit' }, el('b', {}, 'Desconectar')),
            invite('bottom') || '');
        const hidden = draft.groups.length - shown.length;
        status.replaceChildren(
            el('span', {}, `${shown.length} ${shown.length === 1 ? 'grupo à mostra' : 'grupos à mostra'}`),
            hidden ? el('span', {}, `${hidden} fora da tela nesta situação`) : '',
            JSON.stringify(draft) === saved ? '' : el('strong', {}, 'Há mudanças ainda não salvas.'));
    };

    const changed = (label) => {
        draw();
        // a lista foi refeita: o foco volta para o mesmo controle, ou para o vizinho se ele apagou
        const control = [...list.querySelectorAll('[aria-label]')].find((node) => node.getAttribute('aria-label') === label);
        (control?.disabled ? control.parentElement.querySelector('button:not(:disabled)') : control)?.focus();
    };
    const swap = (array, index, offset, label) => {
        [array[index], array[index + offset]] = [array[index + offset], array[index]];
        changed(label);
    };
    const arrows = (array, index, name) => [-1, 1].map((offset) => {
        const label = `${offset < 0 ? 'Subir' : 'Descer'} ${name}`;
        return el('button', { type: 'button', disabled: !editable || index + offset < 0 || index + offset >= array.length, 'aria-label': label, onclick: () => swap(array, index, offset, label) }, offset < 0 ? '↑' : '↓');
    });
    const toggle = (label, checked, onchange, { disabled = false, help } = {}) => el('label', { class: 'switch', 'data-help': help }, el('span', {}, label),
        el('input', { type: 'checkbox', role: 'switch', checked, disabled: !editable || disabled, 'aria-label': label, onchange }));

    /** O que outra página muda nesta linha, com o caminho até ela. */
    const noteLine = (note) => note && el('p', { class: 'muted' }, note.text, ' ', PAGES[note.page] && el('a', { href: `#${note.page}` }, `Abrir ${PAGES[note.page]}`));

    const optionRow = (group, item, index) => {
        const { label, locked, windowed } = info.item[item.key];
        const note = notes[item.key];
        const showing = `Mostrar ${label}`;
        return el('div', { class: 'account-option' },
            el('div', { class: 'switch' },
                el('label', { class: 'inline-check grow', 'data-help': locked ? 'Sempre à mostra: a política de privacidade indica este caminho.' : `Marcado: o aluno vê "${label}" dentro de ${nameOf(group)}.` },
                    el('input', { type: 'checkbox', checked: item.visible, disabled: !editable || locked, 'aria-label': showing, onchange: (event) => { item.visible = event.target.checked; changed(showing); } }), ' ', el('span', {}, label)),
                el('div', { class: 'toolbar' },
                    locked ? null : el('select', { 'aria-label': `Grupo de ${label}`, disabled: !editable, onchange: (event) => {
                        group.items.splice(index, 1);
                        draft.groups.find((other) => other.key === event.target.value).items.push(item);
                        expanded.add(event.target.value);
                        changed(`Grupo de ${label}`);
                    } }, draft.groups.filter((other) => !info.group[other.key].direct).map((other) => el('option', { value: other.key, selected: other === group }, nameOf(other)))),
                    arrows(group.items, index, label))),
            windowed ? el('label', { class: 'inline-check', 'data-help': 'Marcado: fora das datas de abertura, a opção some da Conta, com os períodos anteriores junto. Desmarcado: os anteriores ficam sempre disponíveis.' },
                el('input', { type: 'checkbox', checked: item.when === 'open', disabled: !editable, 'aria-label': `${label}: só enquanto estiver aberto`, onchange: (event) => { item.when = event.target.checked ? 'open' : 'always'; changed(`${label}: só enquanto estiver aberto`); } }), ' Só enquanto estiver aberto') : null,
            locked ? el('p', { class: 'muted' }, 'Sempre à mostra: a política de privacidade indica este caminho.') : null,
            noteLine(note));
    };

    const groupBlock = (group, index) => {
        const { direct, label: standard } = info.group[group.key];
        const locked = group.items.some((item) => info.item[item.key].locked);
        const note = notes[group.key];
        const chosen = group.items.filter((item) => item.visible);
        const live = chosen.filter((item) => notes[item.key]?.state !== 'off').length;
        const badge = !group.visible ? ['', 'Escondido']
            : note?.state === 'off' ? ['warn', 'Sem texto agora']
                : direct ? ['ok', 'À mostra']
                    : live ? ['ok', `${live} de ${group.items.length}`]
                        : ['warn', chosen.length ? 'Some: tudo desligado' : 'Some: nada à mostra'];
        const showing = `Mostrar o grupo ${nameOf(group)}`;
        const field = (title, control, help) => el('label', { class: 'form-field', 'data-help': help }, title, control);
        return el('details', { class: 'alert-version account-group', open: expanded.has(group.key), ontoggle: (event) => {
            if (!event.currentTarget.isConnected) return;
            if (event.currentTarget.open) expanded.add(group.key);
            else expanded.delete(group.key);
        } },
        el('summary', {}, tileIcon(group.key, group.color), el('strong', {}, standard), el('small', { class: `badge ${badge[0]}` }, badge[1]), nameOf(group) !== standard ? el('small', { class: 'muted' }, `aparece como "${nameOf(group)}"`) : null),
        noteLine(note),
        toggle(showing, group.visible, (event) => { group.visible = event.target.checked; changed(showing); }, { disabled: locked, help: locked ? 'Este grupo tem Uso de dados, que precisa continuar à mostra.' : 'Desligado: some a linha e tudo o que está dentro dela.' }),
        el('div', { class: 'toolbar' }, el('span', { class: 'muted' }, 'Posição na lista'), arrows(draft.groups, index, nameOf(group))),
        el('div', { class: 'account-fields' },
            field('Nome do grupo', el('input', { type: 'text', maxlength: 32, value: group.label, placeholder: standard, disabled: !editable, oninput: (event) => { group.label = event.target.value; drawPreview(); } }), 'Até 32 letras. Vazio usa o nome padrão.'),
            field('Cor do ícone', el('select', { disabled: !editable, onchange: (event) => { group.color = event.target.value; draw(); } }, Object.entries(COLORS).map(([key, name]) => el('option', { value: key, selected: key === group.color }, name))), 'Vale para o ícone da linha e os de dentro da janela.'),
            field('Descrição do grupo', el('input', { type: 'text', maxlength: 70, value: group.description, placeholder: direct ? 'Texto padrão' : 'Lista do que há dentro', disabled: !editable, oninput: (event) => { group.description = event.target.value; drawPreview(); } }), 'Até 70 letras. Vazio lista sozinho o que está à mostra, e acompanha o que você esconder.')),
        direct ? el('p', { class: 'muted' }, 'Esta linha abre direto, sem opções dentro.') : el('div', { class: 'field-stack' }, el('h4', {}, 'Opções dentro do grupo'),
            group.items.length ? group.items.map((item, position) => optionRow(group, item, position)) : el('p', { class: 'muted' }, 'Nenhuma opção aqui. Traga uma de outro grupo pela lista ao lado dela.')));
    };

    function draw() {
        list.replaceChildren(...draft.groups.map(groupBlock));
        drawPreview();
    }

    const paint = (pick) => () => { for (const group of draft.groups) group.color = pick(group); draw(); };
    const standardColor = (group) => defaults.groups.find((other) => other.key === group.key).color;
    const action = (label, help, onclick) => el('button', { type: 'button', disabled: !editable, 'data-help': help, onclick }, label);
    const sceneSwitch = (key, label, help) => el('label', { class: 'inline-check', 'data-help': help }, el('input', { type: 'checkbox', checked: scene[key], onchange: (event) => { scene[key] = event.target.checked; drawPreview(); } }), ` ${label}`);
    draw();

    return [
        pageHeader('Conta do Perfil', 'O que o aluno encontra no Perfil: grupos, opções, ordem, nomes e cores da Conta, e onde fica o convite para instalar o app.'),
        el('form', { class: 'field-stack', onsubmit: async (event) => {
            event.preventDefault();
            const submit = event.submitter;
            if (submit) submit.disabled = true;
            try {
                await call('/account-menu', { method: 'PUT', body: JSON.stringify(draft) });
                notice('Conta do Perfil salva. O app muda em poucos segundos.');
                render();
            } catch (error) {
                notice(error.message, true);
                if (submit) submit.disabled = false;
            }
        } },
        el('div', { class: 'grid top account-layout' },
            el('div', { class: 'grid' }, el('section', { class: 'panel' },
                el('h3', {}, INVITE),
                el('p', { class: 'muted' }, 'O cartão com o botão Instalar app. Muda só o lugar dele no Perfil.'),
                el('label', { class: 'form-field' }, 'Onde o convite aparece',
                    el('select', { disabled: !editable, 'aria-label': 'Onde o convite aparece', onchange: (event) => { draft.install_card = event.target.value; drawPreview(); } },
                        INVITE_PLACES.map(([value, name]) => el('option', { value, selected: draft.install_card === value }, name))))),
            el('section', { class: 'panel' },
                el('h3', {}, 'Grupos e opções'),
                el('p', { class: 'muted' }, 'Abra um grupo para esconder, mudar a ordem, trocar o nome ou mover uma opção para outro lugar.'),
                el('div', { class: 'toolbar' },
                    action('Mostrar tudo', 'Marca todos os grupos e todas as opções.', () => { for (const group of draft.groups) { group.visible = true; for (const item of group.items) item.visible = true; } draw(); }),
                    action('Cores por assunto', 'Verde para você e o curso, roxo para retrospectivas e estatísticas, azul para o aplicativo.', paint(standardColor)),
                    action('Uma cor só', 'Todos os ícones em verde, a cor do Followw.', paint(() => 'green'))),
                list)),
            el('section', { class: 'panel account-side' },
                el('h3', {}, 'Como fica no app'),
                el('div', { class: 'toolbar' },
                    sceneSwitch('open', 'Retrospectivas abertas', 'Só muda a prévia: mostra a Conta dentro ou fora das datas do Wrapped e do Recap mensal.'),
                    sceneSwitch('links', 'Aluno com dois vínculos', 'Só muda a prévia: mostra a Conta de quem pode trocar de vínculo.')),
                preview, status)),
        editable ? el('div', { class: 'toolbar' },
            el('button', { type: 'submit', class: 'primary' }, 'Salvar configuração'),
            el('button', { type: 'button', 'data-help': 'Volta grupos, ordem, nomes, cores, o que aparece e o lugar do convite ao original.', onclick: async () => {
                if (!await confirmation('Restaurar a Conta?', 'Grupos, ordem, nomes, cores, visibilidade e o lugar do convite voltam ao padrão para todos os alunos.', { label: 'Restaurar' })) return;
                try {
                    await call('/account-menu', { method: 'DELETE' });
                    notice('Conta do Perfil no padrão.');
                    render();
                } catch (error) {
                    notice(error.message, true);
                }
            } }, 'Restaurar o padrão')) : null),
        el('section', { class: 'panel' },
            el('h3', {}, 'O que acontece em cada mudança'),
            BEHAVIOR.map(([name, how]) => el('details', { class: 'alert-version' }, el('summary', {}, name), el('p', {}, how)))),
    ];
}
