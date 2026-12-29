import { alertPanel, sharingPolicyPanel } from './dashboard-alert.js';
import { $, base, call, closeDrawer, confirmation, downloadData, el, hasPermission, notice, openDrawer, present, promptStepUpMfa, setReadSignal, when } from './dashboard-core.js';
import { bytes, chart, donut, fieldName, fieldValue, fmt, hbars, installDecorator, installIcons, meter, pageHeader, sectionNav, tile } from './dashboard-ui.js';
import { initializeAuth } from './dashboard-auth.js';
import { accountsView, securityView } from './dashboard-accounts.js';
import { supportView } from './dashboard-support.js';
import { statisticsPanel } from './dashboard-statistics.js';
import { operationsView } from './dashboard-operations.js';
import { auditView } from './dashboard-audit.js';
import { limitsView } from './dashboard-limits.js';
import { approvalsView } from './dashboard-approvals.js';
import { networkView } from './dashboard-network.js';
import { whatsNewView } from './dashboard-whats-new.js';
import { updatePopupsView } from './dashboard-update-popups.js';
import { wrappedView } from './dashboard-wrapped.js';
import { recapView } from './dashboard-recap.js';
import { vinculosView } from './dashboard-vinculos.js';
import { attachments } from './dashboard-files.js';
import { moderationView } from './dashboard-moderation.js';
import { seatMonitorView } from './dashboard-seat-monitor.js';
import { devicesView } from './dashboard-remote.js';
import { entryView } from './dashboard-entry.js';
import { syncView } from './dashboard-sync.js';
import { curriculaView } from './dashboard-curricula.js';
import { logsView } from './dashboard-logs.js';
import { searchView } from './dashboard-search.js';
import { demoView } from './dashboard-demo.js';
import { deployView } from './dashboard-deploy.js';
import { notifyView } from './dashboard-notify.js';
import { communityView } from './dashboard-community.js';
import { linksView, updateLinkBadge } from './dashboard-links.js';

const LABELS = { notice:"Achados e perdidos", review:"Avaliações", group:"Grupos", material:"Materiais", post:"Publicações", reply:"Respostas", tutorial:"Guias", report:"Denúncias" };
const REASONS = { ofensivo:"Ofensivo", dados_pessoais:"Expõe alguém", spam:"Spam", falso:"Falso", direitos_autorais:"Direitos autorais", outro:"Outro", pedido_indevido:"Pedido indevido" };
const STATUS = { pending:"Pendentes", accepted:"Aceitas", rejected:"Recusadas", approved:"Aprovados" };
const state = { view:"overview", days:30, metric:"alunos ativos", data:{ kind:"review", page:1, q:"", status:"", subject:"", days:"" }, reports:"pending", tutorials:"pending" };

const duration = (s) => { const d = Math.floor(s / 86400), h = Math.floor(s % 86400 / 3600), m = Math.floor(s % 3600 / 60); return d ? `${d}d ${h}h` : h ? `${h}h ${m}min` : `${m}min`; };
const tableWrap = (table) => el("div", { class:"table-scroll" }, table);

installIcons();
installDecorator();
let rendering = 0;
let readController;
try {
    const savedTheme = JSON.parse(localStorage.getItem('followw:theme') || 'null');
    if (savedTheme === 'dark' || savedTheme === 'light') document.documentElement.dataset.theme = savedTheme;
} catch {}
$('#theme').addEventListener('click', () => {
    const dark = document.documentElement.dataset.theme === 'dark' || (!document.documentElement.dataset.theme && matchMedia('(prefers-color-scheme: dark)').matches);
    document.documentElement.dataset.theme = dark ? 'light' : 'dark';
    try { localStorage.setItem('followw:theme', JSON.stringify(dark ? 'light' : 'dark')); } catch {}
});
const navToggle = $('#nav-toggle');
if (navToggle) {
    navToggle.addEventListener('click', () => {
        const nav = document.querySelector('nav');
        const collapsed = nav.classList.toggle('collapsed');
        navToggle.setAttribute('aria-expanded', String(!collapsed));
        navToggle.textContent = collapsed ? 'Mostrar seções' : 'Recolher seções';
    });
}
for (const button of document.querySelectorAll('nav [data-view]')) {
    button.addEventListener('click', () => {
        if (matchMedia('(max-width: 900px)').matches && navToggle.getAttribute('aria-expanded') === 'true') navToggle.click();
        state.view = button.dataset.view;
        history.replaceState(null, '', '#' + state.view);
        void render();
    });
}

async function render() {
  const version = ++rendering;
  readController?.abort();
  readController = new AbortController();
  setReadSignal(readController.signal);
  for (const button of document.querySelectorAll("nav [data-view]")) {
    if (button.dataset.view === state.view) button.setAttribute("aria-current", "page");
    else button.removeAttribute("aria-current");
  }
  const main = $("#main");
  const same = main.dataset.view === state.view;
  if (!same) main.replaceChildren(el("div", { class:"loading", role:"status" }, "Carregando…"));
  try {
    const views = { community: () => communityView(render, editTutorial), database, overview, usage, moderation: () => moderationView(render, editTutorial), approvals: () => approvalsView(render), network: () => networkView(render), whatsnew: () => whatsNewView(render), updatepopups: () => updatePopupsView(render), wrapped: () => wrappedView(render), recap: () => recapView(render), vinculos: () => vinculosView(render), search: () => searchView((view) => { state.view = view; void render(); }), data, breakdown, system, audit: () => auditView(render), limits: () => limitsView(render), accounts: () => accountsView(render), security: securityView, support: () => supportView(render), operations: () => operationsView(render), sync: () => syncView(render), curricula: () => curriculaView(render), links: () => linksView(render), deploy: () => deployView(render), notify: () => notifyView(render), seatmonitor: () => seatMonitorView(render), devices: () => devicesView(render), entry: () => entryView(render), logs: () => logsView(render), demo: () => demoView(render) };
    const children = await views[state.view]();
    if (version !== rendering) return;
    const scroll = same ? window.scrollY : 0;
    main.dataset.view = state.view;
    main.replaceChildren(...present([children]));
    window.scrollTo(0, scroll);
  } catch (error) {
    if (version !== rendering || error.name === 'AbortError') return;
    main.replaceChildren(el('section', { class: 'panel error' }, el('h2', {}, 'Não foi possível carregar'), el('p', {}, error.message), el('button', { onclick: render }, 'Tentar novamente')));
  }
  void updatePending();
  if (hasPermission('operations')) void updateLinkBadge();
}

async function updatePending() {
  try {
    const o = await call("/moderation/summary");
    for (const [selector, total] of [["#pending-count", o.reports + o.tutorials], ["#approval-count", o.submissions + o.tutorials]]) {
      $(selector).hidden = !total;
      $(selector).textContent = total;
    }
    const hub = await call("/community/overview");
    const attention = hub.totals.novos + hub.totals.pendentes;
    $("#community-count").hidden = !attention;
    $("#community-count").textContent = attention > 99 ? "99+" : attention;
    $("#community-count").title = `${hub.totals.novos} novos para conferir, ${hub.totals.pendentes} aguardando aprovação, ${hub.totals.prioridade} em prioridade`;
  } catch {}
}

// Envios chegam com o painel aberto: ao voltar para a aba, a contagem do menu se atualiza.
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && hasPermission('moderate')) void updatePending(); });

function tableWrapped(headers, rows) {
  return tableWrap(el("table", {}, el("thead", {}, el("tr", {}, headers.map((label, index) => el("th", { class:index ? "num" : "" }, label)))),
    el("tbody", {}, rows.map((row) => el("tr", {}, row.map((cell, index) => el("td", { class:index ? "num" : "" }, cell)))))));
}

