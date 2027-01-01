// Busca avançada: encontra páginas e opções do painel e leva até elas.
import { el, notice } from './dashboard-core.js';
import { FLAG_INFO, HELP_BY_PAGE } from './dashboard-help.js';
import { caption, PAGES, pageHeader, TARGETS } from './dashboard-ui.js';

const SECTIONS = {
    overview: 'Acompanhamento', usage: 'Acompanhamento', operations: 'Acompanhamento', breakdown: 'Acompanhamento', sync: 'Acompanhamento', seatmonitor: 'Matrícula extraordinária',
    community: 'Comunidade', moderation: 'Comunidade', approvals: 'Comunidade', data: 'Comunidade', whatsnew: 'Comunidade', updatepopups: 'Comunidade', accountmenu: 'Comunidade', support: 'Comunidade', wrapped: 'Comunidade', recap: 'Comunidade', vinculos: 'Instalação',
    accounts: 'Instalação', system: 'Instalação', network: 'Instalação', audit: 'Instalação', logs: 'Instalação', limits: 'Instalação',
    devices: 'Instalação', entry: 'Instalação', restaurant: 'Instalação', demo: 'Instalação', database: 'Instalação', security: 'Instalação', search: 'Instalação',
    links: 'Instalação', deploy: 'Instalação', notify: 'Instalação', curricula: 'Instalação',
};

const norm = (text) => text.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

const menuButton = (view) => document.querySelector(`nav [data-view="${view}"]`);

// "Minhas sessões ativas (3)" é a opção "Minhas sessões ativas"
const plain = (node) => caption(node).replace(/\s*\(\d+.*\)$/, '');

/** Abre a página e leva os olhos até a opção: rola até ela, abre o grupo onde está e destaca por um instante. */
function open(item) {
    menuButton(item.view).click();
    if (item.kind === 'Página') return;
    let tries = 0;
    const visited = new Set();
    const look = () => {
        if (location.hash !== `#${item.view}`) return; // saiu da página enquanto ela carregava
        const main = document.querySelector('#main');
        const ready = main.dataset.view === item.view && main.ariaBusy !== 'true';
        const node = ready && [...main.querySelectorAll(`${TARGETS}, strong, button`)].find((candidate) => caption(candidate) === item.name || plain(candidate) === item.name);
        if (!node) {
            // página em abas só monta a que está aberta: passa pelas outras até achar
            const tab = ready && [...main.querySelectorAll('[data-page-tab]')].find((button) => button.ariaPressed !== 'true' && !visited.has(button.dataset.pageTab));
            if (tab) { visited.add(tab.dataset.pageTab); tab.click(); }
            if (++tries < 40) setTimeout(look, ready && !tab ? 100 : 60);
            else notice(`"${item.name}" aparece aqui só quando há o que mostrar, ou dentro de uma janela desta página.`);
            return;
        }
        if (node.closest('.section-nav')) { node.click(); return; } // atalho da própria página: já rola até a parte
        for (let group = node.closest('details'); group; group = group.parentElement?.closest('details')) group.open = true;
        node.scrollIntoView({ block: 'center' });
        node.classList.add('found');
        setTimeout(() => node.classList.remove('found'), 2500);
    };
    look();
}

/** Tudo que dá para achar, só nas páginas que esta conta pode abrir. */
function index() {
    const items = [];
    for (const [view, title] of Object.entries(PAGES)) {
        if (!menuButton(view) || menuButton(view).hidden) continue;
        for (const [name, help] of Object.entries(HELP_BY_PAGE[view] || {})) items.push({ kind: name === title ? 'Página' : 'Opção', name, help, view });
        if (view === 'system') for (const [name, help] of Object.values(FLAG_INFO)) if (!Object.hasOwn(HELP_BY_PAGE.system, name)) items.push({ kind: 'Opção', name, help, view });
    }
    return items;
}

export function searchView() {
    const items = index();
    const query = el('input', { type: 'search', placeholder: 'Ex.: grupo, backup, bloquear, semestre…', 'aria-label': 'Palavras a buscar', autofocus: true });
    const kind = el('select', { 'aria-label': 'Onde procurar' }, [['', 'Páginas e opções'], ['Página', 'Só páginas'], ['Opção', 'Só opções']].map(([value, label]) => el('option', { value }, label)));
    const section = el('select', { 'aria-label': 'Seção' }, [['', 'Todas as seções'], ...[...new Set(Object.values(SECTIONS))].map((value) => [value, value])].map(([value, label]) => el('option', { value }, label)));
    const exact = el('input', { type: 'checkbox' });
    const results = el('div', { class: 'search-results', role: 'status' });
    const run = () => {
        const words = norm(query.value).split(/\s+/).filter(Boolean);
        const found = items.filter((item) => {
            if (kind.value && item.kind !== kind.value) return false;
            if (section.value && SECTIONS[item.view] !== section.value) return false;
            const text = norm(item.name + ' ' + item.help);
            if (exact.checked) return norm(item.name).includes(norm(query.value).trim());
            return words.every((word) => text.includes(word));
        });
        // primeiro o nome igual ao que foi escrito, depois o nome parecido, por fim o que só aparece na explicação
        const phrase = norm(query.value).trim();
        const rank = (item) => { const name = norm(item.name); return name.startsWith(phrase) ? 0 : name.includes(phrase) ? 1 : words.every((word) => name.includes(word)) ? 2 : 3; };
        if (phrase) found.sort((a, b) => rank(a) - rank(b));
        const shown = found.slice(0, 40);
        results.replaceChildren(
            el('p', { class: 'muted' }, words.length || kind.value || section.value ? `${found.length} resultado${found.length === 1 ? '' : 's'}${found.length > shown.length ? ' (mostrando os 40 primeiros)' : ''}` : 'Digite para buscar. Use os filtros para limitar.'),
            ...shown.map((item) => el('button', { type: 'button', class: 'search-hit', onclick: () => open(item) },
                el('strong', {}, item.name),
                el('span', { class: 'muted' }, `${item.kind} · ${SECTIONS[item.view] || ''} · ${PAGES[item.view] || ''}`),
                el('span', {}, item.help))));
    };
    for (const control of [query, kind, section, exact]) control.addEventListener('input', run);
    run();
    const form = el('form', { class: 'panel alert-settings', onsubmit: (event) => event.preventDefault() },
        el('h3', {}, 'Buscar no painel'),
        el('p', { class: 'muted' }, 'Procura no nome e na explicação de cada página e opção. Toque num resultado para abrir a página onde ele fica.'),
        el('div', { class: 'grid g2' },
            el('label', { class: 'form-field' }, 'Palavras a buscar', query),
            el('label', { class: 'form-field' }, 'Onde procurar', kind)),
        el('div', { class: 'grid g2' },
            el('label', { class: 'form-field' }, 'Seção', section),
            el('label', { class: 'switch' }, el('span', {}, 'Só no nome (frase exata)'), exact)),
        results);
    return [pageHeader('Buscar no painel', 'Encontre uma opção, uma página ou uma explicação.'), form];
}
