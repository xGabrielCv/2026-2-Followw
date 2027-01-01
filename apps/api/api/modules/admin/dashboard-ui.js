import { el, notice } from './dashboard-core.js';
import { helpText } from './dashboard-help.js';

export const fmt = (n) => (n === null || n === undefined ? '—' : new Intl.NumberFormat('pt-BR').format(n));
export const bytes = (n) => { const u = ['B', 'KB', 'MB', 'GB', 'TB']; let i = 0; while (n >= 1024 && i < u.length - 1) { n /= 1024; i++; } return `${n.toFixed(i ? 1 : 0).replace('.', ',')} ${u[i]}`; };
export const day = (iso) => (iso ? String(iso).slice(0, 10).split('-').reverse().join('/') : '—');

const svg = (tag, attrs = {}, ...children) => {
    const node = document.createElementNS('http://www.w3.org/2000/svg', tag);
    for (const [key, value] of Object.entries(attrs)) node.setAttribute(key, value);
    node.append(...children);
    return node;
};

const ICONS = {
    overview: 'M3 12l9-8 9 8M5 10v10h5v-6h4v6h5V10', usage: 'M4 19V5M4 19h16M8 15l3-4 3 2 5-7',
    operations: 'M3 12h4l3-8 4 16 3-8h4', breakdown: 'M12 3v9h9M12 3a9 9 0 1 0 9 9',
    sync: 'M20 7a8 8 0 0 0-14-2L4 7m0-4v4h4M4 17a8 8 0 0 0 14 2l2-2m0 4v-4h-4',
    curricula: 'M5 3h5v5H5zM14 16h5v5h-5zM5 16h5v5H5zM7.5 8v8M7.5 12h9v4',
    links: 'M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1',
    entry: 'M3 5h18v14H3zM3 9h18',
    community: 'M4 5h16v11H8l-4 4zM8 9h8M8 12h5',
    notify: 'M6 17h12l-1.5-2V10a4.5 4.5 0 0 0-9 0v5L6 17zM10 20h4',
    deploy: 'M12 3c4 2 6 6 5 11l-3 3h-4l-3-3C6 9 8 5 12 3zM9 17l-3 4M15 17l3 4M12 9h.01',
    devices: 'M7 3h10v18H7zM11 18h2',
    seatmonitor: 'M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9M10 21a2 2 0 0 0 4 0',
    moderation: 'M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6zM9 12l2 2 4-4',
    approvals: 'M4 13h4l2 3h4l2-3h4M4 13l3-8h10l3 8v6H4z',
    whatsnew: 'M12 3l2.5 5.5L20 9l-4 4 1 6-5-3-5 3 1-6-4-4 5.5-.5z',
    wrapped: 'M12 3a9 9 0 1 0 9 9M12 7v5l3 2M17 3l4 0 0 4',
    accountmenu: 'M12 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8 M4 21c0-4 3-6 8-6 M15 18h6 M18 15v6',
    recap: 'M4 6h16v14H4z M4 10h16 M8 3v4 M16 3v4 M8 14h8',
    vinculos: 'M9 8a3 3 0 1 0 0-.1 M3 20c0-4 3-6 6-6s6 2 6 6 M17 6a2.5 2.5 0 1 0 0-.1 M16 13c3 0 5 2 5 5',
    restaurant: 'M7 3v8 M4 3v5a3 3 0 0 0 6 0V3 M7 11v10 M17 3c-2 1-3 4-3 7h3 M17 3v18',
    updatepopups: 'M12 2a6 6 0 00-6 6v4l-2 3h16l-2-3V8a6 6 0 00-6-6zm-2 17a2 2 0 004 0z',
    network: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM3 12h18M12 3c3 3 3 15 0 18M12 3c-3 3-3 15 0 18',
    data: 'M4 6h16M4 12h16M4 18h10', support: 'M4 5h16v11H9l-5 4z',
    accounts: 'M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM2 21c0-4 3-6 7-6s7 2 7 6M17 4a4 4 0 0 1 0 7M18 15c3 .5 4 2.5 4 6',
    system: 'M4 4h16v6H4zM4 14h16v6H4zM8 7h.01M8 17h.01', audit: 'M7 3h10l2 3v15H5V6zM8 11h8M8 15h8',
    logs: 'M4 5h16v14H4zM7 9l3 3-3 3M13 15h4', limits: 'M4 7h10M18 7h2M4 17h2M10 17h10M16 5v4M8 15v4',
    demo: 'M9 3h6M10 3v6l-5 9a2 2 0 0 0 2 3h10a2 2 0 0 0 2-3l-5-9V3', database: 'M4 6c0-4 16-4 16 0s-16 4-16 0v12c0 4 16 4 16 0V6M4 12c0 4 16 4 16 0',
    search: 'M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14zM20 20l-4-4',
    security: 'M6 10h12v11H6zM8 10V7a4 4 0 0 1 8 0v3', theme: 'M21 13A9 9 0 1 1 11 3a7 7 0 0 0 10 10z', logout: 'M10 4H5v16h5M15 8l4 4-4 4M19 12H9',
};

