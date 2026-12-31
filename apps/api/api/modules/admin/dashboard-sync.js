import { datesEditor } from './dashboard-calendar.js';
import { call, confirmation, el, hasPermission, notice, openDrawer, when } from './dashboard-core.js';
import { pageHeader, sectionNav } from './dashboard-ui.js';

const STATUS = { running: 'Executando', success: 'Atualizado', unchanged: 'Sem mudanças', failed: 'Falhou', skipped: 'Ignorado', cancelled: 'Cancelado' };
const RESOURCES = [['all', 'Rotina do catálogo'], ['offers', 'Turmas públicas'], ['calendar', 'Calendário da SAA'], ['subjects', 'Disciplinas e equivalências (rever todas)'], ['professors', 'Professores'], ['curricula', 'Currículos atuais (matrizes ativas)'], ['old_curricula', 'Currículos antigos (matrizes inativas)'], ['units', 'Unidades']];
// O que cada opção do catálogo faz, em palavras simples (aparece embaixo da lista).
const RESOURCE_HELP = {
    all: 'A mesma rodada dos horários automáticos: calendário, turmas do semestre atual e do próximo, matérias novas e, os currículos ativos uma vez por dia; docentes e currículos inativos uma vez por semana (o intervalo das inativas é ajustável em Configuração). A releitura das equivalências tem cartão próprio.',
    offers: 'Só as turmas ofertadas (horários, vagas, professores) do semestre atual e do próximo. É a opção mais rápida para ver vagas atualizadas.',
    calendar: 'Só as datas do calendário acadêmico publicadas pela Secretaria de Administração Acadêmica (SAA).',
    subjects: 'Relê todas as disciplinas de uma vez, com pré-requisitos e equivalências (o Mapa de equivalências). É a opção mais demorada.',
    professors: 'Só a lista de docentes do SIGAA público.',
    curricula: 'Só as estruturas curriculares (fluxos) ativas; de inativa, busca apenas a que ainda não está guardada.',
    old_curricula: 'Relê só as estruturas curriculares inativas. Funciona mesmo com a releitura automática delas desligada.',
    units: 'Só a lista de departamentos, faculdades e institutos.',
};
const SOURCE_LABELS = { catalog: 'Catálogo', equivalences: 'Disciplinas e equivalências', restaurant: 'Cardápio do RU', tamburetei: 'Tamburetei (PAS e taxas)', transport: 'Circular Darcy Ribeiro', dpo: 'Anuário do DPO', cebraspe: 'Boletins Cebraspe' };
const TRIGGER = { schedule: 'Agendada', manual: 'Manual' };
const NUMBERS = [
    ['timeout_seconds', 'Tempo limite do catálogo (segundos)', 60, 7200],
    ['backoff_minutes', 'Espera inicial após falha (minutos)', 5, 120],
    ['max_backoff_hours', 'Espera máxima após falhas (horas)', 1, 24],
    ['manual_cooldown_seconds', 'Pausa entre execuções manuais (segundos)', 60, 3600],
    ['startup_max_age_hours', 'Sincronizar ao iniciar se o último sucesso for mais velho que (horas)', 1, 24],
    ['history_limit', 'Execuções guardadas no histórico', 50, 1000],
    ['equivalences_cycle_days', 'Equivalências: dias para reler todas as disciplinas (1 relê tudo a cada dia)', 1, 30],
];
const fmt = (value) => (value === null || value === undefined ? '—' : new Intl.NumberFormat('pt-BR').format(value));
const date = (iso) => (iso ? when(iso) : '—');

const TONE = { success: 'ok', unchanged: 'ok', failed: 'warn', cancelled: 'warn' };
const fact = (label, value) => el('div', { class: 'fact' }, el('span', { 'data-help': '' }, label), el('strong', {}, value));