function panel(title, ...content) {
  return el("section", { class:"panel" }, el("h3", {}, title), ...content);
}

const COUNT_LABELS = { "turmas":"Turmas no catálogo", "turmas abertas por alunos":"Turmas já abertas por alunos", "matérias":"Matérias", "docentes":"Docentes" };
const capital = (text) => text.charAt(0).toUpperCase() + text.slice(1);

async function overview() {
  const [o, s] = await Promise.all([call("/overview"), call("/series?days=30")]);
  const users = s.series["alunos ativos"];
  const submissions = o.pending["envios"] || 0;
  const pending = o.pending["denúncias"] + o.pending["guias"] + submissions;
  return [
    pageHeader("Visão geral", "O que está acontecendo no Followw agora.", el("button", { onclick:render }, "Atualizar")),
    o.demo_data ? el("p", { class:"notice" }, "Dados de demonstração ligados. Desligue antes de publicar o app.") : null,
    el("div", { class:"grid g4" },
      tile("Alunos ativos hoje", fmt(o.users["hoje"])),
      tile("Alunos nesta semana", fmt(o.users["esta semana"])),
      tile("Alunos neste mês", fmt(o.users["este mês"])),
      tile("Pendências de moderação", fmt(pending), { warn:pending > 0, hint:pending ? (submissions ? "Abra Moderação ou Aprovações" : "Abra Moderação para decidir") : "Nada esperando" })),
    panel("Alunos ativos por dia (30 dias)",
      el("p", { class:"muted" }, "A contagem é anônima: dá para saber quantos, nunca quem."),
      chart(s.days, users, { unit:"alunos ativos", name:"Alunos ativos por dia" })),
    el("div", { class:"grid g4" }, Object.entries(o.counts).map(([label, n]) => tile(COUNT_LABELS[label] || capital(label), fmt(n)))),
    el("div", { class:"grid g3" },
      tile("Banco de dados", bytes(o.database_bytes)),
      tile("Arquivos de materiais (cifrados)", bytes(o.materials_bytes)),
      tile("API no ar há", duration(o.uptime_seconds))),
  ];
}

async function usage() {
  const s = await call(`/series?days=${state.days}`);
  const metrics = Object.keys(s.series);
  if (!metrics.includes(state.metric)) state.metric = metrics[0];
  const periods = el("div", { class:"segmented" }, [7, 30, 90, 180, 365].map((days) =>
    el("button", { "aria-pressed":String(state.days === days), onclick:() => { state.days = days; render(); } }, `${days} dias`)));
  const metric = el("select", { "aria-label":"Métrica", onchange:(e) => { state.metric = e.target.value; render(); } },
    metrics.map((m) => el("option", { value:m, selected:m === state.metric }, capital(m))));
  const values = s.series[state.metric];
  const total = values.reduce((a, b) => a + b, 0);
  const exportRows = () => s.days.map((day, idx) => Object.fromEntries([["data", day], ...metrics.map((m) => [m, s.series[m][idx]])]));
  return [
    pageHeader("Uso e estatísticas", "Como o app foi usado ao longo do tempo.",
      el("button", { type:"button", onclick:() => downloadData(`followw-uso-${state.days}d`, exportRows(), "csv") }, "Exportar CSV"),
      el("button", { type:"button", onclick:() => downloadData(`followw-uso-${state.days}d`, exportRows(), "json") }, "Exportar JSON")),
    el("div", { class:"toolbar filters" }, el("label", {}, "Métrica", metric), periods),
    el("div", { class:"grid g3" },
      tile("Total", fmt(total), { hint:`${capital(state.metric)} em ${state.days} dias` }),
      tile("Média por dia", (total / values.length).toLocaleString("pt-BR", { maximumFractionDigits:1 })),
      tile("Maior dia", fmt(Math.max(0, ...values)))),
    el("section", { class:"panel" }, el("h3", { "data-help":"Cada ponto é um dia do período escolhido. Aponte para ver o número exato." }, `${capital(state.metric)} por dia`), chart(s.days, values, { unit:state.metric, height:260, name:`${state.metric} por dia` })),
    el("div", { class:"grid g2" },
      panel("Alunos únicos por semana", chart(s.weeks.map((w) => w.period), s.weeks.map((w) => w.users), { unit:"alunos", height:180, name:"Alunos únicos por semana" })),
      panel("Alunos únicos por mês", chart(s.months.map((m) => m.period), s.months.map((m) => m.users), { unit:"alunos", height:180, name:"Alunos únicos por mês" }))),
    panel("Totais no período", hbars(Object.entries(s.totals), capital)),
  ];
}

function editTutorial(t) {
  const title = el("input", { value:t.title, maxlength:"120" });
  const summary = el("input", { value:t.summary, maxlength:"240" });
  const category = el("input", { value:t.category, maxlength:"24" });
  const body = el("textarea", { maxlength:"20000" }, t.body);
  const error = el("p", { class:"error" });
  openDrawer(el("h2", {}, "Editar guia"),
    el("label", { "data-help":"Nome do guia." }, "Título", title), el("label", { "data-help":"Uma frase que explica o guia." }, "Resumo", summary), el("label", { "data-help":"Assunto do guia, em letras minúsculas." }, "Categoria", category), el("label", { "data-help":"Texto completo. Aceita formatação Markdown, como **negrito**." }, "Texto (Markdown)", body), error,
    el("div", { class:"toolbar" }, el("button", { class:"primary", onclick:async () => {
      try {
        await call(`/tutorials/${t.id}`, { method:"PUT", body:JSON.stringify({ title:title.value, summary:summary.value, category:category.value, body:body.value }) });
        closeDrawer(); render();
      } catch (e) { error.textContent = e.message; }
    } }, "Salvar"), el("button", { onclick:closeDrawer }, "Cancelar")));
}