export const PAGES = {
    overview: 'Visão geral', usage: 'Uso e estatísticas', operations: 'Operações e atividade', breakdown: 'Distribuições', sync: 'Sincronização e catálogos', curricula: 'Matrizes curriculares', links: 'Links do app', deploy: 'Deploy', notify: 'Notificações', seatmonitor: 'Monitor de vagas', devices: 'Outros aparelhos', entry: 'Entrada e aparência',
    community: 'Central da comunidade', moderation: 'Moderação', approvals: 'Aprovação de envios', data: 'Conteúdo compartilhado', support: 'Chamados de suporte', accounts: 'Equipe administrativa', system: 'Sistema e armazenamento',
    whatsnew: 'Novidades', updatepopups: 'Avisos de atualização', accountmenu: 'Conta do Perfil', wrapped: 'Wrapped', recap: 'Recap mensal', vinculos: 'Vínculos', restaurant: 'Restaurante universitário', network: 'Rede', audit: 'Auditoria', logs: 'Registros técnicos', limits: 'Limites da comunidade', demo: 'Dados de demonstração', database: 'Banco de dados · CloudBeaver Community', security: 'Segurança da administração', search: 'Buscar no painel',
};

export function installIcons() {
    for (const button of document.querySelectorAll('nav [data-view], nav #theme, nav #logout')) {
        const path = ICONS[button.dataset.view || button.id];
        if (path) button.prepend(svg('svg', { class: 'icon', viewBox: '0 0 24 24', 'aria-hidden': 'true' }, svg('path', { d: path })));
        const help = helpText(PAGES[button.dataset.view], button.dataset.view);
        if (help) {
            button.setAttribute('aria-description', help);
            button.append(el('span', { class: 'help', 'aria-hidden': 'true', 'data-help': help }));
        }
    }
}

// ---- Balão de explicação ----

let bubble;
let owner;

function hideHelp() {
    owner = undefined;
    if (bubble?.matches(':popover-open')) bubble.hidePopover();
}

function showHelp(mark) {
    if (!bubble) {
        bubble = el('div', { id: 'help-bubble', popover: 'manual', role: 'tooltip' });
        document.body.append(bubble);
    }
    owner = mark;
    bubble.textContent = mark.dataset.help;
    // Reabre para ficar acima de uma janela modal aberta depois.
    if (bubble.matches(':popover-open')) bubble.hidePopover();
    bubble.showPopover();
    const at = mark.getBoundingClientRect();
    const size = bubble.getBoundingClientRect();
    const beside = at.right + 10 + size.width <= innerWidth - 8;
    const rawLeft = beside ? at.right + 10 : at.left - size.width / 2;
    const left = Math.max(8, Math.min(rawLeft, innerWidth - size.width - 8));
    const fitsBelow = at.bottom + 8 + size.height <= innerHeight - 8;
    const rawTop = beside ? at.top - 8 : fitsBelow ? at.bottom + 8 : at.top - size.height - 8;
    bubble.style.left = `${left}px`;
    bubble.style.top = `${Math.max(8, Math.min(rawTop, innerHeight - size.height - 8))}px`;
}