// Os dados abrem no painel lateral: dentro do cartão esticavam todos os cartões e sumiam quando a tela se atualizava.
function detailsButton(label, details) {
    if (!details) return null;
    const hasContent = details.facts?.length || details.tables?.some((table) => table.rows.length) || details.note;
    if (!hasContent) return null;
    const open = () => openDrawer(
        el('h2', {}, label),
        details.facts?.length ? el('div', { class: 'facts' }, details.facts.map((item) => el('div', { class: 'fact' }, el('span', {}, item.label), el('strong', {}, item.value)))) : null,
        (details.tables || []).filter((table) => table.rows.length).map((table) => el('div', { class: 'table-scroll' },
            el('table', {}, el('caption', {}, table.title),
                el('thead', {}, el('tr', {}, table.columns.map((column) => el('th', {}, column)))),
                el('tbody', {}, table.rows.map((row) => el('tr', {}, row.map((cell) => el('td', {}, cell)))))))),
        details.note ? el('p', { class: 'muted' }, details.note) : null);
    return el('button', { type: 'button', class: 'source-data', 'data-help': 'O que esta fonte tem agora: anos, contagens e arquivos, sem precisar abrir o banco.', onclick: open }, 'Ver os dados desta fonte');
}

// A tela se atualiza sozinha durante uma execução: a escolha do recurso não pode voltar ao padrão.
let chosenResource = 'all';

function sourceCard(source, render, details) {
    const resourceHelp = el('p', { class: 'muted' }, RESOURCE_HELP[chosenResource]);
    const resource = el('select', { 'aria-label': 'Recurso do catálogo', disabled: source.running, onchange: (event) => { chosenResource = event.target.value; resourceHelp.textContent = RESOURCE_HELP[chosenResource] || ''; } }, RESOURCES.map(([value, label]) => el('option', { value, selected: value === chosenResource }, label)));
    const run = async () => {
        if (!await confirmation(`Sincronizar agora: ${source.label}?`, 'Roda em segundo plano e consulta só fontes públicas. O resultado aparece no histórico.')) return;
        try { await call(`/sync/${source.key}/run?resource=${source.key === 'catalog' ? resource.value : 'all'}`, { method: 'POST' }); notice('Sincronização iniciada em segundo plano.'); render(); }
        catch (error) { notice(error.message, true); }
    };
    const cancel = async () => {
        if (!await confirmation('Cancelar sincronização?', 'Aguarda o encerramento seguro do coletor. O último catálogo válido é preservado.')) return;
        try { await call(`/sync/${source.key}/cancel`, { method: 'POST' }); notice('Cancelamento solicitado. Pode levar até 30 segundos.'); render(); }
        catch (error) { notice(error.message, true); }
    };
    const status = source.running ? 'Sincronizando…' : STATUS[source.last_status] || 'Nunca rodou';
    return el('section', { class: 'panel source' },
        el('div', { class: 'toolbar' }, el('h3', { class: 'grow', 'data-help': source.enabled ? `Atualiza sozinho às ${source.scheduled_times.join(', ')} (horário de Brasília).` : 'A atualização automática desta fonte está desligada.' }, source.label),
            el('span', { class: `badge ${source.running ? 'ok' : TONE[source.last_status] || ''}` }, status)),
        source.running ? el('p', { class: 'muted' }, `${source.stage || 'Em segundo plano'} · prazo: ${date(source.deadline_at)}`) : null,
        source.consecutive_failures ? el('p', { class: 'error' }, `${source.consecutive_failures} falha(s) seguidas`) : null,
        el('div', { class: 'facts' },
            fact('Último sucesso', date(source.last_success_at)),
            fact('Última consulta', date(source.last_attempt_at)),
            fact('Última mudança real', date(source.last_change_at)),
            fact('Próxima execução', source.enabled ? date(source.next_run_at) : 'Desligada'),
            fact('Registros', fmt(source.records))),
        detailsButton(source.label, details),
        source.key === 'catalog' ? resourceHelp : null,
        el('div', { class: 'toolbar bottom' },
            source.key === 'catalog' ? resource : null,
            hasPermission('operations') ? el('button', { class: 'primary', disabled: source.running, onclick: run }, source.key === 'catalog' ? 'Atualizar catálogo agora' : 'Sincronizar agora') : null,
            source.running ? el('button', { onclick: cancel }, 'Cancelar execução') : null));
}

