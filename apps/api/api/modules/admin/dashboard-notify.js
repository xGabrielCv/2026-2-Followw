import { call, el, hasPermission, notice, when } from './dashboard-core.js';
import { pageHeader, tile } from './dashboard-ui.js';

const COOLDOWNS = [[0, 'Sempre que acontecer'], [5, '5 minutos'], [15, '15 minutos'], [30, '30 minutos'], [60, '1 hora'], [180, '3 horas'], [360, '6 horas'], [720, '12 horas'], [1440, '1 dia'], [10080, '1 semana']];
const OUTCOME = {
    enviada: ['Enviada', 'ok'], falhou: ['Não saiu', 'warn'], guardada: ['Guardada (horário de silêncio)', ''],
    agrupada: ['Guardada (excesso)', ''], limite: ['Guardada (limite)', ''], pausada: ['Em pausa', ''],
};
const PRIORITY = { 1: 'mínima', 2: 'baixa', 3: 'normal', 4: 'alta', 5: 'urgente (toca)' };

function phoneCard(message, topicLabel) {
    return el('div', { class: 'phone-card' },
        el('div', { class: 'app' }, el('span', {}, 'ntfy · ' + topicLabel), el('span', {}, 'agora')),
        el('strong', {}, message.title),
        el('pre', {}, message.body),
        el('div', { class: 'app' }, el('span', {}, `Prioridade: ${PRIORITY[message.priority] || message.priority}`), el('span', {}, message.topic_name)));
}

function eventRow(data, key, editable, render) {
    const definition = data.catalog.find((item) => item.key === key);
    const setting = data.config.events[key];
    const preview = data.previews[key];
    const live = ['relatorio_diario', 'relatorio_semanal'].includes(key);
    const box = el('div', { class: 'grid', style: 'gap:12px' });
    const show = (shown) => {
        box.replaceChildren(
            el('div', {}, el('p', { class: 'muted' }, 'Quando algo acontece'), phoneCard(shown.alert, data.topics[shown.alert.topic].label)),
            shown.recovered ? el('div', {}, el('p', { class: 'muted' }, 'Quando volta ao normal'), phoneCard(shown.recovered, data.topics[shown.recovered.topic].label)) : null);
    };
    show(preview);
    const options = COOLDOWNS.some(([minutes]) => minutes === setting.cooldown_minutes) ? COOLDOWNS : [...COOLDOWNS, [setting.cooldown_minutes, `${setting.cooldown_minutes} minutos`]];
    const detail = el('tr', { class: 'notify-preview', hidden: true }, el('td', { colspan: 5 },
        el('p', { class: 'muted' }, 'Exemplo com dados inventados, do jeito que chega no celular:'),
        box,
        el('div', { class: 'toolbar' },
            live ? el('button', { type: 'button', 'data-help': 'Monta o relatório com os números de agora. Não envia nada.', onclick: async () => {
                try { show(await call(`/notifications/preview?event=${key}&live=true`)); } catch (error) { notice(error.message, true); }
            } }, 'Ver com os números de agora') : null,
            el('button', { type: 'button', hidden: !hasPermission('operations') || !data.server.configured, 'data-help': 'Manda esta mensagem de verdade para o seu celular, marcada como TESTE. Não conta nos limites.', onclick: async (event) => {
                event.target.disabled = true;
                try { await call('/notifications/test', { method: 'POST', body: JSON.stringify({ event: key, live }) }); notice('Teste enviado. Confira o celular.'); await render(); }
                catch (error) { notice(error.message, true); event.target.disabled = false; }
            } }, 'Enviar este exemplo ao meu celular'))));
    const row = el('tr', {},
        el('td', {}, el('input', { type: 'checkbox', role: 'switch', name: `ev-${key}-enabled`, checked: setting.enabled, disabled: !editable, 'aria-label': `Ligar: ${definition.label}` })),
        el('td', {}, el('strong', {}, definition.label), el('div', { class: 'muted' }, definition.help)),
        el('td', {}, el('select', { name: `ev-${key}-topic`, 'aria-label': `Tópico: ${definition.label}`, disabled: !editable, 'data-help': 'Em qual tópico este aviso chega. Cada tópico pode ter um som diferente no celular.' },
            Object.entries(data.topics).map(([topic, info]) => el('option', { value: topic, selected: topic === setting.topic }, info.label)))),
        el('td', {}, definition.report ? el('span', { class: 'muted' }, 'Uma vez por período') : el('select', { name: `ev-${key}-cooldown`, 'aria-label': `Não repetir antes de: ${definition.label}`, disabled: !editable, 'data-help': 'O mesmo aviso não se repete antes desse prazo. Evita encher o celular.' },
            options.map(([minutes, label]) => el('option', { value: minutes, selected: minutes === setting.cooldown_minutes }, label)))),
        el('td', {}, el('button', { type: 'button', onclick: () => { detail.hidden = !detail.hidden; } }, 'Ver mensagem')));
    return [row, detail];
}