const mark = (event) => event.target instanceof Element ? event.target.closest('.help') : null;

function installHelpEvents() {
    document.addEventListener('mouseover', (event) => { const found = mark(event); if (found) showHelp(found); });
    document.addEventListener('mouseout', (event) => { if (mark(event)) hideHelp(); });
    // No toque não há "passar por cima": o clique mostra o balão sem acionar a opção ao lado.
    document.addEventListener('click', (event) => {
        const found = mark(event);
        if (!found) return void (owner && hideHelp());
        event.preventDefault();
        event.stopPropagation();
        showHelp(found);
    }, true);
    document.addEventListener('keydown', (event) => { if (event.key === 'Escape') hideHelp(); });
    addEventListener('scroll', hideHelp, true);
}

export const TARGETS = 'h1, h2, h3, h4, label, summary, th, .tile .label, .fact > span, [data-help]';

/** O nome visível da opção, sem o conteúdo do campo nem textos de apoio. */
export function caption(node) {
    const parts = [...node.childNodes].filter((child) => child.nodeType === Node.TEXT_NODE || (child.nodeType === Node.ELEMENT_NODE && ['SPAN', 'STRONG'].includes(child.tagName) && !child.classList.contains('help')));
    return parts.map((child) => (child.nodeType === Node.TEXT_NODE ? child.textContent : child.childNodes[0]?.textContent || '')).join(' ').replace(/\s+/g, ' ').trim();
}

function helpFor(node) {
    const page = location.hash.slice(1);
    return node.dataset.help || helpText(caption(node), page) || helpText(caption(node).replace(/\s*\(\d+.*\)$/, ''), page);
}

function addHelp(node) {
    if (node.querySelector(':scope > .help, :scope > span > .help')) return;
    const text = helpFor(node);
    if (!text) return;
    const badge = el('span', { class: 'help', 'aria-hidden': 'true', 'data-help': text });
    const control = node.matches('label') ? node.querySelector('input, select, textarea') : null;
    (control || node).setAttribute('aria-description', text);
    // Ao lado do nome: antes do campo, quando o rótulo envolve um.
    const nested = node.querySelector(':scope > span:not(.help)');
    if (control && control.type !== 'checkbox' && control.type !== 'radio') {
        // Nome e bolinha na mesma linha, acima do campo.
        const title = el('span', { class: 'cap' });
        while (node.firstChild && !(node.firstChild === control || node.firstChild.contains?.(control))) title.append(node.firstChild);
        title.append(badge);
        node.prepend(title);
    } else if (node.classList.contains('switch') && nested) nested.append(badge);
    else node.append(badge);
}

/** No celular cada linha vira um cartão; para isso a célula precisa saber o nome da coluna. */
function labelCells(table) {
    const names = [...table.querySelectorAll('thead th')].map(caption);
    if (!names.length) return;
    table.classList.add('stack');
    for (const row of table.querySelectorAll('tbody tr')) {
        [...row.cells].forEach((cell, index) => { if (names[index]) cell.dataset.label = names[index]; });
    }
}

/** A tabela que não cabe rola: o teclado precisa chegar nela, e o leitor de tela, saber o que é. */
function nameScroller(box) {
    if (box.hasAttribute('tabindex')) return;
    const headings = (scope) => [...(box.parentElement?.closest(scope)?.querySelectorAll('h1, h2, h3, h4, summary') || [])]
        .filter((node) => node.compareDocumentPosition(box) & Node.DOCUMENT_POSITION_FOLLOWING).at(-1);
    const heading = headings('.panel, details, dialog') || headings('main, dialog');
    box.tabIndex = 0;
    box.setAttribute('role', 'region');
    box.setAttribute('aria-label', (heading && caption(heading)) || 'Tabela');
}