function settingsForm(settings, render) {
    const field = (name, label, attrs) => el('label', {}, label, el('input', { name, required: true, ...attrs }));
    const toggle = (name, label) => el('label', { class: 'switch' }, el('span', {}, label), el('input', { type: 'checkbox', name, checked: settings[name] }));
    return el('form', { class: 'panel', onsubmit: async (event) => {
        event.preventDefault();
        const data = new FormData(event.currentTarget);
        const body = {
            old_curricula_interval_days: Number(data.get('old_curricula_interval_days')),
            scheduler_enabled: settings.scheduler_enabled,
            catalog_enabled: data.get('catalog_enabled') === 'on',
            equivalences_enabled: data.get('equivalences_enabled') === 'on',
            equivalences_time: String(data.get('equivalences_time')).trim(),
            restaurant_enabled: data.get('restaurant_enabled') === 'on',
            transport_enabled: data.get('transport_enabled') === 'on',
            tamburetei_enabled: data.get('tamburetei_enabled') === 'on',
            dpo_enabled: data.get('dpo_enabled') === 'on',
            cebraspe_enabled: data.get('cebraspe_enabled') === 'on',
            old_curricula_enabled: data.get('old_curricula_enabled') === 'on',
            catalog_times: String(data.get('catalog_times')).split(',').map((value) => value.trim()).filter(Boolean),
            restaurant_time: String(data.get('restaurant_time')).trim(),
            transport_time: String(data.get('transport_time')).trim(),
            tamburetei_time: String(data.get('tamburetei_time')).trim(),
            dpo_time: String(data.get('dpo_time')).trim(),
            cebraspe_time: String(data.get('cebraspe_time')).trim(),
        };
        for (const [key] of NUMBERS) body[key] = Number(data.get(key));
        if (!await confirmation('Salvar a configuração?', 'Os próximos horários são recalculados agora. Exige MFA recente.')) return;
        try { await call('/sync/settings', { method: 'PUT', body: JSON.stringify(body) }); notice('Configuração salva e registrada na auditoria.'); render(); }
        catch (error) { notice(error.message, true); }
    } },
    el('h3', {}, 'Configuração'),
    el('p', { class: 'muted' }, 'Horários no fuso America/Sao_Paulo. Os limites seguros são fixos no servidor; este painel só escolhe dentro deles. Só as fontes conhecidas podem ser sincronizadas.'),
    el('div', { class: 'grid g2' },
        toggle('catalog_enabled', 'Catálogo ligado'),
        field('catalog_times', 'Horários do catálogo (HH:MM separados por vírgula, 1 a 6, 1 h de distância)', { value: settings.catalog_times.join(', '), pattern: '^\\s*([01]\\d|2[0-3]):[0-5]\\d(\\s*,\\s*([01]\\d|2[0-3]):[0-5]\\d)*\\s*$' }),
        toggle('equivalences_enabled', 'Disciplinas e equivalências ligadas'),
        field('equivalences_time', 'Horário das equivalências (HH:MM)', { value: settings.equivalences_time, pattern: '^([01]\\d|2[0-3]):[0-5]\\d$' }),
        toggle('restaurant_enabled', 'Verificação diária do RU ligada'),
        field('restaurant_time', 'Horário do RU (HH:MM)', { value: settings.restaurant_time, pattern: '^([01]\\d|2[0-3]):[0-5]\\d$' }),
        toggle('transport_enabled', 'Circular Darcy Ribeiro'),
        field('transport_time', 'Horário do Circular (HH:MM)', { value: settings.transport_time || '06:00', pattern: '^([01]\\d|2[0-3]):[0-5]\\d$' }),
        toggle('tamburetei_enabled', 'Dados públicos Tamburetei (PAS e taxas) ligados'),
        field('tamburetei_time', 'Horário do Tamburetei (HH:MM)', { value: settings.tamburetei_time, pattern: '^([01]\\d|2[0-3]):[0-5]\\d$' }),
        toggle('dpo_enabled', 'Anuário do DPO ligado'),
        field('dpo_time', 'Horário do Anuário do DPO (HH:MM)', { value: settings.dpo_time, pattern: '^([01]\\d|2[0-3]):[0-5]\\d$' }),
        toggle('cebraspe_enabled', 'Boletins Cebraspe (PAS/Vestibular/Enem) ligados'),
        field('cebraspe_time', 'Horário do Cebraspe (HH:MM)', { value: settings.cebraspe_time || '02:00', pattern: '^([01]\\d|2[0-3]):[0-5]\\d$' }),
        NUMBERS.map(([key, label, min, max]) => el('label', {}, label,
            el('input', { name: key, type: 'number', min, max, step: 1, required: true, value: settings[key] }),
            el('small', { class: 'muted' }, `Entre ${fmt(min)} e ${fmt(max)}`)))),
    el('h4', {}, 'Matrizes curriculares inativas'),
    el('p', { class: 'muted' }, 'As matrizes ativas são relidas todo dia. As inativas quase não mudam: têm intervalo próprio e, desligadas, ficam como já estão guardadas.'),
    el('div', { class: 'grid g2' },
        toggle('old_curricula_enabled', 'Reler as matrizes inativas automaticamente'),
        el('label', {}, 'Intervalo entre releituras das inativas (dias)',
            el('input', { name: 'old_curricula_interval_days', type: 'number', min: 1, max: 365, step: 1, required: true, value: settings.old_curricula_interval_days }),
            el('small', { class: 'muted' }, 'De 1 a 365. O padrão é 7 (uma vez por semana).'))),
    el('button', { type: 'submit', class: 'primary' }, 'Salvar configuração'));
}