function readForm(form, data) {
    const get = (name) => form.elements[name];
    const events = {};
    for (const item of data.catalog) {
        const cooldown = get(`ev-${item.key}-cooldown`);
        events[item.key] = {
            enabled: get(`ev-${item.key}-enabled`).checked,
            topic: get(`ev-${item.key}-topic`).value,
            cooldown_minutes: cooldown ? Number(cooldown.value) : data.config.events[item.key].cooldown_minutes,
        };
    }
    return {
        enabled: data.config.enabled,
        topics: Object.fromEntries(Object.keys(data.topics).map((topic) => [topic, get(`topic-${topic}`).value.trim().toLowerCase()])),
        events,
        quiet_enabled: get('quiet_enabled').checked,
        quiet_start: get('quiet_start').value,
        quiet_end: get('quiet_end').value,
        hourly_cap: Number(get('hourly_cap').value),
        report_time: get('report_time').value,
        confirm_minutes: Number(get('confirm_minutes').value),
        reminder_hours: Number(get('reminder_hours').value),
        identical_hours: Number(get('identical_hours').value),
        daily_cap: Number(get('daily_cap').value),
        urgent_hourly_cap: Number(get('urgent_hourly_cap').value),
        burst_limit: Number(get('burst_limit').value),
        pause_keeps_urgent: get('pause_keeps_urgent').checked,
        memory_limit: Number(get('memory_limit').value),
        disk_tight: Number(get('disk_tight').value),
        disk_full: Number(get('disk_full').value),
        backup_days: Number(get('backup_days').value),
    };
}

function setting(title, text, control, unit) {
    const field = control.matches('input') ? control : control.querySelector('input');
    field?.setAttribute('aria-label', title);
    return el('div', { class: 'setting-card', 'data-help': text },
        el('strong', {}, title), el('p', { class: 'muted' }, text),
        el('div', { class: 'setting-control' }, control, unit ? el('span', { class: 'muted' }, unit) : null));
}

function topicCards(data, editable) {
    const prefix = data.subscribe.prefix;
    return el('div', { class: 'grid g3' }, Object.entries(data.topics).map(([topic, info]) => {
        const count = data.catalog.filter((item) => data.config.events[item.key].topic === topic && data.config.events[item.key].enabled).length;
        const input = el('input', { name: `topic-${topic}`, value: data.config.topics[topic], maxlength: 74, pattern: '[a-z0-9]+(-[a-z0-9]+){0,2}', disabled: !editable, required: true, 'aria-label': `Nome do tópico ${info.label}` });
        const full = el('code', {}, `${prefix}-${data.config.topics[topic]}`);
        input.addEventListener('input', () => { full.textContent = `${prefix}-${input.value.trim().toLowerCase() || '…'}`; });
        return el('div', { class: 'topic-card', 'data-help': info.help },
            el('div', { class: 'topic-head' }, el('strong', {}, info.label), el('span', { class: 'badge' }, `${count} ${count === 1 ? 'aviso ligado' : 'avisos ligados'}`)),
            el('p', { class: 'muted' }, info.help),
            el('div', { class: 'topic-input' }, el('span', { class: 'prefix' }, `${prefix}-`), input),
            el('div', { class: 'muted' }, 'Nome completo no celular: ', full));
    }));
}