export function decorate(root) {
    for (const table of root.querySelectorAll('table')) labelCells(table);
    for (const box of root.querySelectorAll('.table-scroll')) nameScroller(box);
    for (const node of root.querySelectorAll(TARGETS)) {
        if (node.classList.contains('help')) continue;
        addHelp(node);
    }
}

export function installDecorator() {
    installHelpEvents();
    let pending = false;
    const roots = ['#main', '#drawer', '#confirmation'].map((id) => document.querySelector(id));
    const observer = new MutationObserver(() => {
        if (pending) return;
        pending = true;
        queueMicrotask(() => { pending = false; hideHelp(); roots.forEach(decorate); });
    });
    for (const root of roots) observer.observe(root, { childList: true, subtree: true });
}

// ---- Blocos de tela ----

/** O navegador nega a cópia sem permissão ou fora de HTTPS: o texto continua na tela para selecionar. */
export async function copyText(text, done) {
    try {
        await navigator.clipboard.writeText(text);
        notice(done);
    } catch {
        notice('Não consegui copiar; selecione o texto.', true);
    }
}

/** Opções que só valem com outra ligada: ficam apagadas, em vez de se perderem em silêncio ao salvar. */
export function needs(main, ...options) {
    const sync = () => {
        for (const option of options) {
            option.disabled = !main.checked;
            if (!main.checked) option.checked = false;
        }
    };
    main.addEventListener('change', sync);
    sync();
}

/** Opções que não valem juntas: marcar uma desmarca as outras. */
export function oneOf(...options) {
    for (const option of options) option.addEventListener('change', () => {
        if (option.checked) for (const other of options) if (other !== option) other.checked = false;
    });
}

export function pageHeader(title, description, ...actions) {
    return el('header', { class: 'page-heading' },
        el('div', { class: 'grow' }, el('h2', {}, title), description ? el('p', { class: 'muted' }, description) : null),
        actions.length ? el('div', { class: 'toolbar' }, ...actions) : null);
}

export function tile(label, value, { warn = false, hint = '' } = {}) {
    return el('div', { class: `panel tile${warn ? ' warn' : ''}` },
        el('div', { class: 'label' }, label),
        el('div', { class: 'value' }, value),
        hint ? el('div', { class: 'hint' }, hint) : null);
}

export function meter(label, used, total, detail) {
    const percent = Math.min(100, used / Math.max(total, 1) * 100);
    return el('div', { class: 'meter-row' },
        el('div', { class: 'meter-head' }, el('span', { 'data-help': helpText(label, location.hash.slice(1)) }, label), el('strong', {}, `${percent.toFixed(0)}%`)),
        el('div', { class: `meter${percent > 85 ? ' danger' : ''}` }, el('span', { widthPercent: percent.toFixed(1) })),
        el('small', { class: 'muted' }, detail));
}

export function sectionNav(sections) {
    return el('nav', { class: 'section-nav', 'aria-label': 'Ir para uma parte desta página' },
        sections.filter(([, node]) => node).map(([label, node]) => el('button', { type: 'button', onclick: () => node.scrollIntoView({ behavior: 'smooth', block: 'start' }) }, label)));
}

// ---- Gráficos ----

const shortLabel = (label) => (/^\d{4}-\d{2}-\d{2}$/.test(label) ? day(label).slice(0, 5) : label);