async function data() {
  const d = state.data;
  d.size ??= 25; d.order ??= "newest";
  const params = new URLSearchParams({ page:d.page, page_size:d.size, order:d.order });
  for (const key of ["q", "status", "subject", "days"]) if (d[key]) params.set(key, d[key]);
  const [page, counts] = await Promise.all([call(`/content/${d.kind}?${params}`), call("/content-counts")]);
  const selected = new Set();
  const boxes = [];
  const kinds = el("div", { class:"tabs" }, Object.entries(LABELS).map(([kind, label]) =>
    el("button", { "aria-pressed":String(d.kind === kind), onclick:() => { Object.assign(d, { kind, page:1, status:"" }); render(); } }, `${label} (${fmt(counts[kind] || 0)})`)));
  const q = el("input", { type:"search", class:"grow", placeholder:"Buscar no conteúdo (decifrado)", "aria-label":"Buscar no conteúdo", value:d.q, maxlength:"32" });
  const subject = el("input", { placeholder:"Matéria (ex.: FGA0030)", "aria-label":"Matéria", value:d.subject, maxlength:"16", size:"16" });
  const select = (label, value, options) => el("select", { "aria-label":label }, options.map(([v, l]) => el("option", { value:v, selected:String(value) === v }, l)));
  const days = select("Período", d.days, [["", "Todo o período"], ["1", "Último dia"], ["7", "7 dias"], ["30", "30 dias"], ["90", "90 dias"], ["365", "1 ano"]]);
  const order = select("Ordem", d.order, [["newest", "Mais recentes primeiro"], ["oldest", "Mais antigos primeiro"]]);
  const size = select("Itens por página", d.size, [["25", "25 por página"], ["50", "50 por página"], ["100", "100 por página"]]);
  const statuses = { tutorial:["", "pending", "approved", "rejected"], report:["", "pending", "accepted", "rejected"] }[d.kind];
  const status = statuses ? select("Situação", d.status, statuses.map((s) => [s, s ? STATUS[s] : "Todas as situações"])) : null;
  const apply = (e) => { e?.preventDefault(); Object.assign(d, { q:q.value.trim(), subject:subject.value.trim(), days:days.value, order:order.value, size:Number(size.value), status:status?.value || "", page:1 }); render(); };
  const pages = Math.max(1, Math.ceil(page.total / page.page_size));
  const removeSelected = async () => {
    if (!selected.size) { notice("Selecione pelo menos um item.", true); return; }
    const reason = await confirmation(`Apagar ${selected.size} item(ns)?`, "Não dá para desfazer. O motivo é opcional e fica no registro de auditoria, sem dados pessoais.", { reason:true, label:"Apagar conteúdo" });
    if (reason === null) return;
    try {
      const done = await call(`/content/${d.kind}/batch-delete`, { method:"POST", body:JSON.stringify({ ids:[...selected], reason:reason || null }) });
      notice(`${done.deleted} item(ns) apagado(s).`); render();
    } catch (error) { notice(error.message, true); }
  };
  const box = (row) => {
    const input = el("input", { type:"checkbox", "aria-label":`Selecionar ${row.title}`, onclick:(e) => e.stopPropagation(), onchange:(e) => { if (e.target.checked) selected.add(row.id); else selected.delete(row.id); } });
    boxes.push([input, row.id]);
    return input;
  };
  const extra = (row) => row.mime ? el("span", { class:"badge ok" }, row.mime === "application/pdf" ? "PDF" : row.mime.startsWith("image/") ? "Imagem" : "Arquivo") : row.photos ? el("span", { class:"badge ok" }, `${row.photos} foto(s)`) : null;
  return [
    pageHeader("Conteúdo compartilhado", "O que os alunos publicaram. Toque em uma linha para ver tudo, com fotos e arquivos."),
    kinds,
    el("form", { class:"toolbar filters", onsubmit:apply }, q, subject, days, status, order, size, el("button", { class:"primary", type:"submit" }, "Filtrar")),
    el("div", { class:"toolbar" },
      el("span", { class:"muted grow" }, `${fmt(page.total)} itens com estes filtros`),
      el("button", { type:"button", disabled:!page.items.length, onclick:() => { const check = boxes.some(([input]) => !input.checked); for (const [input, id] of boxes) { input.checked = check; if (check) selected.add(id); else selected.delete(id); } } }, "Selecionar a página"),
      el("button", { type:"button", class:"danger", disabled:!page.items.length, onclick:removeSelected }, "Apagar selecionados"),
      el("button", { type:"button", disabled:!page.items.length, onclick:() => downloadData(`followw-${d.kind}`, page.items, "csv") }, "Exportar CSV")),
    el("div", { class:"panel" }, page.items.length ? tableWrap(el("table", {},
      el("thead", {}, el("tr", {}, el("th", { "aria-label":"Seleção" }), el("th", {}, "Conteúdo"), el("th", {}, "Marcadores"), el("th", {}, "Criado em"), el("th", {}))),
      el("tbody", {}, page.items.map((row) => el("tr", { class:"click", tabindex:0, onkeydown:(event) => { if (event.target === event.currentTarget && (event.key === "Enter" || event.key === " ")) { event.preventDefault(); showDetail(d.kind, row.id); } }, onclick:() => showDetail(d.kind, row.id) },
        el("td", {}, box(row)),
        el("td", {}, el("strong", {}, row.title), row.detail ? el("div", { class:"muted clip" }, row.detail) : null),
        el("td", {}, extra(row), row.tags.map((t) => el("span", { class:"badge" }, t))),
        el("td", {}, when(row.created_at)),
        el("td", {}, el("button", { class:"ghost", onclick:(e) => { e.stopPropagation(); remove(d.kind, row.id); } }, "Apagar")))))))
      : el("p", { class:"muted" }, "Nenhum item com estes filtros."),
      el("div", { class:"pager" },
        el("button", { disabled:d.page <= 1, onclick:() => { d.page--; render(); } }, "Anterior"),
        el("span", { class:"muted" }, `Página ${d.page} de ${pages}`),
        el("button", { disabled:d.page >= pages, onclick:() => { d.page++; render(); } }, "Próxima"))),
  ];
}

async function remove(kind, id) {
  const reason = await confirmation('Apagar este item?', 'Não dá para desfazer. Informe o motivo sem dados pessoais; ele fica no registro de auditoria.', { reason: true, label: 'Apagar conteúdo' });
  if (reason === null) return;
  try { await call(`/content/${kind}/${id}`, { method:"DELETE", body:JSON.stringify({ reason:reason || null }) }); closeDrawer(); render(); }
  catch (error) { notice(error.message, true); }
}

async function showDetail(kind, id) {
  const item = await call(`/content/${kind}/${id}`);
  openDrawer(
    el("h2", {}, LABELS[kind]),
    el("p", { class:"muted" }, "Conteúdo já destrancado para leitura. Quem publicou continua anônimo."),
    attachments({
      file: kind === "material" ? { url:`/materials/${id}/file`, mime:item.mime, name:item.filename, label:`${item.filename} · ${bytes(item.size)}` } : null,
      photos: kind === "notice" ? item.photo_count : 0,
      photoUrl: (position) => `/content/notice/${id}/photos/${position}`,
    }),
    el("dl", {}, Object.entries(item).filter(([, value]) => value !== null && value !== "").flatMap(([key, value]) => [el("dt", {}, fieldName(key)), el("dd", {}, fieldValue(value))])),
    el("div", { class:"toolbar" },
      el("button", { class:"danger", onclick:() => remove(kind, id) }, "Apagar")));
}

async function breakdown() {
  const b = await call("/breakdown");
  const chamada = (k) => ({ cobra:"Cobra", nao_cobra:"Não cobra", varia:"Varia", sem:"Não informado" }[k] || k);
  return [
    pageHeader("Distribuições", "Como o conteúdo da comunidade se divide. Aponte um item para destacar."),
    el("div", { class:"grid g2" },
      panel("Notas das avaliações", chart(b.ratings.map((_, i) => `${i * 10}–${i * 10 + (i === 9 ? 10 : 9)}`), b.ratings, { unit:"avaliações", height:200, types:false, name:"Notas das avaliações" })),
      panel("Chamada, segundo as avaliações", donut(Object.entries(b.attendance), chamada)),
      panel("Matérias com mais conteúdo", hbars(b.top_subjects.map((s) => [s.code, s.items]))),
      panel("Materiais por tipo", donut(Object.entries(b.materials_by_kind), capital)),
      panel("Publicações por campus", donut(Object.entries(b.posts_by_campus), (k) => k === "sem" ? "Todos os campi" : capital(k))),
      panel("Publicações por tipo", donut(Object.entries(b.posts_by_kind), capital)),
      panel("Guias por categoria", hbars(Object.entries(b.tutorials_by_category), capital)),
      panel("Denúncias por motivo", donut(Object.entries(b.reports_by_reason), (k) => REASONS[k] || capital(k)))),
  ];
}