function historyTable(page, state, render) {
    const select = (name, label, options) => el('select', { 'aria-label': label, onchange: (event) => { state[name] = event.target.value; state.page = 1; render(); } },
        options.map(([value, label]) => el('option', { value, selected: state[name] === value }, label)));
    const pages = Math.max(1, Math.ceil(page.total / page.page_size));
    return el('div', { class: 'panel' },
        el('div', { class: 'toolbar' }, el('h3', { class: 'grow' }, 'Histórico'),
            select('source', 'Fonte', [['', 'Todas as fontes'], ...Object.entries(SOURCE_LABELS)]),
            select('status', 'Resultado', [['', 'Todos os resultados'], ['running', 'Executando'], ['success', 'Atualizado'], ['unchanged', 'Sem mudanças'], ['failed', 'Falhou'], ['skipped', 'Ignorado'], ['cancelled', 'Cancelado']])),
        page.items.length
            ? el('div', { class: 'table-scroll' }, el('table', {}, el('thead', {}, el('tr', {}, ['Quando', 'Fonte', 'Origem', 'Resultado', 'Registros', 'Detalhe'].map((label) => el('th', {}, label)))),
                el('tbody', {}, page.items.map((run) => el('tr', {},
                    el('td', {}, date(run.started_at)), el('td', {}, run.source === 'catalog' ? `Catálogo · ${RESOURCES.find(([key]) => key === run.resource)?.[1] || 'completo'}` : SOURCE_LABELS[run.source] || run.source),
                    el('td', {}, TRIGGER[run.trigger] || run.trigger), el('td', {}, STATUS[run.status] || run.status, run.changed ? ' (houve mudança)' : ''),
                    el('td', { class: 'num' }, fmt(run.records)), el('td', {}, run.error || '', run.metrics?.stale_steps ? el('p', { class: 'muted' }, 'Uma etapa de apoio (unidades ou currículos) não respondeu; ficaram os dados anteriores e ela é refeita na próxima rodada.') : null, Object.keys(run.metrics || {}).length ? el('details', {}, el('summary', {}, 'Medições da carga'), el('p', { class: 'muted' }, `Antes: ${fmt(run.metrics.before)} · Depois: ${fmt(run.metrics.after)} · Inseridos: ${fmt(run.metrics.inserted)} · Alterados: ${fmt(run.metrics.changed)} · Inalterados: ${fmt(run.metrics.unchanged)} · Vínculos removidos: ${fmt(run.metrics.removed)} · Carga: ${fmt(run.metrics.duration_ms)} ms`), el('p', { class: 'muted' }, `Banco: ${fmt(run.metrics.database_bytes_before)} → ${fmt(run.metrics.database_bytes_after)} bytes · Índices: ${fmt(run.metrics.index_bytes_before)} → ${fmt(run.metrics.index_bytes_after)} bytes`)) : null))))))
            : el('p', { class: 'muted' }, 'Nenhuma execução registrada com este filtro.'),
        el('div', { class: 'pager' }, el('button', { disabled: state.page <= 1, onclick: () => { state.page -= 1; render(); } }, 'Anterior'),
            el('span', { class: 'muted' }, `Página ${page.page} de ${pages}`),
            el('button', { disabled: state.page >= pages, onclick: () => { state.page += 1; render(); } }, 'Próxima')));
}