/** Gráfico com troca entre barras e linha; o número do ponto apontado aparece no topo. */
export function chart(labels, values, { unit = '', height = 220, name = 'Gráfico', types = true, summary = '' } = {}) {
    const total = values.reduce((sum, value) => sum + value, 0);
    const readout = el('div', { class: 'chart-readout', 'aria-live': 'off' });
    const rest = () => readout.replaceChildren(...(summary ? [el('span', { class: 'muted' }, summary)] : [el('strong', {}, fmt(total)), el('span', { class: 'muted' }, ` ${unit || 'no total'} · toque ou passe o mouse para ver cada ponto`)]));
    const holder = el('div', { class: 'chart-holder' });
    let kind = 'barras';
    const draw = () => {
        const width = Math.max(280, holder.clientWidth || 640);
        const pad = { l: 40, r: 8, t: 10, b: 24 };
        const peak = Math.max(1, ...values);
        const marks = Math.min(4, peak);
        const max = peak <= 4 ? peak : Math.ceil(peak / 4) * 4;
        const step = (width - pad.l - pad.r) / Math.max(1, values.length);
        const x = (i) => pad.l + i * step + step / 2;
        const y = (v) => pad.t + (height - pad.t - pad.b) * (1 - v / max);
        const root = svg('svg', { class: 'chart', width, height, viewBox: `0 0 ${width} ${height}`, role: 'img', 'aria-label': name });
        for (let i = 0; i <= marks; i++) {
            const value = max * i / marks;
            const text = svg('text', { x: pad.l - 6, y: y(value) + 4, 'text-anchor': 'end' });
            text.textContent = fmt(Math.round(value));
            root.append(svg('line', { class: 'gridline', x1: pad.l, x2: width - pad.r, y1: y(value), y2: y(value) }), text);
        }
        const points = values.map((value, i) => `${x(i)},${y(value)}`).join(' ');
        if (kind === 'linha' && values.length) {
            root.append(
                svg('polygon', { class: 'area', points: `${x(0)},${y(0)} ${points} ${x(values.length - 1)},${y(0)}` }),
                svg('polyline', { class: 'line', points }));
        }
        const every = Math.max(1, Math.ceil(values.length / Math.max(2, Math.floor(width / 64))));
        values.forEach((value, i) => {
            const mark = kind === 'linha'
                ? svg('circle', { class: 'dot', cx: x(i), cy: y(value), r: 4 })
                : svg('rect', { class: 'bar', x: x(i) - step * 0.35, y: y(value), width: Math.max(1, step * 0.7), height: Math.max(0, y(0) - y(value)), rx: Math.min(4, step * 0.3) });
            const hit = svg('rect', { class: 'hit', x: pad.l + i * step, y: pad.t, width: step, height: height - pad.t - pad.b });
            const show = () => {
                mark.classList.add('on');
                readout.replaceChildren(el('strong', {}, fmt(value)), el('span', { class: 'muted' }, ` ${unit} · ${/^\d{4}-\d{2}-\d{2}$/.test(labels[i]) ? day(labels[i]) : labels[i]}`));
            };
            hit.addEventListener('mouseenter', show);
            hit.addEventListener('click', show);
            hit.addEventListener('mouseleave', () => { mark.classList.remove('on'); rest(); });
            root.append(mark, hit);
            if (i % every === 0) {
                const text = svg('text', { x: x(i), y: height - 6, 'text-anchor': 'middle' });
                text.textContent = shortLabel(labels[i]);
                root.append(text);
            }
        });
        holder.replaceChildren(root);
    };
    const switcher = types && values.length > 2 ? el('div', { class: 'segmented' }, ['barras', 'linha'].map((option) => el('button', {
        type: 'button', 'aria-pressed': String(option === kind), onclick: (event) => {
            kind = option;
            for (const button of event.currentTarget.parentElement.children) button.setAttribute('aria-pressed', String(button === event.currentTarget));
            draw();
        }
    }, option === 'barras' ? 'Barras' : 'Linha'))) : null;
    rest();
    let drawn = 0;
    new ResizeObserver(() => { if (holder.clientWidth && Math.abs(holder.clientWidth - drawn) > 4) { drawn = holder.clientWidth; draw(); } }).observe(holder);
    queueMicrotask(draw);
    return el('div', { class: 'chart-block' }, el('div', { class: 'chart-top' }, readout, switcher), holder);
}