function settingsForm(data, render) {
    const editable = hasPermission('configure');
    const config = data.config;
    const rows = data.catalog.flatMap((item) => eventRow(data, item.key, editable, render));
    const number = (name, min, max, value) => el('input', { type: 'number', name, min, max, value, disabled: !editable, required: true });
    const dirty = el('span', { class: 'muted' }, 'Nenhuma alteração pendente.');
    const save = el('button', { type: 'submit', class: 'primary', disabled: true }, 'Salvar alterações');
    const form = el('form', { onsubmit: async (event) => {
        event.preventDefault();
        if (Number(form.elements.disk_tight.value) >= Number(form.elements.disk_full.value)) { notice('O disco “acabando” precisa avisar antes do “quase no fim”: escolha um número menor.', true); form.elements.disk_tight.focus(); return; }
        save.disabled = true;
        try {
            await call('/notifications/config', { method: 'PUT', body: JSON.stringify(readForm(form, data)) });
            notice('Notificações salvas.');
            await render();
        } catch (error) { notice(error.message, true); save.disabled = false; }
    } },
    el('section', { class: 'panel' },
        el('h3', {}, 'Tópicos'),
        el('p', { class: 'muted' }, 'Tópico é uma caixa de entrada no celular: você pode silenciar ou dar um som diferente a cada uma. São só três, de propósito. Para trocar o nome, mude só o final; o começo é fixo.'),
        topicCards(data, editable)),
    el('section', { class: 'panel' },
        el('h3', {}, 'Tipos de aviso'),
        el('p', { class: 'muted' }, 'Ligue só o que você quer receber. Toque em “Ver mensagem” para ler como cada aviso chega.'),
        el('table', { class: 'notify-events' },
            el('thead', {}, el('tr', {}, ['Ligado', 'Aviso', 'Tópico', 'Não repetir antes de', ''].map((label) => el('th', {}, label)))),
            el('tbody', {}, rows))),
    el('section', { class: 'panel' },
        el('h3', {}, 'Horários'),
        el('div', { class: 'grid g3' },
            setting('Horário de silêncio', 'Nesse período só os avisos urgentes tocam. O resto fica guardado e entra no resumo do dia.',
                el('label', { class: 'switch' }, el('input', { type: 'checkbox', role: 'switch', name: 'quiet_enabled', checked: config.quiet_enabled, disabled: !editable }), ' Ligado')),
            setting('Silêncio começa às', 'Hora (de Brasília) em que o silêncio começa.', el('input', { type: 'time', name: 'quiet_start', value: config.quiet_start, disabled: !editable, required: true })),
            setting('Silêncio termina às', 'Hora (de Brasília) em que o silêncio acaba.', el('input', { type: 'time', name: 'quiet_end', value: config.quiet_end, disabled: !editable, required: true })),
            setting('Hora do resumo', 'Todo dia, nesta hora, chega o resumo de ontem. Às segundas chega também o da semana. Se o servidor estava desligado, o resumo sai assim que ele voltar.', el('input', { type: 'time', name: 'report_time', value: config.report_time, disabled: !editable, required: true })))),
    el('section', { class: 'panel' },
        el('h3', {}, 'Quando avisar'),
        el('p', { class: 'muted' }, 'A partir de que ponto o servidor vira aviso. Servidor pequeno costuma precisar de limites mais altos de memória.'),
        el('div', { class: 'grid g4' },
            setting('Memória acima de', 'Uso de memória que dispara “sem memória sobrando”, se durar o tempo de confirmação.', number('memory_limit', 70, 98, config.memory_limit), '% usada'),
            setting('Disco “acabando” acima de', 'Primeiro aviso de espaço. Precisa ser menor que o “quase no fim”.', number('disk_tight', 60, 90, config.disk_tight), '% usado'),
            setting('Disco “quase no fim” acima de', 'Aviso urgente de espaço.', number('disk_full', 75, 97, config.disk_full), '% usado'),
            setting('Sem backup há mais de', 'Dias desde o último backup até o aviso “faz dias que não há backup”.', number('backup_days', 1, 14, config.backup_days), 'dias'))),
    el('section', { class: 'panel' },
        el('h3', {}, 'Proteções contra repetição e excesso'),
        el('p', { class: 'muted' }, 'Camadas que se somam para o celular nunca virar uma enxurrada. Os avisos urgentes, e o “voltou” de um urgente, pulam o horário de silêncio e os limites comuns, mas ainda respeitam a espera contra repetição e o teto próprio de urgentes por hora.'),
        el('h4', {}, 'Antes de virar aviso'),
        el('div', { class: 'grid g3' },
            setting('Confirmar o problema por', 'O problema precisa durar este tanto, sem parar, para virar aviso. Um soluço de poucos segundos não incomoda ninguém.', number('confirm_minutes', 1, 30, config.confirm_minutes), 'minutos'),
            setting('Lembrar de problema aberto a cada', 'Se um problema continuar, o aviso volta a lembrar depois deste tempo. Entre um lembrete e outro, silêncio.', number('reminder_hours', 1, 48, config.reminder_hours), 'horas')),
        el('h4', {}, 'Contra mensagem repetida'),
        el('div', { class: 'grid g3' },
            setting('Mensagem idêntica só de novo após', 'Se o texto for exatamente o mesmo de uma mensagem já enviada, ele só sai de novo depois deste prazo. Vale para todos os avisos, inclusive os urgentes.', number('identical_hours', 1, 72, config.identical_hours), 'horas'),
            setting('Cada tipo de aviso', 'Além disso, cada tipo tem o seu próprio prazo entre repetições, na tabela “Tipos de aviso” acima.', el('span', { class: 'muted' }, 'Veja a coluna “Não repetir antes de”.'))),
        el('h4', {}, 'Limites de volume'),
        el('div', { class: 'grid g4' },
            setting('Avisos comuns por hora', 'Acima disso, os avisos comuns ficam guardados e entram no resumo do dia.', number('hourly_cap', 1, 60, config.hourly_cap), 'por hora'),
            setting('Avisos comuns por dia', 'Teto do dia para avisos comuns. Resumos e urgentes não contam.', number('daily_cap', 1, 500, config.daily_cap), 'por dia'),
            setting('Rajada em 10 minutos', 'Se muitos avisos comuns saírem em 10 minutos, os próximos esperam. É o disjuntor contra uma cascata de problemas.', number('burst_limit', 3, 60, config.burst_limit), 'avisos'),
            setting('Urgentes por hora', 'Até os urgentes têm um teto, para um defeito em ciclo não tocar o celular sem parar.', number('urgent_hourly_cap', 1, 60, config.urgent_hourly_cap), 'por hora')),
        el('h4', {}, 'Durante uma pausa'),
        el('div', { class: 'grid g3' },
            setting('Urgentes passam na pausa', 'Ligado: ao pausar (ex.: numa manutenção), só o que é urgente continua chegando. Desligado: a pausa segura tudo.',
                el('label', { class: 'switch' }, el('input', { type: 'checkbox', role: 'switch', name: 'pause_keeps_urgent', checked: config.pause_keeps_urgent, disabled: !editable }), ' Ligado')))),
    el('div', { class: 'savebar' }, dirty, editable ? save : null));
    form.addEventListener('input', () => { dirty.textContent = 'Há alterações não salvas.'; save.disabled = false; });
    form.addEventListener('change', () => { dirty.textContent = 'Há alterações não salvas.'; save.disabled = false; });
    return form;
}