const historyState = { source: '', status: '', page: 1 };
let refreshTimer;

const SAMPLE_SEMESTER = JSON.stringify({
    '2028.1': {
        semester: '2028.1',
        name: '1º Semestre de 2028',
        period: { start: '2028-03-06', end: '2028-07-15' },
        classes: { start: '2028-03-06', end: '2028-07-08', instructional_days: 100 },
        events: [
            { name: 'Matrícula', start_date: '2028-02-20', end_date: '2028-02-28', category: 'enrollment' },
            { id: 'semester_end', name: 'Fim do período letivo', start_date: '2028-07-15', end_date: '2028-07-15', category: 'academic' },
            { id: 'grades_consolidation', name: 'Consolidação de menções', start_date: '2028-07-16', end_date: '2028-07-22', category: 'academic' },
        ],
    },
}, null, 2);

function calendarPanel(calendar, active, render) {
    if (!calendar) return null;
    const editor = el('textarea', { rows: 8, spellcheck: 'false' }, JSON.stringify(calendar.custom || {}, null, 2));
    const file = el('input', { type: 'file', accept: '.json,application/json', 'aria-label': 'Selecionar JSON do calendário', onchange: async (event) => {
        const input = event.target;
        const source = input.files?.[0];
        if (!source) return;
        try {
            if (source.size > 512 * 1024) throw new Error();
            const data = JSON.parse(await source.text());
            const semesters = data?.semesters ?? data;
            if (!semesters || typeof semesters !== 'object' || Array.isArray(semesters)) throw new Error();
            editor.value = JSON.stringify({ ...JSON.parse(editor.value || '{}'), ...semesters }, null, 2);
            notice('Arquivo lido. Confira os períodos e salve o calendário.');
        } catch {
            notice('Selecione um JSON de calendário válido, de até 512 KB.', true);
        } finally {
            input.value = '';
        }
    } });
    return el('section', { class: 'panel' },
        el('h3', {}, 'Calendário acadêmico'),
        el('p', { class: 'muted' }, `Semestre atual: ${calendar.current_semester} · próximo: ${calendar.next_semester} · matrícula aberta agora: ${calendar.enrollment_active ? 'sim' : 'não'}. Semestres coletados: ${calendar.collected?.join(', ') || 'nenhum ainda'}.`),
        datesEditor(calendar, render, { collecting: active }),
        el('details', { class: 'group' }, el('summary', { 'data-help': 'Para casos especiais, como prazos de matrícula. No dia a dia use as datas acima.' }, 'Ajustes avançados (JSON)'),
        el('div', { class: 'toolbar' },
            el('button', { type: 'button', disabled: active, onclick: async () => {
                try {
                    await call('/sync/catalog/run?resource=calendar', { method: 'POST' });
                    notice('Consulta ao calendário oficial iniciada.');
                    void render();
                } catch (error) { notice(error.message, true); }
            } }, 'Consultar calendário da SAA'),
            el('label', {}, 'Importar arquivo JSON', file)),
        el('label', {}, 'Ajustes manuais (JSON)', editor),
        el('div', { class: 'toolbar' },
            el('button', { type: 'button', onclick: () => {
                try {
                    const current = JSON.parse(editor.value || '{}');
                    const sample = JSON.parse(SAMPLE_SEMESTER);
                    editor.value = JSON.stringify({ ...current, ...sample }, null, 2);
                } catch { editor.value = SAMPLE_SEMESTER; }
            } }, 'Inserir modelo de exemplo'),
            el('button', { class: 'primary', type: 'button', onclick: async () => {
                let parsed;
                try { parsed = JSON.parse(editor.value || '{}'); }
                catch { return notice('JSON inválido no calendário.', true); }
                const semesters = parsed && typeof parsed === 'object' && 'semesters' in parsed ? parsed.semesters : parsed;
                if (!await confirmation('Salvar calendário customizado?', 'Atualiza o calendário usado pela API e pelo app web em até 1 minuto.')) return;
                try {
                    await call('/calendar', { method: 'PUT', body: JSON.stringify({ semesters }) });
                    notice('Calendário customizado salvo.');
                    render();
                } catch (error) { notice(error.message, true); }
            } }, 'Salvar calendário'))));
}