const SERIES = 6;

/** Rosca com legenda: apontar um item destaca a fatia e mostra a parte que ele representa. */
export function donut(entries, labeler = (key) => key, format = fmt) {
    const sorted = entries.filter(([, n]) => n > 0).sort((a, b) => b[1] - a[1]);
    if (!sorted.length) return el('p', { class: 'muted empty' }, 'Ainda não há dados.');
    const items = sorted.length > SERIES ? [...sorted.slice(0, SERIES - 1), ['__outros', sorted.slice(SERIES - 1).reduce((sum, [, n]) => sum + n, 0)]] : sorted;
    const total = items.reduce((sum, [, n]) => sum + n, 0);
    const name = (key) => (key === '__outros' ? 'Outros' : labeler(key));
    const big = svg('text', { x: 60, y: 60, class: 'donut-value', 'text-anchor': 'middle' });
    const small = svg('text', { x: 60, y: 76, class: 'donut-label', 'text-anchor': 'middle' });
    const rest = () => { big.textContent = format(total); small.textContent = 'no total'; };
    const root = svg('svg', { class: 'donut', viewBox: '0 0 120 120', role: 'img', 'aria-label': items.map(([key, n]) => `${name(key)}: ${format(n)}`).join(', ') });
    const legend = el('ul', { class: 'legend' });
    // O círculo é girado para começar no topo; assim nenhuma fatia atravessa a emenda do traçado.
    let start = 0;
    items.forEach(([key, n], index) => {
        const share = n / total * 100;
        const slice = svg('circle', { class: `slice s${index}`, cx: 60, cy: 60, r: 48, pathLength: 100, 'stroke-dasharray': `${share} ${100 - share}`, 'stroke-dashoffset': -start, transform: 'rotate(-90 60 60)' });
        start += share;
        const item = el('li', { tabindex: 0 }, el('i', { class: `swatch s${index}`, 'aria-hidden': 'true' }), el('span', {}, name(key)), el('strong', {}, format(n)), el('small', { class: 'muted' }, `${share.toFixed(0)}%`));
        const on = () => { slice.classList.add('on'); item.classList.add('on'); big.textContent = `${share.toFixed(0)}%`; small.textContent = format(n); };
        const off = () => { slice.classList.remove('on'); item.classList.remove('on'); rest(); };
        for (const node of [slice, item]) {
            node.addEventListener('mouseenter', on);
            node.addEventListener('mouseleave', off);
            node.addEventListener('focus', on);
            node.addEventListener('blur', off);
        }
        root.append(slice);
        legend.append(item);
    });
    rest();
    root.append(big, small);
    return el('div', { class: 'donut-block' }, root, legend);
}

export function hbars(entries, labeler = (key) => key) {
    if (!entries.length) return el('p', { class: 'muted empty' }, 'Ainda não há dados.');
    const sorted = [...entries].sort((a, b) => b[1] - a[1]);
    const max = Math.max(1, sorted[0][1]);
    return el('div', { class: 'hbars' }, sorted.map(([key, n]) =>
        el('div', { class: 'hbar' }, el('span', { class: 'clip', title: labeler(key) }, labeler(key)),
            el('div', { class: 'track' }, el('div', { class: 'fill', widthPercent: (n / max * 100).toFixed(1) })),
            el('span', { class: 'n' }, fmt(n)))));
}

// ---- Nomes simples para códigos internos ----