async function database() {
  const info = await call('/database');
  return [pageHeader('Banco de dados · CloudBeaver Community', 'Veja as tabelas e faça consultas no banco desta instalação.'),
    el('section', {class:'panel'},
      el('p', {}, info.enabled ? el('span', {class:'badge ok'}, 'Ligado nesta instalação') : el('span', {class:'badge warn'}, 'Não instalado ou desligado')),
      el('ol', {class:'steps'},
        el('li', {}, 'Só o Owner entra, e precisa ter informado o código do autenticador nos últimos 15 minutos.'),
        el('li', {}, 'O CloudBeaver pede a senha dele. No primeiro acesso você a cria no assistente.'),
        el('li', {}, 'Cuidado ao alterar dados: a mudança é real. Conteúdos trancados continuam trancados.')),
      el('div', {class:'toolbar'},
        el('button', {type:'button', 'data-help':'Informe o código do autenticador de novo para liberar o acesso por mais 15 minutos.', onclick: () => void promptStepUpMfa()}, 'Renovar MFA (15 min)'),
        info.enabled ? el('a', {class:'btn-link primary', href:info.url, target:'_blank', rel:'noopener noreferrer'}, 'Abrir CloudBeaver com autenticação adicional') : el('p', {class:'muted'}, 'Para usar, instale o gerenciador no computador do servidor e inicie o app sem a opção -SkipCloudBeaver.')))];
}

const COMPATIBLE_MENU_TABS = ['Planejamento', 'Comunidade', 'Ferramentas', 'Ajuda'];

function compatibleTabsOrganizer(allItems, groupOrder, onReload) {
    const canConfigure = hasPermission('configure');
    const compatibleKeys = new Set(allItems.filter((i) => COMPATIBLE_MENU_TABS.includes(i.group)).map((i) => i.key));
    const itemByKey = new Map(allItems.filter((i) => compatibleKeys.has(i.key)).map((i) => [i.key, { ...i }]));
    const buildInitialGroups = () => Object.fromEntries(
        COMPATIBLE_MENU_TABS.map((tab) => [tab, allItems.filter((i) => i.group === tab).map((i) => i.key)])
    );
    let draftTabs = [...new Set([...groupOrder.filter((tab) => COMPATIBLE_MENU_TABS.includes(tab)), ...COMPATIBLE_MENU_TABS])];
    const initialTabs = [...draftTabs];
    let draftGroups = buildInitialGroups();
    let draftVisible = Object.fromEntries([...itemByKey.entries()].map(([k, i]) => [k, Boolean(i.visible)]));
    let dirty = false;

    const root = el('div', { class: 'field-stack' });
    const previewBox = el('div', { class: 'group' });
    let previewColumns = 2;
    const expandedTabs = new Set(['Ferramentas']);

    const renderPreview = () => {
        const badge = dirty
            ? el('span', { class: 'badge warn' }, 'Alterações não salvas')
            : el('span', { class: 'badge ok' }, 'Publicado no app');
        previewBox.replaceChildren(
            el('div', { class: 'toolbar' },
                el('strong', {}, 'Prévia antes de salvar'),
                badge,
                el('select', { 'aria-label': 'Formato da prévia', onchange: (event) => { previewColumns = Number(event.target.value); renderPreview(); } },
                    el('option', { value: '2', selected: previewColumns === 2 }, 'Celular · 2 colunas'),
                    el('option', { value: '3', selected: previewColumns === 3 }, 'Computador · 3 colunas'))),
            el('div', { class: 'grid' },
                ...draftTabs.map((tab) => {
                    const keys = draftGroups[tab] || [];
                    const shown = keys.filter((k) => draftVisible[k]);
                    const hidden = keys.filter((k) => !draftVisible[k]);
                    return el('div', { class: 'panel' },
                        el('h4', {}, tab, ' ', el('span', { class: 'badge' }, `${shown.length} visíveis`)),
                        shown.length
                            ? el('div', { class: 'grid menu-preview menu-preview-' + previewColumns }, ...shown.map((k) => el('div', { class: 'panel' }, itemByKey.get(k)?.label || k)))
                            : el('p', { class: 'muted' }, 'Nenhum cartão visível nesta aba.'),
                        shown.length % 2 ? el('p', { class: 'muted' }, 'Um cartão ficará sozinho na última linha no celular.') : null,
                        hidden.length
                            ? el('p', { class: 'muted' }, `Ocultos (${hidden.length}): ${hidden.map((k) => itemByKey.get(k)?.label || k).join(', ')}`)
                            : null);
                }))
        );
    };

    const redraw = () => {
        const tabSections = draftTabs.map((tab, tabIndex) => {
            const keys = draftGroups[tab] || [];
            const rows = keys.map((key, idx) => {
                const item = itemByKey.get(key);
                if (!item) return null;
                const moveInTab = (offset) => {
                    const list = [...draftGroups[tab]];
                    [list[idx], list[idx + offset]] = [list[idx + offset], list[idx]];
                    draftGroups[tab] = list;
                    dirty = true;
                    redraw();
                };
                const moveToTab = (nextTab) => {
                    if (nextTab === tab || !COMPATIBLE_MENU_TABS.includes(nextTab)) return;
                    draftGroups[tab] = draftGroups[tab].filter((k) => k !== key);
                    draftGroups[nextTab] = [...(draftGroups[nextTab] || []), key];
                    dirty = true;
                    redraw();
                };
                return el('div', { class: 'switch', 'data-search': item.label.toLowerCase() },
                    el('label', { class: 'inline-check grow', 'data-help': `Marcado: exibe "${item.label}". Você pode alterar a aba ou reordenar e visualizar na prévia antes de salvar.` },
                        el('input', {
                            type: 'checkbox',
                            checked: Boolean(draftVisible[key]),
                            disabled: !canConfigure,
                            'aria-label': item.label,
                            onchange: (ev) => {
                                draftVisible[key] = ev.target.checked;
                                dirty = true;
                                redraw();
                            }
                        }), ' ', item.label),
                    el('div', { class: 'toolbar' },
                        el('select', {
                            'aria-label': `Aba de destino de ${item.label}`,
                            disabled: !canConfigure,
                            onchange: (ev) => moveToTab(ev.target.value)
                        }, COMPATIBLE_MENU_TABS.map((opt) => el('option', { value: opt, selected: opt === tab }, opt))),
                        [-1, 1].map((offset) => el('button', {
                            type: 'button',
                            disabled: !canConfigure || idx + offset < 0 || idx + offset >= keys.length,
                            'aria-label': `${offset === -1 ? 'Subir' : 'Descer'} ${item.label}`,
                            onclick: () => moveInTab(offset)
                        }, offset === -1 ? '↑' : '↓'))
                    ));
            }).filter(Boolean);
            return el('details', { class: 'group', open: expandedTabs.has(tab),
                ontoggle: (event) => {
                    if (!event.currentTarget.isConnected) return;
                    if (event.currentTarget.open) expandedTabs.add(tab);
                    else expandedTabs.delete(tab);
                }
            },
                el('summary', {}, tab, el('span', { class: 'badge' }, `${keys.length}`)),
                el('div', { class: 'toolbar' }, [-1, 1].map((offset) => el('button', { type: 'button',
                    disabled: !canConfigure || tabIndex + offset < 0 || tabIndex + offset >= draftTabs.length,
                    onclick: () => { [draftTabs[tabIndex], draftTabs[tabIndex + offset]] = [draftTabs[tabIndex + offset], draftTabs[tabIndex]]; dirty = true; redraw(); }
                }, offset < 0 ? 'Subir categoria' : 'Descer categoria'))),
                rows.length ? el('div', { class: 'field-stack' }, ...rows) : el('p', { class: 'muted' }, 'Sem cartões nesta aba.'));
        });

        const actions = el('div', { class: 'toolbar' },
            el('button', {
                type: 'button',
                class: 'primary',
                disabled: !canConfigure || !dirty,
                'data-help': 'Aplica a visibilidade, ordem e troca de abas configuradas na prévia para todo o app.',
                onclick: async (ev) => {
                    const btn = ev.currentTarget;
                    btn.disabled = true;
                    try {
                        await call('/menu-layout', {
                            method: 'PUT',
                            body: JSON.stringify({ groups: Object.fromEntries(draftTabs.map((tab) => [tab, draftGroups[tab]])), visible: Object.fromEntries(Object.values(draftGroups).flat().map((key) => [key, draftVisible[key]])) })
                        });
                        dirty = false;
                        notice('Organização das abas compatíveis salva.');
                        onReload();
                    } catch (error) {
                        notice(error.message, true);
                        btn.disabled = false;
                    }
                }
            }, 'Salvar organização'),
            el('button', {
                type: 'button',
                disabled: !canConfigure,
                onclick: async (event) => {
                    const button = event.currentTarget;
                    if (!(await confirmation('Restaurar a aba Mais?', 'A ordem, a categoria e a visibilidade dos cartões da aba Mais voltarão ao padrão.', { label: 'Restaurar' }))) return;
                    button.disabled = true;
                    try {
                        await call('/menu-layout', { method: 'DELETE' });
                        notice('Organização padrão da aba Mais restaurada.');
                        onReload();
                    } catch (error) {
                        notice(error.message, true);
                        button.disabled = false;
                    }
                }
            }, 'Restaurar padrão da aba Mais'),
            dirty ? el('button', {
                type: 'button',
                onclick: () => {
                    draftTabs = [...initialTabs];
                    draftGroups = buildInitialGroups();
                    draftVisible = Object.fromEntries([...itemByKey.entries()].map(([k, i]) => [k, Boolean(i.visible)]));
                    dirty = false;
                    redraw();
                }
            }, 'Descartar rascunho') : null
        );

        renderPreview();
        root.replaceChildren(
            el('p', { class: 'muted' }, 'Organize a visibilidade, a ordem e a aba de destino, confira na prévia e salve.'),
            ...tabSections,
            previewBox,
            actions
        );
    };

    redraw();
    return root;
}