function schedulerPanel(overview, render) {
    const on = overview.scheduler_enabled;
    const canChange = hasPermission('configure') && overview.scheduler_process;
    const toggle = el('input', { type: 'checkbox', checked: overview.settings.scheduler_enabled, disabled: !canChange, onchange: async (event) => {
        const enabled = event.target.checked;
        const ok = await confirmation(enabled ? 'Ligar o agendador?' : 'Desligar o agendador?',
            enabled ? 'As fontes voltam a se atualizar sozinhas nos horários configurados. Exige MFA recente.' : 'Nenhuma fonte se atualiza sozinha até você ligar de novo; o botão "Sincronizar agora" continua funcionando. Exige MFA recente.');
        if (!ok) { event.target.checked = !enabled; return; }
        try { await call('/sync/scheduler', { method: 'POST', body: JSON.stringify({ enabled }) }); notice(enabled ? 'Agendador ligado.' : 'Agendador desligado.'); render(); }
        catch (error) { event.target.checked = !enabled; notice(error.message, true); }
    } });
    return el('section', { class: 'panel' },
        el('div', { class: 'toolbar' },
            el('h3', { class: 'grow', 'data-help': 'O agendador é o relógio interno da API: nos horários de cada fonte ele dispara a atualização sozinho, em segundo plano. Desligado, nada roda sozinho; o botão "Sincronizar agora" continua funcionando.' }, 'Agendador'),
            el('span', { class: `badge ${on ? 'ok' : 'warn'}` }, on ? 'Ligado' : 'Desligado')),
        el('p', { class: 'muted' }, 'É ele que mantém turmas, matérias, equivalências, cardápio, Circular, Tamburetei e Anuário do DPO em dia, cada um no seu horário (abaixo, em Configuração). Com vários processos da API, só um executa cada rodada.'),
        !overview.scheduler_process ? el('p', { class: 'notice' }, 'Este processo foi iniciado em modo offline (ou de testes): o agendador não pode ser ligado agora. Suba o Followw sem -Offline.') : null,
        el('label', { class: 'switch' }, el('span', { 'data-help': 'Liga ou desliga todas as atualizações automáticas de uma vez, sem perder os horários.' }, 'Atualizações automáticas ligadas'), toggle));
}