const ACTIONS = {
    'academic.calendar': 'Calendário alterado', 'admin.account_changed': 'Conta alterada', 'admin.account_created': 'Conta criada',
    'admin.authentication_failed': 'Tentativa de entrada recusada', 'admin.banner_updated': 'Aviso do topo alterado',
    'admin.cache_cleared': 'Memória temporária limpa', 'admin.content.proof': 'Prova de autoria conferida', 'admin.demo.enabled': 'Demonstração ligada',
    'admin.local_owner_created': 'Owner criado', 'admin.local_password_changed': 'Senha trocada no servidor', 'admin.local_recovery': 'Acesso recuperado no servidor',
    'admin.login': 'Entrou no painel', 'admin.logout': 'Saiu do painel', 'admin.maintenance_off': 'Manutenção desligada', 'admin.maintenance_on': 'Manutenção ligada',
    'admin.mfa_enrolled': 'Autenticador cadastrado', 'admin.mfa_reset': 'Autenticador redefinido', 'admin.mfa_step_up': 'Código de segurança confirmado',
    'admin.operational_metrics_reset': 'Contadores zerados', 'admin.origin_recovered': 'Proteção de site liberada', 'admin.own_session_revoked': 'Encerrou uma sessão',
    'admin.own_sessions_revoked': 'Encerrou todas as sessões', 'admin.owner_created': 'Owner criado', 'admin.owner_transferred': 'Owner transferido',
    'admin.password_changed': 'Senha alterada', 'admin.recovery_code_used': 'Código de recuperação usado', 'admin.recovery_codes_rotated': 'Novos códigos de recuperação',
    'admin.sessions_revoked': 'Sessões de uma conta encerradas', 'admin.statistics_reset': 'Estatísticas redefinidas', 'community.alert': 'Lembretes alterados', 'community.whats_new': 'Aviso de novidades alterado', 'community.whats_new_deleted': 'Texto de novidades excluído', 'community.update_popups': 'Avisos de atualização alterados',
    'community.alert.trigger': 'Campanha de lembrete enviada', 'community.limits': 'Limites alterados', 'community.sharing_policy': 'Regra de compartilhamento alterada',
    'community.sharing_policy.trigger': 'Compartilhamento disparado', 'community.settings': 'Regras de spam e comunidade alteradas',
    'community.quotas': 'Limites de criação alterados', 'community.reset': 'Comunidade zerada (local)',
    'hub.approve': 'Conteúdo conferido e aprovado', 'hub.edit': 'Conteúdo editado pela moderação', 'hub.unapprove': 'Conteúdo reaberto para conferência', 'hub.rescan': 'Arquivo reanalisado',
    'notify.change': 'Notificações alteradas', 'notify.test': 'Teste de notificação enviado', 'notify.pause': 'Notificações pausadas/retomadas',
    'deploy_watch.change': 'Acompanhamento de deploy alterado', 'link_health.run': 'Verificação de links executada',
    'demo.clear': 'Demonstração apagada', 'demo.disable': 'Demonstração desligada',
    'submission.approve': 'Envio aprovado', 'submission.reject': 'Envio recusado', 'moderation.settings': 'Regras de aprovação alteradas',
    'network.settings': 'Regras de rede alteradas', 'network.brazil': 'Lista do Brasil atualizada', 'network.unban': 'Bloqueio liberado',
    'demo.enable': 'Demonstração ligada', 'demo.load': 'Demonstração carregada', 'demo.reload': 'Demonstração recarregada', 'flag.off': 'Função desligada', 'flag.on': 'Função ligada',
    'menu.hide': 'Cartão escondido', 'menu.reorder': 'Cartões reordenados', 'menu.reset': 'Ordem dos cartões restaurada', 'menu.show': 'Cartão mostrado', 'report.accept': 'Denúncia aceita', 'report.reject': 'Denúncia recusada',
    'support.message': 'Mensagem de aluno', 'support.note': 'Nota interna em chamado', 'support.reply': 'Chamado respondido', 'support.update': 'Chamado atualizado',
    'sync.cancel': 'Atualização cancelada', 'sync.finish': 'Atualização terminada', 'sync.run': 'Atualização pedida', 'sync.settings': 'Horários de atualização alterados',
    'sync.start': 'Atualização iniciada', 'text.set': 'Link alterado', 'tutorial.accept': 'Guia aprovado', 'tutorial.approve': 'Guia aprovado',
    'tutorial.edit': 'Guia editado', 'tutorial.reject': 'Guia recusado',
    'admin.legacy_owner_imported': 'Owner antigo importado', 'app_entry.change': 'Início do app alterado', 'app_entry.wrapped': 'Janela do Wrapped alterada',
    'links.change': 'Regras de vínculo alteradas', 'restaurant.change': 'Restaurante universitário alterado', 'materials.rejections.clear': 'Envios barrados apagados da lista', 'menu.layout': 'Grupos de cartões reorganizados',
    'notice.photos.cleanup': 'Fotos antigas de achados apagadas', 'operations.shutdown': 'Parada do Followw pedida', 'recap.change': 'Recap mensal alterado',
    'account_menu.change': 'Conta do Perfil alterada', 'account_menu.reset': 'Conta do Perfil restaurada',
    'remote_access.admin': 'Painel em outros aparelhos alterado', 'remote_access.autostart': 'Início com o computador alterado', 'remote_access.change': 'Acesso de outros aparelhos alterado',
    'remote_access.devices_cleared': 'Aparelhos de teste apagados', 'remote_access.notify': 'Aviso de teste enviado', 'seat_monitor.purge': 'Aparelhos do monitor apagados',
    'seat_monitor.run': 'Leitura de vagas pedida', 'seat_monitor.settings': 'Monitor de vagas alterado', 'seat_monitor.simulate': 'Vaga de teste simulada',
    'sync.cebraspe_sources': 'Fontes do Cebraspe alteradas', 'sync.scheduler': 'Atualização automática ligada ou desligada', 'unb_channels.set': 'Canal da UnB alterado',
};
export const actionName = (code) => ACTIONS[code] || code;
const plain = (text) => text.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
/** As ações cujo nome na tela (ou código) contém o texto digitado. */
export const actionCodes = (text) => Object.entries(ACTIONS).filter(([code, name]) => plain(`${name} ${code}`).includes(plain(text.trim()))).map(([code]) => code);