function menuOrderPanel(group, items) {
    const form = el('div', { class: 'field-stack' });
    const move = async (index, offset) => {
        const next = [...items];
        [next[index], next[index + offset]] = [next[index + offset], next[index]];
        for (const control of form.querySelectorAll('button, input')) control.disabled = true;
        try {
            await call('/menu-order', {
                method: 'PUT', body: JSON.stringify({ group, keys: next.map((item) => item.key) })
            });
            items = next;
            notice('Ordem dos cartões atualizada.');
        } catch (error) {
            notice(error.message, true);
        } finally {
            draw();
        }
    };
    const draw = () => form.replaceChildren(
        ...items.map((item, index) => el('div', { class: 'switch', 'data-search': item.label.toLowerCase() },
            el('label', { class: 'inline-check grow', 'data-help': `Marcado: o aluno vê o cartão "${item.label}". As setas mudam a posição dele.` },
                el('input', { type: 'checkbox', checked: item.visible, 'aria-label': item.label, onchange: async (event) => {
                    const input = event.target;
                    input.disabled = true;
                    try {
                        await call(`/menu/${item.key}`, { method: 'PUT', body: JSON.stringify({ visible: input.checked }) });
                        item.visible = input.checked;
                    } catch (error) {
                        notice(error.message, true);
                        input.checked = item.visible;
                    } finally {
                        input.disabled = false;
                    }
                } }), ' ', item.label),
            el('div', { class: 'toolbar' }, [-1, 1].map((offset) => el('button', {
                disabled: index + offset < 0 || index + offset >= items.length,
                'aria-label': `${offset === -1 ? 'Subir' : 'Descer'} ${item.label}`,
                onclick: () => move(index, offset)
            }, offset === -1 ? '↑' : '↓')))
        ))
    );
    draw();
    return el('details', { class: 'group' }, el('summary', {}, group, el('span', { class: 'badge' }, `${items.length}`)), form);
}

/** Busca e "abrir tudo" para as listas longas. */
function searchable(label, content) {
    const all = () => content.flatMap((node) => [...node.querySelectorAll('[data-search]')]);
    const groups = () => content.flatMap((node) => [...(node.matches('details') ? [node] : []), ...node.querySelectorAll('details')]);
    return el('div', { class: 'field-stack' },
        el('div', { class: 'toolbar filters' },
            el('input', { type: 'search', class: 'grow', 'aria-label': label, placeholder: label, oninput: (event) => {
                const query = event.target.value.trim().toLowerCase();
                for (const row of all()) row.hidden = !row.dataset.search.includes(query);
                for (const group of groups()) group.open = Boolean(query);
            } }),
            el('button', { type: 'button', onclick: () => { const open = groups().some((group) => !group.open); for (const group of groups()) group.open = open; } }, 'Abrir ou fechar tudo')),
        ...content);
}

function officialChannelsPanel(channels) {
  const list = el("div", { class:"field-stack" });
  const form = el("form", { class:"field-stack", onsubmit:async (event) => {
    event.preventDefault();
    const controls = [...form.querySelectorAll("input, button")].filter(control => !control.disabled);
    controls.forEach(control => { control.disabled = true; });
    try {
      await call("/unb-channels", { method:"PUT", body:JSON.stringify(channels) });
      notice("Canais oficiais salvos.");
    } catch (error) {
      notice(error.message, true);
    } finally {
      controls.forEach(control => { control.disabled = false; });
    }
  } }, list, el("div", { class:"toolbar" },
    el("button", { type:"button", onclick:() => {
      if (channels.length >= 40) return notice("O limite é de 40 canais.", true);
      channels.push({ name:"", description:"", url:"", source:"" });
      draw(channels.at(-1));
      list.lastElementChild.querySelector("input").focus();
    } }, "Adicionar canal"), el("button", { type:"submit", class:"primary" }, "Salvar canais")));
  const fields = [
    ["name", "Título", "text", 90], ["description", "Descrição (opcional)", "text", 180],
    ["url", "Link", "url", 300], ["source", "Página da UnB que divulga o canal", "url", 300],
  ];
  const HINTS = {
    name:"Nome do canal como o aluno vai ler.", description:"Uma linha explicando para que serve. Pode ficar vazia.",
    url:"Endereço do canal. Só links https.", source:"Página oficial da UnB que mostra que o canal é verdadeiro.",
  };
  function draw(open) {
    list.replaceChildren(...channels.map((channel, index) => {
      const title = el("strong", {}, channel.name || `Canal ${index + 1}`);
      return el("details", { class:"group channel", open:channel === open },
        el("summary", { "data-help":"Toque para abrir e editar este canal." }, title),
        el("fieldset", { class:"field-stack", "aria-label":`Canal ${index + 1}` },
          ...fields.map(([key, label, type, max]) => el("label", { class:"field-stack", "data-help":HINTS[key] }, label,
            el("input", { type, maxlength:String(max), value:channel[key], required:key !== "description",
              oninput:(event) => { channel[key] = event.target.value; if (key === "name") title.textContent = channel.name || `Canal ${index + 1}`; },
              // Campo obrigatório dentro de um grupo fechado: abre para o erro aparecer.
              oninvalid:(event) => { event.target.closest("details").open = true; } }))),
          el("div", { class:"toolbar" },
            ...[-1, 1].map(offset => el("button", {
              type:"button", disabled:index + offset < 0 || index + offset >= channels.length,
              onclick:() => {
                [channels[index], channels[index + offset]] = [channels[index + offset], channels[index]];
                draw(channel);
              },
            }, offset === -1 ? "Subir canal" : "Descer canal")),
            el("button", { type:"button", onclick:() => { channels.splice(index, 1); draw(); } }, "Remover canal"))));
    }));
  }
  draw();
  return el("section", { class:"panel" }, el("h3", {}, "Canais oficiais da UnB"),
    el("p", { class:"muted" }, "Cadastre somente canais ou contatos divulgados em páginas públicas da UnB. A lista fica visível no Mural."),
    form);
}

