import { call, confirmation, el, hasPermission, notice, when } from './dashboard-core.js';
import { bytes, chart, fmt, hbars, pageHeader, sectionNav, tile } from './dashboard-ui.js';

const ms = (n) => (n === null || n === undefined ? '—' : `${Number(n).toFixed(1).replace('.', ',')} ms`);
const row = (label, value) => el('div', { class: 'fact' }, el('span', {}, label), el('strong', {}, value));
const MODULES = { public: 'Dados públicos', classrooms: 'Turmas', me: 'Conta do aluno', support: 'Suporte', materials: 'Materiais', 'lost-items': 'Achados e perdidos', forum: 'Comunidade', auth: 'Entrada', internships: 'Estágios', posts: 'Notícias', groups: 'Grupos', reviews: 'Avaliações', tutorials: 'Guias', reports: 'Denúncias', community: 'Comunidade (regras)', admin: 'Painel', outros: 'Outros' };
const tableWrap = (table) => el('div', { class: 'table-scroll' }, table);
const CIRCUIT = { closed: 'Funcionando', open: 'Pausada (usando a cópia)', half_open: 'Testando o site' };
const ORIGIN_LABELS = { ru: 'Cardápio do RU (UnB)', sigaa_units: 'SIGAA público · Unidades', sigaa_classrooms: 'SIGAA público · Turmas' };

function bannerPanel(banner, render) {
    const enabled = el('input', { type: 'checkbox', checked: Boolean(banner?.enabled) });
    const level = el('select', { 'aria-label': 'Nível do aviso' }, [
        ['info', 'Informação (azul/neutro)'],
        ['warning', 'Alerta de instabilidade (âmbar)'],
    ].map(([v, label]) => el('option', { value: v, selected: (banner?.level || 'info') === v }, label)));
    const title = el('input', { maxlength: 80, value: banner?.title || '', placeholder: 'Ex.: Instabilidade no SIGAA' });
    const message = el('textarea', { rows: 2, maxlength: 280, placeholder: 'Ex.: O SIGAA está lento hoje; seus dados salvos no aparelho continuam disponíveis.' }, banner?.message || '');
    const localExpires = banner?.expires_at ? new Date(new Date(banner.expires_at).getTime() - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 16) : '';
    const expires = el('input', { type: 'datetime-local', value: localExpires });
    const canConfigure = hasPermission('configure');
    for (const ctrl of [enabled, level, title, message, expires]) ctrl.disabled = !canConfigure;
    return el('div', { class: 'panel' },
        el('h3', {}, 'Aviso operacional público (topo do app)'),
        el('p', { class: 'muted' }, 'Exibe um aviso informativo sem bloquear o uso do Followw (por exemplo, quando o SIGAA da UnB estiver fora do ar). Expira sozinho se uma data limite for informada.'),
        el('label', { class: 'switch' }, el('span', {}, 'Exibir aviso no app'), enabled),
        el('div', { class: 'grid g2' },
            el('label', {}, 'Nível', level),
            el('label', {}, 'Expira em (opcional)', expires)),
        el('label', {}, 'Título curto', title),
        el('label', {}, 'Mensagem', message),
        canConfigure ? el('div', { class: 'toolbar' },
            el('button', { class: 'primary', type: 'button', onclick: async () => {
                if (enabled.checked && (!title.value.trim() || !message.value.trim())) {
                    notice('Preencha título e mensagem para ativar o aviso.', true);
                    return;
                }
                const payload = {
                    enabled: enabled.checked,
                    level: level.value,
                    title: title.value.trim(),
                    message: message.value.trim(),
                    expires_at: expires.value ? new Date(expires.value).toISOString() : null,
                };
                try {
                    await call('/operations/banner', { method: 'PUT', body: JSON.stringify(payload) });
                    notice(payload.enabled ? 'Aviso público publicado.' : 'Aviso público desativado.');
                    render();
                } catch (error) { notice(error.message, true); }
            } }, 'Salvar aviso público')) : el('p', { class: 'muted' }, 'Exige permissão de configuração.'));
}