function statusHero(data, render) {
    const editable = hasPermission('configure');
    const status = data.status;
    const paused = Boolean(status.paused_until);
    const on = data.config.enabled;
    const label = !on ? 'Desligadas' : paused ? 'Em pausa' : 'Ligadas';
    const kind = !on ? '' : paused ? 'warn' : 'ok';
    const detail = !on
        ? 'Nenhum aviso está sendo enviado. É o padrão: ligue quando o servidor de avisos estiver instalado e o celular configurado.'
        : paused ? `Pausadas até ${when(status.paused_until)}${data.config.pause_keeps_urgent ? '; só os urgentes continuam.' : '.'}`
            : 'Os avisos ligados na lista abaixo estão sendo enviados.';
    const toggle = el('button', { type: 'button', class: on ? '' : 'primary', hidden: !editable, 'data-help': 'Liga ou desliga todos os avisos de uma vez. Vale na hora, sem precisar salvar. Os testes manuais continuam funcionando.', onclick: async (event) => {
        event.target.disabled = true;
        try {
            await call('/notifications/config', { method: 'PUT', body: JSON.stringify({ ...data.config, enabled: !on }) });
            notice(on ? 'Notificações desligadas.' : 'Notificações ligadas.');
            await render();
        } catch (error) { notice(error.message, true); event.target.disabled = false; }
    } }, on ? 'Desligar tudo' : 'Ligar tudo');
    const pause = async (minutes) => {
        try { await call('/notifications/pause', { method: 'POST', body: JSON.stringify({ minutes }) }); notice(minutes ? 'Avisos pausados.' : 'Avisos retomados.'); await render(); }
        catch (error) { notice(error.message, true); }
    };
    const pauses = !on || !hasPermission('operations') ? null : el('div', { class: 'toolbar', 'data-help': 'Segura os avisos por um tempo, por exemplo durante uma manutenção, e volta sozinho.' },
        el('span', { class: 'muted' }, 'Pausar por'),
        [[60, '1 hora'], [240, '4 horas'], [1440, '1 dia']].map(([minutes, text]) => el('button', { type: 'button', onclick: () => pause(minutes) }, text)),
        paused ? el('button', { type: 'button', class: 'primary', onclick: () => pause(0) }, 'Retomar agora') : null);
    return el('section', { class: 'panel hero' },
        el('div', { class: 'hero-main' },
            el('div', {}, el('span', { class: `badge big ${kind}` }, label), el('h3', {}, 'Notificações no celular'), el('p', { class: 'muted' }, detail)),
            el('div', { class: 'toolbar' }, toggle)),
        pauses);
}