const FLAG_INFO = {
  data_export:["Botão Exportar meus dados (Uso de dados)", "Desligado: o botão some. O arquivo é montado no aparelho do aluno; nada passa pelo servidor."],
  password_explainer:["Explicação 'Por que pedimos a senha do SIGAA?' no login", "Desligado: o link some da tela de login. A política de privacidade continua explicando."],
  doc_student_card:["Baixar a carteirinha estudantil", "Desligado: a carteirinha não é buscada no SIGAA nem passa pelo servidor."],
  doc_transcript:["Baixar o histórico acadêmico", "Desligado: o histórico em PDF não é buscado no SIGAA nem passa pelo servidor."],
  doc_enrollment:["Emitir o atestado de matrícula", "Desligado: o atestado não é buscado no SIGAA nem passa pelo servidor."],
  doc_grades:["Emitir o relatório de notas", "Desligado: o relatório de notas não é buscado no SIGAA nem passa pelo servidor."],
  materials:["Envio de materiais", "Desligado: ninguém consegue enviar arquivos novos."],
  material_requests:["Pedidos de material (aba Pedidos, novos pedidos e atendimento)", "Desligado: a aba Pedidos some do Material das matérias, ninguém faz pedido novo nem atende os abertos. Os pedidos já feitos ficam guardados e voltam quando ligar de novo."],
  forum:["Novas dúvidas, posts e respostas", "Desligado: o mural de dúvidas fica só para leitura."],
  reviews:["Novas avaliações de docentes", "Desligado: ninguém publica avaliações novas."],
  groups:["Edição dos grupos das turmas", "Desligado: os links de grupo não podem ser mudados."],
  tutorials:["Envio de guias", "Desligado: ninguém envia guias novos."],
  reports:["Denúncias e pedidos de exclusão", "Desligado: o app não recebe denúncias."],
  lost_items:["Novos avisos de achados e perdidos", "Desligado: ninguém publica avisos novos; o mural continua visível."],
  telemetry:["Contagem opcional de uso (exige consentimento)", "Conta o uso de forma anônima, só de quem aceitou."],
  compact_cards:["Cartões do menu Mais, do Mural UnB e do planejamento compactos (descrição em até 2 linhas)", "Ligado: todos os cartões do menu Mais, do Mural UnB e do Planejamento de formatura ficam do mesmo tamanho, menores, com a descrição em até 2 linhas. Desligado: o cartão mostra a descrição inteira, ainda com o mesmo tamanho para todos."],
  absence_hours:["Simulador de faltas abre contando por hora-aula (o padrão é por dia)", "Ligado: o simulador abre em horas-aula, como o SIGAA lança. Desligado: abre por dia de aula (2 horas-aula cada). O aluno pode trocar na tela."],
  current_plan:["Permitir adicionar turmas do semestre atual no simulador (fora da matrícula)", "Deixa o aluno montar grade com turmas do semestre em andamento."],
  graduation_notice:["Pop-up obrigatório de aviso ao abrir o Planejamento de formatura", "Ligado: exibe sempre o aviso de estimativa ao entrar no Planejamento de formatura (sem reabrir ao navegar entre as opções). Desligado: oculta o pop-up inicial e mantém apenas o aviso amarelo nas telas."],
  dpo_preliminar:["Exibir edição preliminar do Anuário DPO no destaque e permitir escolha no app", "Ligado: permite mostrar edições preliminares do DPO com selo explícito e deixa o aluno alternar no app. Desligado: oculta os anos preliminares e fixa o destaque no último ano fechado."],
  campus_radar:["Radar DPO por campus em Estatísticas comparadas", "Ligado: exibe o painel por campus (Darcy Ribeiro, FCTE, FCE e FUP) com ingressantes, matriculados, concluintes, evasão, PcD e bolsas."],
  retention_ranking:["Ranking público de retenção e aprovação em Estatísticas", "Ligado: exibe a lista classificável de matérias pelo Anuário DPO e pelas amostras públicas."],
  specific_eq_alerts:["Alertas de validade em equivalências específicas de matriz", "Ligado: mostra quando uma equivalência específica de matriz tem semestre limite (end_semester) para encerramento no SIGAA."],
  free_credit_sim:["Estimador geral de créditos livres, extensão e complementares", "Ligado: libera o estimador geral de módulo livre, extensão e complementares no Planejamento de formatura e no Simulador."],
  pas_simulator:["Simulador local de nota de corte do PAS", "Ligado: exibe o simulador de argumento final (AP1 + 2×AP2 + 3×AP3) e escores do PAS com comparação às notas de corte do Cebraspe."],
  course_compare:["Comparador lado a lado de cursos e turnos", "Ligado: libera a tela de comparação lado a lado de cursos, notas de corte e séries do Anuário DPO."],
  demand_ranking:["Ranking de concorrência e vagas sem preencher em Estatísticas comparadas", "Ligado: mostra os cursos com maior e menor concorrência e os que deixaram vagas sem preencher, só com dados públicos do Cebraspe."],
  semester_quick_actions:["Mural UnB destaca os serviços da época do semestre", "Ligado: o Mural sobe para o topo os cartões que importam na fase atual do calendário acadêmico (ex.: matrícula, trancamento). Desligado: mantém a ordem padrão."],
  unb_contacts:["Diretório de contatos oficiais por unidade", "Ligado: mostra no Mural UnB e-mails e canais públicos das secretarias, sem dado pessoal."],
  link_check:["Verificação automática de links", "Ligado: uma vez por dia o servidor confere se os links do Mural UnB e das ferramentas ainda respondem e avisa no painel (menu Links do app) quando algum quebra."],
  semester_lock:["Trancamento geral do semestre", "Ligado: o simulador de trancamento oferece também a simulação de trancar o semestre inteiro."],
  mural_favorites:["Favoritos locais no Mural UnB (fixar até 4 cartões)", "Ligado: deixa cada pessoa fixar até 4 links oficiais favoritos no topo do Mural UnB, salvos só no navegador."],
};
const UPLOAD_FLAGS = ["materials", "material_requests", "forum", "reviews", "groups", "tutorials", "lost_items"];
const CLEANUP = { materials:"Materiais antigos", usage:"Registros de uso", reports:"Denúncias resolvidas", sessions:"Sessões encerradas", admin_sessions:"Sessões encerradas", rate_windows:"Janelas de cota vencidas", quotas:"Janelas de cota vencidas", events:"Eventos técnicos", app_events:"Eventos técnicos", active_users:"Registros de uso" };
const cleanupName = (key) => CLEANUP[key] || capital(key).replaceAll("_", " ");