// Atividade e infraestrutura reais deste processo, sem identificar ninguém. Nada aqui é estimado.
export async function operationsView(render) {
    const live = await call('/operations/live');
    const a = live.activity, db = live.database, p = live.process, pool = live.pool, hp = live.http_pool || {}, sl = live.session_lock || {}, rl = live.rate_limit || {}, c = live.cache;
    const modules = Object.entries(a.errors_by_module_24_hours).map(([key, total]) => [MODULES[key] || key, total]);
    const outside = a.origin_errors_24_hours ? `${fmt(a.origin_errors_24_hours)} ${a.origin_errors_24_hours === 1 ? 'pedido ficou' : 'pedidos ficaram'} sem resposta porque o SIGAA ou outro site não atendeu` : '';
    const clear = (target, label) => el('button', { onclick: async () => {
        if (!await confirmation('Limpar cache público?', `${label}: a próxima consulta busca de novo na origem (respeita os limites globais).`)) return;
        try { await call('/operations/cache/clear', { method: 'POST', body: JSON.stringify({ target }) }); notice('Cache limpo.'); render(); } catch (error) { notice(error.message, true); }
    } }, label);
    const recoverOrigin = (originName) => el('button', { onclick: async () => {
        if (!await confirmation('Tentar consultar este site de novo?', `Zera a contagem de falhas de ${ORIGIN_LABELS[originName] || originName} para permitir nova consulta imediata.`)) return;
        try { await call(`/operations/origins/${originName}/recover`, { method: 'POST' }); notice('Consulta liberada.'); render(); } catch (error) { notice(error.message, true); }
    } }, 'Tentar de novo');
    const maintMessage = el('input', { maxlength: 240, value: live.maintenance_message || '', placeholder: 'O Followw está em manutenção. Volte em alguns minutos.', disabled: !hasPermission('owner') });
    const toggleMaintenance = async (next) => {
        if (!await confirmation(next ? 'Ligar o modo de manutenção?' : 'Desligar o modo de manutenção?', next ? 'O app responderá 503 com a mensagem informada até você desligar. Exige MFA recente.' : 'O app volta a atender imediatamente.')) return;
        try { await call('/operations/maintenance', { method: 'PUT', body: JSON.stringify({ enabled: next, message: maintMessage.value.trim() }) }); notice(next ? 'Manutenção ligada.' : 'Manutenção desligada.'); render(); } catch (error) { notice(error.message, true); }
    };
    const rateBackendLabel = rl.backend === 'redis' ? 'Redis compartilhado' : rl.backend === 'postgres' ? `PostgreSQL compartilhado (${fmt(rl.postgres_windows)} janelas em rate_windows)` : `Memória deste processo (${fmt(rl.memory_keys)} chaves)`;
    const volume = [['5 min', a.last_5_minutes], ['15 min', a.last_15_minutes], ['1 hora', a.last_hour], ['24 horas', a.last_24_hours]];
    const now = el('div', { class: 'grid g4' },
        tile('Pedidos agora (em andamento)', fmt(a.in_flight)),
        tile('Pedidos por segundo (último minuto)', fmt(a.requests_per_second)),
        tile('Erros do servidor em 24 h', fmt(a.errors_24_hours), { warn: a.errors_24_hours > 0, hint: a.errors_24_hours ? 'Veja Registros técnicos' : outside ? 'Nenhum erro do Followw' : 'Tudo certo' }),
        tile('Tempo de resposta', ms(a.latency_ms.p50), { hint: `95% em até ${ms(a.latency_ms.p95)} · 99% em até ${ms(a.latency_ms.p99)}` }));
    const traffic = el('div', { class: 'grid g2' },
        el('section', { class: 'panel' }, el('h3', {}, 'Volume de pedidos'),
            el('div', { class: 'facts' }, row('Pedidos nos últimos 5 min', fmt(a.last_5_minutes)), row('Pedidos nos últimos 15 min', fmt(a.last_15_minutes)), row('Pedidos na última hora', fmt(a.last_hour)), row('Pedidos em 24 h', fmt(a.last_24_hours))),
            chart(volume.map(([label]) => label), volume.map(([, value]) => value), { unit: 'pedidos', height: 170, types: false, name: 'Volume de pedidos', summary: 'Aponte uma barra para ver o número' })),
        el('section', { class: 'panel' }, el('h3', {}, 'Erros por módulo (24 h)'),
            modules.length ? hbars(modules) : el('p', { class: 'muted empty' }, 'Nenhum erro do Followw nas últimas 24 horas.'),
            outside ? el('p', { class: 'muted' }, `Fora desta conta: ${outside}.`) : null));
    const infrastructure = el('div', { class: 'grid g2 top' },
        el('section', { class: 'panel' }, el('h3', {}, 'Banco de dados e conexões'),
            el('div', { class: 'facts' },
                row('Conexões ativas / abertas / máximo', `${fmt(db.active)} / ${fmt(db.connections)} / ${fmt(db.max_connections)}`),
                row('Esperas por trava / travas ativas', `${fmt(db.waiting_locks)} / ${fmt(sl.active_advisory_locks)}`),
                row('Tamanho do banco', bytes(db.size_bytes)),
                row('Conexões do app (em uso / livres / total)', pool.size === undefined ? 'sem dados' : `${fmt(pool.in_use)} / ${fmt(pool.idle)} / ${fmt(pool.size)} (+${fmt(Math.max(0, pool.overflow))} extras)`),
                row('Conexões de trava (em uso / total)', `${fmt(sl.in_use)} / ${fmt(sl.size)} (+${fmt(sl.overflow)}/${fmt(sl.max_overflow)}) · ${sl.backend || '—'}`))),
        el('section', { class: 'panel' }, el('h3', {}, 'Servidor e proteção contra abuso'),
            el('div', { class: 'facts' },
                row('Número do processo (PID) / pai', `${p.pid} / ${p.parent_pid ?? '—'}`),
                row('Memória / tarefas paralelas / subprocessos', `${bytes(p.memory_bytes)} / ${p.threads} / ${fmt(p.children)}`),
                row('Ligado há', `${Math.floor(a.uptime_seconds / 60)} min · ambiente ${live.environment}`),
                row('Consultas ao SIGAA agora / limite', `${fmt(hp.active_requests)} / ${fmt(hp.max_concurrent)} (recusas por lotação: ${fmt(hp.saturated)})`),
                row('Conexões reaproveitadas com o SIGAA / máximo', `${fmt(hp.keepalive_connections)} / ${fmt(hp.max_connections)}`),
                row('Onde ficam os limites contra abuso', rateBackendLabel))));
    const origins = el('section', { class: 'panel' }, el('h3', {}, 'Sites da UnB e memória temporária'),
        tableWrap(el('table', {},
            el('thead', {}, el('tr', {}, ['Origem pública', 'Proteção', 'Consultas', 'Consultas evitadas', 'Ação'].map((h) => el('th', {}, h)))),
            el('tbody', {}, Object.entries(ORIGIN_LABELS).map(([key, label]) => {
                const orig = live.origins[key] || { circuit: 'closed', origin_calls: 0, circuit_rejections: 0 };
                return el('tr', {},
                    el('td', {}, label),
                    el('td', {}, el('span', { class: `badge ${orig.circuit === 'closed' ? 'ok' : 'warn'}` }, CIRCUIT[orig.circuit] || orig.circuit)),
                    el('td', { class: 'num' }, fmt(orig.origin_calls)),
                    el('td', { class: 'num' }, fmt(orig.circuit_rejections)),
                    el('td', {}, orig.circuit !== 'closed' ? recoverOrigin(key) : el('span', { class: 'muted' }, 'Nada a fazer')));
            })))),
        el('div', { class: 'facts' },
            row('Respostas vindas da memória', c.hit_rate === null ? 'sem dados' : `${(c.hit_rate * 100).toFixed(0)}% (${fmt(c.hits)} de ${fmt(c.hits + c.misses)})`),
            row('Respostas com a cópia antiga (site fora do ar)', fmt(c.stale_served)),
            row('Pedidos iguais atendidos juntos', fmt(c.single_flight_shared))),
        el('p', { class: 'muted' }, 'Limpar faz a próxima consulta buscar tudo de novo no site da UnB.'),
        el('div', { class: 'toolbar' }, clear('units', 'Limpar unidades'), clear('classrooms', 'Limpar turmas'), clear('subjects', 'Limpar busca de matérias'), clear('all', 'Limpar tudo')));
    const banner = bannerPanel(live.banner, render);
    const maintenance = el('section', { class: 'panel' }, el('h3', {}, 'Modo de manutenção'),
        el('p', { class: 'muted' }, 'Com o modo ligado, o app mostra a mensagem abaixo para todos; o painel continua aberto. Vale em até 5 segundos.'),
        el('p', {}, el('span', { class: `badge ${live.maintenance ? 'warn' : 'ok'}` }, live.maintenance ? 'Ligado agora' : 'Desligado')),
        el('label', {}, 'Mensagem exibida durante a manutenção', maintMessage),
        hasPermission('owner')
            ? el('div', { class: 'toolbar' },
                el('button', { class: live.maintenance ? 'primary' : 'danger', onclick: () => toggleMaintenance(!live.maintenance) }, live.maintenance ? 'Desligar manutenção' : 'Ligar manutenção'),
                live.maintenance ? el('button', { type: 'button', onclick: () => toggleMaintenance(true) }, 'Atualizar mensagem') : null)
            : el('p', { class: 'muted' }, 'Só o Owner liga e desliga.'));
    const rt = live.runtime || {};
    const sup = rt.supervisor;
    const MODES = { infinito: 'Modo 24/7 (supervisor ligado)', normal: 'Modo normal', conteiner: 'Contêiner Docker' };
    const stopApp = async () => {
        if (!await confirmation('Parar o Followw?', 'Encerra o front, a API e o banco de dados, como o script de parada. O app fica fora do ar até alguém subir de novo no servidor; no modo 24/7 o supervisor também para e não reinicia. Exige MFA recente.', { text: 'PARAR', label: 'Parar agora' })) return;
        try {
            const result = await call('/operations/shutdown', { method: 'POST', body: JSON.stringify({ confirm: 'PARAR' }) });
            notice(result.by === 'supervisor' ? 'Pedido enviado ao supervisor 24/7. Tudo para em alguns segundos.' : 'Parada iniciada. Tudo para em alguns segundos.');
        } catch (error) { notice(error.message, true); }
    };
    const restart = el('section', { class: 'panel' },
        el('div', { class: 'toolbar' },
            el('h3', { class: 'grow', 'data-help': 'Como o Followw está rodando. No modo 24/7 um supervisor sobe tudo de novo sozinho se algo cair, e só para quando alguém pede.' }, 'Execução e parada'),
            el('span', { class: `badge ${rt.mode === 'infinito' ? 'ok' : ''}` }, MODES[rt.mode] || rt.mode || '—')),
        el('div', { class: 'facts' },
            row('Sistema', rt.platform === 'windows' ? 'Windows' : rt.platform === 'linux' ? 'Linux' : (rt.platform || '—')),
            row('Este processo da API subiu em', rt.process_started_at ? when(rt.process_started_at) : '—'),
            sup ? row('Supervisor 24/7 ligado desde', sup.started_at ? when(sup.started_at) : '—') : null,
            sup ? row('Reinícios automáticos', `${fmt(sup.restarts)}${sup.last_restart_at ? ` · último em ${when(sup.last_restart_at)} (código ${sup.last_exit_code})` : ''}`) : null,
            rt.stop_requested ? row('Parada', 'pedida, em andamento') : null),
        el('p', { class: 'muted' }, rt.mode === 'infinito'
            ? 'Nada fica fora do ar por muito tempo: se a API, o front ou o banco caírem, o supervisor espera alguns segundos e sobe tudo de novo, com os mesmos dados.'
            : rt.mode === 'conteiner'
                ? 'Em contêiner, quem reinicia é o Docker (restart: unless-stopped). Para parar, use o Docker no servidor.'
                : 'Modo normal: se algo cair, o app fica fora do ar até alguém subir de novo. Na VPS, use o modo 24/7 (scripts/linux/infinito.sh ou o serviço do systemd).'),
        el('p', { class: 'muted' }, 'O painel não reinicia nada: subir de novo é sempre no servidor.'),
        hasPermission('owner')
            ? el('div', { class: 'toolbar' }, el('button', { class: 'danger', disabled: !rt.can_stop || rt.stop_requested, onclick: stopApp }, 'Parar o Followw'))
            : el('p', { class: 'muted' }, 'Só o Owner pode parar o Followw.'));
    return [
        pageHeader('Operações e atividade', 'Como o servidor está agora. Conta pedidos, não pessoas, e zera quando o servidor reinicia.', el('button', { onclick: render }, 'Atualizar')),
        sectionNav([['Agora', traffic], ['Infraestrutura', infrastructure], ['Sites da UnB', origins], ['Aviso no app', banner], ['Manutenção', maintenance], ['Execução', restart]]),
        now,
        traffic,
        infrastructure,
        origins,
        el('div', { class: 'grid g2 top' }, banner, maintenance),
        restart,
    ];
}