function subscribePanel(data) {
    const info = data.subscribe;
    const server = data.server;
    return el('section', { class: 'panel' },
        el('h3', {}, 'Como receber no celular'),
        el('ol', {},
            el('li', {}, 'Instale o app ', el('strong', {}, 'ntfy'), ' (Android ou iPhone).'),
            el('li', {}, 'Em “Configurações” do app, adicione o servidor ', el('code', {}, info.server_url || '(endereço do servidor de notificações)'), ', com usuário ', el('code', {}, info.user), '. ', info.password_hint),
            el('li', {}, 'Toque em “+” e inscreva-se nos três tópicos:'),
            el('ul', {}, Object.values(info.topics).map((topic) => el('li', {}, el('code', {}, topic.name), ` — ${topic.label}`)))),
        el('p', { class: 'muted' }, server.detail));
}

function ledgerPanel(data) {
    const rows = data.ledger.map((item) => {
        const [label, kind] = OUTCOME[item.state] || [item.state, ''];
        return el('tr', {}, el('td', {}, when(item.at)), el('td', {}, item.title), el('td', {}, data.topics[item.topic]?.label || item.topic),
            el('td', {}, el('span', { class: `badge ${kind}` }, label), item.test ? el('span', { class: 'badge' }, 'teste') : null));
    });
    return el('details', { class: 'panel alert-version' }, el('summary', {}, `O que já foi enviado (${rows.length})`),
        rows.length
            ? el('table', {}, el('thead', {}, el('tr', {}, ['Quando', 'Mensagem', 'Tópico', 'Resultado'].map((label) => el('th', {}, label)))), el('tbody', {}, rows))
            : el('p', { class: 'muted' }, 'Ainda não foi enviado nenhum aviso. O histórico guarda só o título, nunca dados de pessoas.'));
}

const BLOCKED = { repetida: 'repetidos', guardada: 'no silêncio', agrupada: 'por excesso', limite: 'pelo limite', pausada: 'na pausa' };

export async function notifyView(render) {
    const data = await call('/notifications');
    const on = data.catalog.filter((item) => item.key !== 'teste' && data.config.events[item.key].enabled).length;
    const total = data.catalog.length - 1;
    const blocked = Object.entries(data.status.blocked_today || {});
    const blockedTotal = blocked.reduce((sum, [, count]) => sum + count, 0);
    const serverText = !data.server.configured ? 'Não instalado' : data.server.reachable ? 'No ar' : 'Sem resposta';
    return el('div', {},
        pageHeader('Notificações', 'Avisos no celular em linguagem simples. Só avisos: nenhum comando passa por aqui.'),
        statusHero(data, render),
        el('div', { class: 'grid g4' },
            tile('Servidor ntfy', serverText, { warn: data.server.configured && !data.server.reachable, hint: data.server.detail }),
            tile('Avisos ligados', `${on} de ${total}`, { hint: 'Tipos de aviso marcados abaixo' }),
            tile('Enviados hoje', String(data.status.sent_today), { hint: data.status.last_sent_at ? `Último: ${when(data.status.last_sent_at)}` : 'Sem contar testes' }),
            tile('Contidos hoje', String(blockedTotal), { hint: blocked.length ? blocked.map(([reason, count]) => `${count} ${BLOCKED[reason] || reason}`).join(' · ') : 'Repetições e excessos que as proteções seguraram' }),
            tile('Silêncio', data.config.quiet_enabled ? `${data.config.quiet_start}–${data.config.quiet_end}` : 'Desligado', { hint: 'Só urgentes tocam' }),
            tile('Resumo do dia', data.config.report_time, { hint: 'Às segundas, também o da semana' }),
            tile('Verificação', `a cada ${data.tracking.interval_seconds}s`, { hint: `Problema confirmado após ${data.config.confirm_minutes} min` }),
            tile('Tópicos', Object.values(data.subscribe.topics).map((topic) => topic.suffix).join(' · '), { hint: 'Nomes finais dos três tópicos' })),
        subscribePanel(data),
        settingsForm(data, render),
        ledgerPanel(data));
}