const TABLES = {
  units:"Unidades", courses:"Cursos", curricula:"Currículos", curriculum_components:"Matérias dos currículos", professors:"Docentes", subjects:"Matérias",
  classrooms:"Turmas", classroom_professors:"Docentes das turmas", lessons:"Horários das aulas", restaurant_menus:"Cardápios do RU", shared_statistics:"Índices de turmas",
  classroom_groups:"Grupos das turmas", demo_records:"Marcas de demonstração", professor_reviews:"Avaliações de docentes", materials:"Materiais",
  material_rejections:"Envios barrados", reports:"Denúncias", lost_items:"Achados e perdidos", lost_photos:"Fotos de achados e perdidos", tutorials:"Guias",
  forum_posts:"Publicações", forum_replies:"Respostas", active_users:"Alunos ativos (anônimo)", system_flags:"Funções ligadas", admin_log:"Auditoria",
  system_texts:"Textos e links", admin_accounts:"Contas administrativas", admin_sessions:"Sessões administrativas", community_permission_uses:"Permissões usadas",
  community_upload_budgets:"Cotas de envio", app_events:"Eventos técnicos", tickets:"Chamados", ticket_messages:"Mensagens dos chamados",
  sync_state:"Estado das atualizações", sync_runs:"Histórico das atualizações", alembic_version:"Versão do banco",
};
const tableName = (name) => TABLES[name] || name;