function cebraspePanel(info, render) {
    if (!info) return null;
    const sources = (info.extra_sources || []).map((item) => ({ ...item }));
    const editable = hasPermission('configure');
    const list = el('div', { class: 'field-stack' });
    const dpoDiag = info.diagnostics?.dpo || {};
    const cebDiag = info.diagnostics?.cebraspe || {};

    function draw() {
        list.replaceChildren(...sources.map((src, index) => el('div', { class: 'grid g3', style: 'align-items:end;margin-bottom:.5rem' },
            el('label', { class: 'form-field' }, 'Modalidade',
                el('select', { disabled: !editable, onchange: (e) => { src.kind = e.target.value; } },
                    [['pas', 'PAS UnB'], ['vestibular', 'Vestibular UnB'], ['enem', 'Acesso Enem UnB']].map(([val, lbl]) => el('option', { value: val, selected: src.kind === val }, lbl)))),
            el('label', { class: 'form-field' }, 'Ciclo / Ano (opcional)',
                el('input', { type: 'text', maxlength: '24', placeholder: 'Ex.: 2024–2026 ou 2027', value: src.label || '', disabled: !editable, oninput: (e) => { src.label = e.target.value; } })),
            el('div', { class: 'toolbar' },
                el('input', { type: 'url', class: 'grow', placeholder: 'https://cdn.cebraspe.org.br/...pdf', value: src.url || '', disabled: !editable, oninput: (e) => { src.url = e.target.value; } }),
                editable ? el('button', { type: 'button', onclick: () => { sources.splice(index, 1); draw(); } }, 'Remover') : null))));
    }
    draw();

    const save = async () => {
        try {
            await call('/sync/cebraspe-sources', { method: 'PUT', body: JSON.stringify(sources.filter((s) => s.url?.trim())) });
            notice('Fontes extras do Cebraspe salvas e registradas na auditoria.');
            render();
        } catch (error) { notice(error.message, true); }
    };

    const diagRows = (dpoDiag.unmatched_items || []).map((item) => [
        'DPO Anuário', item.name, item.unit, item.shift, item.degree,
    ]).concat((cebDiag.unmatched_items || []).map((item) => [
        'Cebraspe PAS/Vest', item.name, item.unit, item.shift, item.degree,
    ]));

    return el('section', { class: 'panel' },
        el('h3', { 'data-help': 'Permite cadastrar boletins oficiais adicionais do Cebraspe (PAS, Vestibular UnB ou Acesso Enem) em HTTPS e mostra cursos ainda sem par direto no DPO/Cebraspe.' }, 'Fontes oficiais do Cebraspe e casamento de cursos'),
        el('p', { class: 'muted' }, `Ligação direta atual: DPO ${fmt(dpoDiag.matched)}/${fmt(dpoDiag.total)} cursos · Cebraspe PAS ${fmt(cebDiag.matched_pas)}/${fmt(cebDiag.eligible)} · Vestibular ${fmt(cebDiag.matched_vestibular)}/${fmt(cebDiag.eligible)}.`),
        editable ? el('div', { class: 'field-stack' },
            list,
            el('div', { class: 'toolbar' },
                el('button', { type: 'button', onclick: () => { sources.push({ kind: 'pas', label: '', url: '' }); draw(); } }, 'Adicionar boletim oficial (HTTPS)'),
                el('button', { type: 'button', class: 'primary', onclick: save }, 'Salvar fontes do Cebraspe'))) : null,
        diagRows.length ? el('details', { style: 'margin-top:.75rem' },
            el('summary', {}, `Diagnóstico de cursos sem par direto (${fmt(diagRows.length)})`),
            el('div', { class: 'table-scroll' }, el('table', {},
                el('thead', {}, el('tr', {}, ['Origem', 'Curso (Followw)', 'Unidade', 'Turno', 'Grau'].map((col) => el('th', {}, col)))),
                el('tbody', {}, diagRows.map((row) => el('tr', {}, row.map((cell) => el('td', {}, cell)))))))) : null);
}

