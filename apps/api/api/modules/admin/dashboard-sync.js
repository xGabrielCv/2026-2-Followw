import { datesEditor } from './dashboard-calendar.js';
import { call, confirmation, el, hasPermission, notice, when } from './dashboard-core.js';
import { pageHeader, sectionNav } from './dashboard-ui.js';

const STATUS = { running: 'Executando', success: 'Atualizado', unchanged: 'Sem mudanças', failed: 'Falhou', skipped: 'Ignorado', cancelled: 'Cancelado' };
const RESOURCES = [['all', 'Rotina do catálogo'], ['offers', 'Turmas públicas'], ['calendar', 'Calendário da SAA'], ['subjects', 'Disciplinas (rever todas)'], ['professors', 'Professores'], ['curricula', 'Currículos'], ['units', 'Unidades']];
const TRIGGER = { schedule: 'Agendada', manual: 'Manual' };
const NUMBERS = [
    ['timeout_seconds', 'Tempo limite do catálogo (segundos)', 60, 7200],
    ['backoff_minutes', 'Espera inicial após falha (minutos)', 5, 120],
    ['max_backoff_hours', 'Espera máxima após falhas (horas)', 1, 24],
    ['manual_cooldown_seconds', 'Pausa entre execuções manuais (segundos)', 60, 3600],
    ['startup_max_age_hours', 'Sincronizar ao iniciar se o último sucesso for mais velho que (horas)', 1, 24],
    ['history_limit', 'Execuções guardadas no histórico', 50, 1000],
];
const fmt = (value) => (value === null || value === undefined ? '—' : new Intl.NumberFormat('pt-BR').format(value));
const date = (iso) => (iso ? when(iso) : '—');

const TONE = { success: 'ok', unchanged: 'ok', failed: 'warn', cancelled: 'warn' };
const fact = (label, value) => el('div', { class: 'fact' }, el('span', { 'data-help': '' }, label), el('strong', {}, value));

function sourceCard(source, render) {
    const resource = el('select', { 'aria-label': 'Recurso do catálogo', disabled: source.running }, RESOURCES.map(([value, label]) => el('option', { value }, label)));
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
            catalog_enabled: data.get('catalog_enabled') === 'on',
            restaurant_enabled: data.get('restaurant_enabled') === 'on',
            transport_enabled: data.get('transport_enabled') === 'on',
            tamburetei_enabled: data.get('tamburetei_enabled') === 'on',
            catalog_times: String(data.get('catalog_times')).split(',').map((value) => value.trim()).filter(Boolean),
            restaurant_time: String(data.get('restaurant_time')).trim(),
            transport_time: String(data.get('transport_time')).trim(),
            tamburetei_time: String(data.get('tamburetei_time')).trim(),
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
        toggle('restaurant_enabled', 'Verificação diária do RU ligada'),
        field('restaurant_time', 'Horário do RU (HH:MM)', { value: settings.restaurant_time, pattern: '^([01]\\d|2[0-3]):[0-5]\\d$' }),
        toggle('transport_enabled', 'Circular Darcy Ribeiro'),
        field('transport_time', 'Horário do Circular (HH:MM)', { value: settings.transport_time || '06:00', pattern: '^([01]\\d|2[0-3]):[0-5]\\d$' }),
        toggle('tamburetei_enabled', 'Dados públicos Tamburetei (PAS/DPO) ligados'),
        field('tamburetei_time', 'Horário do Tamburetei (HH:MM)', { value: settings.tamburetei_time, pattern: '^([01]\\d|2[0-3]):[0-5]\\d$' }),
        NUMBERS.map(([key, label, min, max]) => el('label', {}, label,
            el('input', { name: key, type: 'number', min, max, step: 1, required: true, value: settings[key] }),
            el('small', { class: 'muted' }, `Entre ${fmt(min)} e ${fmt(max)}`)))),
    el('button', { type: 'submit', class: 'primary' }, 'Salvar configuração'));
}