const FIELDS = {
    id: 'Código', title: 'Título', name: 'Nome', body: 'Texto', description: 'Descrição', summary: 'Resumo', category: 'Categoria', status: 'Situação',
    subject_code: 'Matéria', subject: 'Matéria', professor_id: 'Docente', classroom_id: 'Turma', created_at: 'Criado em', updated_at: 'Atualizado em',
    filename: 'Nome do arquivo', mime: 'Tipo de arquivo', size: 'Tamanho (bytes)', size_bytes: 'Tamanho (bytes)', kind: 'Tipo', semester: 'Semestre',
    rating: 'Nota', attendance: 'Chamada', comment: 'Comentário', reason: 'Motivo', message: 'Mensagem', target_type: 'Tipo do alvo', target_id: 'Código do alvo',
    campus: 'Campus', link: 'Link', url: 'Link', tags: 'Marcadores', photo_count: 'Fotos', post_id: 'Publicação', course: 'Curso',
    occurred_on: 'Data do ocorrido', location: 'Local', resolved: 'Resolvido', hidden: 'Oculto', is_demo: 'É demonstração',
};
export const fieldName = (key) => FIELDS[key] || (key.charAt(0).toUpperCase() + key.slice(1)).replaceAll('_', ' ');

export function fieldValue(value) {
    if (value === null || value === undefined || value === '') return '—';
    if (typeof value === 'boolean') return value ? 'Sim' : 'Não';
    if (Array.isArray(value)) return value.length ? value.map(fieldValue).join(', ') : '—';
    if (typeof value === 'object') return Object.entries(value).map(([key, item]) => `${fieldName(key)}: ${fieldValue(item)}`).join(' · ');
    if (typeof value === 'string' && /^\d{4}-\d{2}-\d{2}T/.test(value)) return new Date(value).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' });
    return String(value);
}