async function system() {
  const configure = hasPermission("configure");
  const [o, health, alertInfo, sharingPolicyInfo, maintPreview, channels, calendar] = await Promise.all([
    call("/overview"),
    call("/health"),
    configure ? call("/alert").catch(() => null) : Promise.resolve(null),
    configure ? call("/sharing-policy").catch(() => null) : Promise.resolve(null),
    call("/maintenance/preview").catch(() => null),
    configure ? call("/unb-channels").catch(() => null) : Promise.resolve(null),
    configure ? call("/calendar").catch(() => null) : Promise.resolve(null),
  ]);
  const toggle = (key, label, enabled) => el("input", { type:"checkbox", role:"switch", checked:enabled, "aria-label":key, onchange:async (e) => {
    try { await call(`/flags/${key}`, { method:"PUT", body:JSON.stringify({ enabled:e.target.checked }) }); notice(`${label}: ${e.target.checked ? "ligado" : "desligado"}.`); }
    catch (error) { notice(error.message, true); e.target.checked = !e.target.checked; }
  } });
  const sys = o.system;
  const origins = Object.entries(health.metrics.origins);
  const ru = health.origins.ru;
  const healthPanel = el('section', { class: 'panel' },
    el('div', { class: 'toolbar' }, el('h2', { class: 'grow' }, 'Saúde e latência'),
      hasPermission('owner') ? el('button', { 'data-help': 'Zera só os contadores desta execução. A auditoria fica.', onclick: async () => {
        if (!await confirmation('Zerar os contadores?', 'Apenas os contadores em memória serão zerados. A auditoria continua.')) return;
        try { await call('/metrics/reset', { method: 'POST' }); notice('Contadores operacionais zerados.'); render(); } catch (failure) { notice(failure.message, true); }
      } }, 'Zerar contadores') : null),
    el('div', { class: 'facts' },
      el('p', {}, el('span', { class: 'badge ok' }, 'Banco ok'), ` PostgreSQL respondeu em ${String(health.postgresql.latency_ms).replace('.', ',')} ms.`),
      el('p', {}, el('span', { class: `badge ${ru.circuit === 'closed' ? 'ok' : 'warn'}` }, { closed: 'Cardápio ok', open: 'Usando cópia', half_open: 'Testando' }[ru.circuit]),
        ` Cardápio do RU: ${fmt(ru.origin_calls)} consultas à UnB, ${fmt(ru.shared_requests)} pedidos atendidos sem consultar de novo, ${fmt(ru.stale_served)} respostas com a cópia guardada.`),
      el('p', { class: 'muted' }, origins.length ? origins.map(([name, value]) => `${name}: última tentativa ${value.state === 'failed' ? 'falhou' : 'funcionou'} em ${when(value.last_at)}`).join(' · ') : 'Nenhuma consulta ao SIGAA desde que o servidor ligou. O painel não consulta o SIGAA só para testar.'),
      el('p', { class: 'muted' }, health.pool.size === undefined ? 'Conexões com o banco: sem dados neste ambiente.' : `Conexões com o banco: ${health.pool.in_use} em uso, ${health.pool.idle} livres, de ${health.pool.size} (mais ${Math.max(0, health.pool.overflow)} extras).`),
      health.materials_security ? el('p', { class: 'muted' }, `Antivírus dos materiais: ${(health.materials_security.engines || []).join(', ')}. ClamAV (opcional): ${{ disabled: 'não configurado', healthy: 'funcionando', unreachable: 'fora do ar (envios bloqueados por segurança)', unexpected: 'resposta estranha' }[health.materials_security.clamav?.state] || 'desconhecido'}.`) : null),
    el('details', {}, el('summary', { 'data-help': 'Os 15 endereços mais chamados e o tempo de resposta de cada um.' }, 'Tempo de resposta por endereço'),
      tableWrap(el('table', {}, el('thead', {}, el('tr', {}, ['Rota', 'Pedidos', 'Erros do servidor', 'Tempo típico', 'Quase todos em até'].map((label) => el('th', {}, label)))),
        el('tbody', {}, health.metrics.routes.slice(0, 15).map((row) => el('tr', {}, el('td', {}, `${row.method} ${row.route}`), el('td', { class: 'num' }, fmt(row.requests)), el('td', { class: 'num' }, fmt(row.errors)), el('td', { class: 'num' }, `${row.p50_ms} ms`), el('td', { class: 'num' }, `${row.p95_ms} ms`))))))));
  const setUploads = async (enabled) => {
    if (!await confirmation(enabled ? "Retomar todos os envios?" : "Pausar todos os envios?", enabled ? "Os alunos voltam a publicar." : "Ninguém publica nada novo até você retomar. O que já está no ar continua visível.")) return;
    try {
      for (const key of UPLOAD_FLAGS) await call(`/flags/${key}`, { method:"PUT", body:JSON.stringify({ enabled }) });
      notice(enabled ? "Envios retomados." : "Envios pausados.");
    } catch (error) { notice(error.message, true); }
    void render();
  };
  const flags = el("section", { class:"panel" }, el("h3", {}, "Funções do app"), el("p", { class:"muted" }, "A mudança vale na hora e o aluno vê um aviso no lugar da função."),
    hasPermission("configure") ? el("div", { class:"toolbar" },
      el("button", { type:"button", class:"danger", "data-help":"Desliga de uma vez todos os envios de alunos. Útil em um ataque de spam.", onclick:() => void setUploads(false) }, "Pausar todos os envios"),
      el("button", { type:"button", "data-help":"Religa todos os envios de alunos.", onclick:() => void setUploads(true) }, "Retomar todos os envios")) : null,
    Object.entries(o.flags).filter(([key]) => !key.startsWith("wrapped") && !["recap", "multiple_links", "test_account"].includes(key)).map(([key, enabled]) => {
      const [label, help] = FLAG_INFO[key] || [key, ""];
      return el("label", { class:"switch", "data-help":help }, el("span", {}, label), toggle(key, label, enabled));
    }));
  const protectionBadges = { ok: ['ok', 'Ligada'], warn: ['warn', 'Atenção'], unknown: ['', 'Sem como saber aqui'] };
  const protectionsPanel = el('section', { class: 'panel' }, el('h2', {}, 'Proteções do servidor'),
    el('p', { class: 'muted' }, 'Conferidas agora, por dentro do servidor. Quem tem a senha de administrador da máquina ainda pode mudar o sistema.'),
    el('div', { class: 'facts' }, (health.protections || []).map((item) => {
      const [tone, word] = protectionBadges[item.state] || protectionBadges.unknown;
      return el('p', {}, el('span', { class: `badge ${tone}` }, word), ` ${item.label}. `, el('span', { class: 'muted' }, item.detail));
    })));
  const resources = el("section", { class:"panel" }, el("h3", {}, "Recursos da instância"),
    meter("CPU da máquina", sys.cpu_percent, 100, `${sys.cpus} núcleos · carga ${sys.load_1m.toFixed(2)}`),
    meter("Memória", sys.memory_used_bytes, sys.memory_total_bytes, `${bytes(sys.memory_used_bytes)} de ${bytes(sys.memory_total_bytes)}`),
    meter("Disco (pasta dos materiais)", sys.disk_total_bytes - sys.disk_free_bytes, sys.disk_total_bytes, `${bytes(sys.disk_free_bytes)} livres de ${bytes(sys.disk_total_bytes)}`),
    el("p", { class:"muted" }, `Servidor: ${bytes(o.process.memory_bytes)} de memória, ${o.process.threads} tarefas paralelas, ligado há ${duration(o.uptime_seconds)}. Computador ligado há ${duration(sys.boot_seconds)}.`),
    el("p", { class:"muted" }, `Banco: ${bytes(o.database_bytes)} e ${o.database_connections} conexões. Materiais: ${fmt(o.materials_files)} arquivos, ${bytes(o.materials_bytes)}.`),
    el("p", { class:"muted" }, `${o.platform} · Python ${o.python} · ambiente ${o.environment}`));
  const fixedGroups = [...new Set(o.menu.map((item) => item.group))].filter((g) => !COMPATIBLE_MENU_TABS.includes(g));
  const cards = el("section", { class:"panel" }, el("h3", {}, "Cartões do menu Mais"),
    el("p", { class:"muted" }, "Vale para todos os alunos em até 1 minuto. Abas compatíveis permitem mover funcionalidades entre si com prévia antes de salvar."),
    searchable("Procurar um cartão", [
      compatibleTabsOrganizer(o.menu, o.menu_groups, () => void render()),
      ...fixedGroups.map((group) => menuOrderPanel(group, o.menu.filter((item) => item.group === group)))
    ]));
  const linkRow = (item) => {
    const input = el("input", { type:"url", "aria-label":item.label, value:item.value, placeholder:"https://", maxlength:"300", class:"grow" });
    const status = el("span", { class:"muted", role:"status" });
    return el("div", { class:"link-row", "data-search":item.label.toLowerCase() },
      el("span", { "data-help":`Endereço aberto pelo botão "${item.label.replace("Mural UnB · ", "")}". Só aceita links https. Vazio desliga o botão.` }, item.label.replace("Mural UnB · ", "")),
      el("div", { class:"toolbar" }, input, el("button", { onclick:async () => {
        try { await call(`/texts/${item.key}`, { method:"PUT", body:JSON.stringify({ value:input.value.trim() }) }); status.textContent = "Salvo."; }
        catch (error) { status.textContent = error.message; }
      } }, "Salvar"), status));
  };
  const linkGroup = (title, items) => items.length ? el("details", { class:"group" }, el("summary", {}, title, el("span", { class:"badge" }, `${items.length}`)), items.map(linkRow)) : null;
  const mural = (item) => item.label.startsWith("Mural UnB · ");
  const links = el("section", { class:"panel" }, el("h3", {}, "Links das ferramentas e do Mural UnB"),
    el("p", { class:"muted" }, "Só links https. Sem link, o botão fica desabilitado."),
    searchable("Procurar um link", present([linkGroup("Ferramentas", o.texts.filter((item) => !mural(item))), linkGroup("Mural UnB", o.texts.filter(mural))])));
  const channelPanel = channels ? officialChannelsPanel(channels) : null;
  const reminders = alertPanel(alertInfo, render, calendar);
  const sharing = sharingPolicyPanel(sharingPolicyInfo, render, calendar);
  const storage = el("section", { class:"panel" }, el("h3", {}, "Armazenamento"),
    donut(o.tables.map((t) => [t.table, t.bytes]), tableName, bytes),
    el("p", { class:"muted" }, `Banco: ${bytes(o.database_bytes)} · materiais trancados: ${bytes(o.materials_bytes)}. O que fica nos aparelhos dos alunos não é coletado.`),
    el("details", {}, el("summary", { "data-help":"Lista completa das tabelas, com linhas e espaço." }, "Ver todas as tabelas"),
      tableWrapped(["Tabela", "Linhas", "Tamanho"], o.tables.map((t) => [tableName(t.table), fmt(t.rows), bytes(t.bytes)]))));
  const maintenance = el("section", { class:"panel" }, el("h3", {}, "Manutenção e limpeza de efêmeros"),
    el("p", { class:"muted" }, "Apaga o que venceu: materiais de mais de 6 semestres, registros de uso com mais de 400 dias, denúncias resolvidas há mais de 180 dias e sessões encerradas. Nunca toca no catálogo nem na auditoria."),
    maintPreview ? tableWrapped(["Categoria vencida", "Prontos para remover"], Object.entries(maintPreview).map(([k, n]) => [cleanupName(k), fmt(n)])) : null,
    el("div", { class:"toolbar" },
      el("button", { class:"primary", hidden:!hasPermission('maintenance'), "data-help":"Apaga agora os itens contados acima. Pede confirmação.", onclick:async (e) => {
        if (!await confirmation('Executar manutenção?', 'Os itens vencidos da tabela serão apagados. A auditoria é preservada.')) return;
        e.target.disabled = true;
        try { const r = await call("/maintenance", { method:"POST" }); notice(Object.entries(r).map(([k, n]) => `${cleanupName(k)}: ${n}`).join("\n")); render(); }
        catch (error) { notice(error.message, true); e.target.disabled = false; }
      } }, "Rodar limpeza agora")));
  const statistics = statisticsPanel(render);
  return [
    pageHeader("Sistema e armazenamento", "Saúde do servidor e as opções do app.", el("button", { onclick:render }, "Atualizar")),
    sectionNav([["Saúde", healthPanel], ["Funções", flags], ["Cartões", cards], ["Links", links], ["Canais", channelPanel], ["Lembretes", reminders], ["Compartilhamento", sharing], ["Armazenamento", storage], ["Limpeza", maintenance], ["Estatísticas", statistics]]),
    healthPanel,
    protectionsPanel,
    el("div", { class:"grid g2" }, flags, resources),
    el("div", { class:"grid g2 top" }, cards, links),
    channelPanel,
    reminders,
    sharing,
    el("div", { class:"grid g2 top" }, storage, maintenance),
    statistics,
  ];
}

initializeAuth(() => {
    const requested = location.hash.slice(1);
    const permissions = { database:'owner', devices:'owner', entry:'operations', wrapped:'configure', recap:'configure', vinculos:'configure', overview: 'operations', usage: 'operations', moderation: 'moderate', community: 'moderate', data: 'moderate', breakdown: 'operations', system: 'operations', audit: 'audit', logs: 'audit', limits: 'configure', accounts: 'accounts', support: 'support', operations: 'operations', sync: 'operations', curricula: 'operations', links: 'operations', deploy: 'operations', notify: 'operations', seatmonitor: 'operations', demo: 'owner' };
    state.view = requested === 'security' || (requested in permissions && hasPermission(permissions[requested])) ? requested : hasPermission('operations') ? 'overview' : 'moderation';
    void render();
});