function historyTable(page, state, render) {
    const select = (name, options) => el('select', { onchange: (event) => { state[name] = event.target.value; state.page = 1; render(); } },
        options.map(([value, label]) => el('option', { value, selected: state[name] === value }, label)));
    const pages = Math.max(1, Math.ceil(page.total / page.page_size));
    return el('div', { class: 'panel' },
        el('div', { class: 'toolbar' }, el('h3', { class: 'grow' }, 'Histórico'),
            select('source', [['', 'Todas as fontes'], ['catalog', 'Catálogo'], ['restaurant', 'Cardápio do RU'], ['tamburetei', 'Tamburetei (PAS/DPO)'], ['transport', 'Circular Darcy Ribeiro']]),
            select('status', [['', 'Todos os resultados'], ['running', 'Executando'], ['success', 'Atualizado'], ['unchanged', 'Sem mudanças'], ['failed', 'Falhou'], ['skipped', 'Ignorado'], ['cancelled', 'Cancelado']])),
        page.items.length
            ? el('div', { class: 'table-scroll' }, el('table', {}, el('thead', {}, el('tr', {}, ['Quando', 'Fonte', 'Origem', 'Resultado', 'Registros', 'Detalhe'].map((label) => el('th', {}, label)))),
                el('tbody', {}, page.items.map((run) => el('tr', {},
                    el('td', {}, date(run.started_at)), el('td', {}, run.source === 'catalog' ? `Catálogo · ${RESOURCES.find(([key]) => key === run.resource)?.[1] || 'completo'}` : run.source === 'tamburetei' ? 'Tamburetei (PAS/DPO)' : run.source === 'transport' ? 'Circular Darcy Ribeiro' : 'Cardápio do RU'),
                    el('td', {}, TRIGGER[run.trigger] || run.trigger), el('td', {}, STATUS[run.status] || run.status, run.changed ? ' (houve mudança)' : ''),
                    el('td', { class: 'num' }, fmt(run.records)), el('td', {}, run.error || '', Object.keys(run.metrics || {}).length ? el('details', {}, el('summary', {}, 'Medições da carga'), el('p', { class: 'muted' }, `Antes: ${fmt(run.metrics.before)} · Depois: ${fmt(run.metrics.after)} · Inseridos: ${fmt(run.metrics.inserted)} · Alterados: ${fmt(run.metrics.changed)} · Inalterados: ${fmt(run.metrics.unchanged)} · Vínculos removidos: ${fmt(run.metrics.removed)} · Carga: ${fmt(run.metrics.duration_ms)} ms`), el('p', { class: 'muted' }, `Banco: ${fmt(run.metrics.database_bytes_before)} → ${fmt(run.metrics.database_bytes_after)} bytes · Índices: ${fmt(run.metrics.index_bytes_before)} → ${fmt(run.metrics.index_bytes_after)} bytes`)) : null))))))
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

export async function syncView(render) {
    clearTimeout(refreshTimer);
    const query = new URLSearchParams({ page: String(historyState.page), page_size: '15' });
    for (const key of ['source', 'status']) if (historyState[key]) query.set(key, historyState[key]);
    const [overview, history, resources, calendar] = await Promise.all([
        call('/sync'),
        call(`/sync/history?${query}`),
        call('/sync/resources'),
        hasPermission('configure') ? call('/calendar').catch(() => null) : Promise.resolve(null),
    ]);
    if (overview.sources.some((source) => source.running)) {
        const refresh = () => {
            if (location.hash !== '#sync') return;
            if (document.activeElement?.closest('#main form, dialog')) {
                refreshTimer = setTimeout(refresh, 5000);
                return;
            }
            void render();
        };
        refreshTimer = setTimeout(refresh, 5000);
    }
    const sources = el('div', { class: 'grid g2 top' }, overview.sources.map((source) => sourceCard(source, render)));
    const calendarSection = calendarPanel(calendar, overview.sources.some((source) => source.key === 'catalog' && source.running), render);
    const activity = el('section', { class: 'panel' }, el('h3', {}, 'Atividade da comunidade'),
        el('p', { class: 'muted' }, 'Só números somados: a última atividade aparece em hora cheia e nada liga um item a quem o publicou.'),
        el('div', { class: 'table-scroll' }, el('table', {}, el('thead', {}, el('tr', {}, ['Recurso', 'Última atividade (hora)', 'Nas últimas 24 h', 'Total'].map((label) => el('th', {}, label)))),
            el('tbody', {}, resources.map((item) => el('tr', {}, el('td', {}, item.label), el('td', {}, item.last_activity_hour ? new Date(item.last_activity_hour).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' }) : '—'), el('td', { class: 'num' }, fmt(item.last_24_hours)), el('td', { class: 'num' }, fmt(item.total))))))));
    const settings = hasPermission('configure') ? settingsForm(overview.settings, render) : null;
    const historySection = historyTable(history, historyState, render);
    return [
        pageHeader('Sincronização e catálogos', 'Atualização dos dados públicos da UnB. Se uma fonte falhar, o último dado válido continua valendo.', el('button', { onclick: render }, 'Atualizar')),
        !overview.scheduler_enabled ? el('p', { class: 'notice' }, 'O agendador está desligado nesta execução (por exemplo, -Offline ou -SkipDataUpdate): os horários não disparam sozinhos. A execução manual continua funcionando.') : null,
        sectionNav([['Fontes', sources], ['Calendário', calendarSection], ['Atividade', activity], ['Configuração', settings], ['Histórico', historySection]]),
        sources,
        calendarSection,
        activity,
        settings,
        historySection,
    ];
}
