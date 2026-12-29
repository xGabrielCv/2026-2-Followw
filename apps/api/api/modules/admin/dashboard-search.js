// Busca avançada: encontra páginas e opções do painel e leva até elas.
import { el } from './dashboard-core.js';
import { HELP } from './dashboard-help.js';
import { PAGES, pageHeader } from './dashboard-ui.js';

// Primeira opção de cada grupo da lista de explicações e a página onde ela fica.
const GROUPS = [
    ['Visão geral', 'overview'], ['Aprovação de envios', 'approvals'], ['Rede', 'network'], ['Exibição do aviso', 'whatsnew'],
    ['Origem do acesso', 'network'], ['Dados pessoais', 'approvals'], ['Dúvidas e posts', 'support'],
    ['Alunos ativos hoje', 'overview'], ['Métrica', 'usage'], ['Notas das avaliações', 'breakdown'],
    ['Semestre e período', 'seatmonitor'], ['Endereço e prazo', 'devices'], ['Testar notificações', 'devices'], ['Aparelhos na sua rede', 'devices'], ['Página inicial', 'entry'], ['Tamanho padrão', 'entry'],
    ['Saúde e latência', 'system'], ['Proteções do servidor', 'system'], ['Exportar meus dados e transparência (ligar e desligar)', 'system'], ['Barrar enquanto a lista do Brasil não chegar', 'network'], ['Atestado, notas, histórico e carteirinha (ligar e desligar)', 'system'], ['Aviso "O que há de novo"', 'whatsnew'], ['Avisos de atualização e lembretes', 'updatepopups'],
    ['Buscar no painel', 'search'], ['Ativar lembretes', 'system'],
    ['Pedidos agora (em andamento)', 'operations'], ['Fonte', 'sync'], ['Denúncias e pedidos de exclusão', 'moderation'],
    ['Pseudônimo', 'accounts'], ['Conta administrativa', 'audit'], ['Fotos de achados e perdidos', 'limits'],
    ['Central da comunidade', 'community'], ['Links do app', 'links'], ['Deploy', 'deploy'], ['Notificações', 'notify'], ['Wrapped', 'wrapped'], ['Recap mensal', 'recap'], ['Vínculos', 'vinculos'], ['Matrizes', 'curricula'],
];
const SECTIONS = {
    overview: 'Acompanhamento', usage: 'Acompanhamento', operations: 'Acompanhamento', breakdown: 'Acompanhamento', sync: 'Acompanhamento', seatmonitor: 'Matrícula extraordinária',
    community: 'Comunidade', moderation: 'Comunidade', approvals: 'Comunidade', data: 'Comunidade', whatsnew: 'Comunidade', updatepopups: 'Comunidade', support: 'Comunidade', wrapped: 'Comunidade', recap: 'Comunidade', vinculos: 'Instalação',
    accounts: 'Instalação', system: 'Instalação', network: 'Instalação', audit: 'Instalação', logs: 'Instalação', limits: 'Instalação',
    devices: 'Instalação', entry: 'Instalação', demo: 'Instalação', database: 'Instalação', security: 'Instalação', search: 'Instalação',
    links: 'Instalação', deploy: 'Instalação', notify: 'Instalação', curricula: 'Instalação',
};

const norm = (text) => text.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

function index() {
    const byTitle = new Map(Object.entries(PAGES).map(([view, title]) => [title, view]));
    const items = [];
    let view = 'overview';
    for (const [name, help] of Object.entries(HELP)) {
        const group = GROUPS.find(([first]) => first === name);
        if (group) view = group[1];
        const page = byTitle.get(name);
        items.push({ kind: page ? 'Página' : 'Opção', name, help, view: page || view });
    }
    return items;
}

export function searchView(go) {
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
        const shown = found.slice(0, 40);
        results.replaceChildren(
            el('p', { class: 'muted' }, words.length || kind.value || section.value ? `${found.length} resultado${found.length === 1 ? '' : 's'}${found.length > shown.length ? ' (mostrando os 40 primeiros)' : ''}` : 'Digite para buscar. Use os filtros para limitar.'),
            ...shown.map((item) => el('button', { type: 'button', class: 'search-hit', onclick: () => go(item.view) },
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