const progress = () => {
    const query = new URLSearchParams({ page: String(historyState.page), page_size: '15' });
    for (const key of ['source', 'status']) if (historyState[key]) query.set(key, historyState[key]);
    return Promise.all([call('/sync'), call(`/sync/history?${query}`), call('/sync/details').catch(() => ({}))]);
};
const isRunning = (overview) => overview.sources.some((source) => source.running);

export async function syncView(render) {
    clearTimeout(refreshTimer);
    const [[overview, history, details], resources, calendar, cebInfo] = await Promise.all([
        progress(),
        call('/sync/resources'),
        hasPermission('configure') ? call('/calendar').catch(() => null) : Promise.resolve(null),
        call('/sync/cebraspe-sources').catch(() => null),
    ]);
    const sourceCards = (now, extra) => now.sources.map((source) => sourceCard(source, render, extra[source.key]));
    const sources = el('div', { class: 'grid g2 sources' }, sourceCards(overview, details));
    const calendarSection = calendarPanel(calendar, overview.sources.some((source) => source.key === 'catalog' && source.running), render);
    const cebSection = cebraspePanel(cebInfo, render);
    const activity = el('section', { class: 'panel' }, el('h3', {}, 'Atividade da comunidade'),
        el('p', { class: 'muted' }, 'Só números somados: a última atividade aparece em hora cheia e nada liga um item a quem o publicou.'),
        el('div', { class: 'table-scroll' }, el('table', {}, el('thead', {}, el('tr', {}, ['Recurso', 'Última atividade (hora)', 'Nas últimas 24 h', 'Total'].map((label) => el('th', {}, label)))),
            el('tbody', {}, resources.map((item) => el('tr', {}, el('td', {}, item.label), el('td', {}, item.last_activity_hour ? new Date(item.last_activity_hour).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' }) : '—'), el('td', { class: 'num' }, fmt(item.last_24_hours)), el('td', { class: 'num' }, fmt(item.total))))))));
    const settings = hasPermission('configure') ? settingsForm(overview.settings, render) : null;
    const historySection = el('div', {}, historyTable(history, historyState, render));
    // Enquanto algo roda, só os cartões e o histórico mudam: redesenhar a página apagava o que estava sendo digitado.
    const refresh = async () => {
        if (!sources.isConnected) return;
        if (!sources.contains(document.activeElement) && !historySection.contains(document.activeElement)) {
            try {
                const [now, runs, extra] = await progress();
                sources.replaceChildren(...sourceCards(now, extra));
                historySection.replaceChildren(historyTable(runs, historyState, render));
                if (!isRunning(now)) return;
            } catch (error) { if (error.name === 'AbortError') return; }
        }
        refreshTimer = setTimeout(refresh, 5000);
    };
    if (isRunning(overview)) refreshTimer = setTimeout(refresh, 5000);
    const scheduler = schedulerPanel(overview, render);
    return [
        pageHeader('Sincronização e catálogos', 'Atualização dos dados públicos da UnB. Se uma fonte falhar, o último dado válido continua valendo.', el('button', { onclick: render }, 'Atualizar')),
        sectionNav([['Agendador', scheduler], ['Fontes', sources], ['Cebraspe e DPO', cebSection], ['Calendário', calendarSection], ['Atividade', activity], ['Configuração', settings], ['Histórico', historySection]]),
        scheduler,
        sources,
        cebSection,
        calendarSection,
        activity,
        settings,
        historySection,
    ];
}
