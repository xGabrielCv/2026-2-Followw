import { call, el, hasPermission, notice, when } from './dashboard-core.js';
import { pageHeader, tile } from './dashboard-ui.js';

const COOLDOWNS = [[0, 'Sempre que acontecer'], [5, '5 minutos'], [15, '15 minutos'], [30, '30 minutos'], [60, '1 hora'], [180, '3 horas'], [360, '6 horas'], [720, '12 horas'], [1440, '1 dia'], [10080, '1 semana']];
const OUTCOME = {
    enviada: ['Enviada', 'ok'], falhou: ['Não saiu', 'warn'], guardada: ['Guardada (horário de silêncio)', ''],
    agrupada: ['Guardada (limite por hora)', ''],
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
        el('td', {}, el('select', { name: `ev-${key}-topic`, disabled: !editable, 'data-help': 'Em qual tópico este aviso chega. Cada tópico pode ter um som diferente no celular.' },
            Object.entries(data.topics).map(([topic, info]) => el('option', { value: topic, selected: topic === setting.topic }, info.label)))),
        el('td', {}, definition.report ? el('span', { class: 'muted' }, 'Uma vez por período') : el('select', { name: `ev-${key}-cooldown`, disabled: !editable, 'data-help': 'O mesmo aviso não se repete antes desse prazo. Evita encher o celular.' },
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
        enabled: get('enabled').checked,
        topics: Object.fromEntries(Object.keys(data.topics).map((topic) => [topic, get(`topic-${topic}`).value.trim().toLowerCase()])),
        events,
        quiet_enabled: get('quiet_enabled').checked,
        quiet_start: get('quiet_start').value,
        quiet_end: get('quiet_end').value,
        hourly_cap: Number(get('hourly_cap').value),
        report_time: get('report_time').value,
        confirm_minutes: Number(get('confirm_minutes').value),
        reminder_hours: Number(get('reminder_hours').value),
    };
}

function settingsForm(data, render) {
    const editable = hasPermission('configure');
    const config = data.config;
    const prefix = data.subscribe.prefix;
    const rows = data.catalog.flatMap((item) => eventRow(data, item.key, editable, render));
    return el('form', { onsubmit: async (event) => {
        event.preventDefault();
        const submit = event.currentTarget.querySelector('button[type=submit]');
        submit.disabled = true;
        try {
            await call('/notifications/config', { method: 'PUT', body: JSON.stringify(readForm(event.currentTarget, data)) });
            notice('Notificações salvas.');
            await render();
        } catch (error) { notice(error.message, true); submit.disabled = false; }
    } },
    el('section', { class: 'panel' },
        el('h3', {}, 'Ligar ou desligar tudo'),
        el('label', { class: 'switch-row', 'data-help': 'Desligado: nada é enviado, de nenhum tipo. As mensagens de teste continuam funcionando.' },
            el('input', { type: 'checkbox', role: 'switch', name: 'enabled', checked: config.enabled, disabled: !editable }), ' Enviar notificações para o celular')),
    el('section', { class: 'panel' },
        el('h3', {}, 'Tópicos'),
        el('p', { class: 'muted' }, 'Tópico é como uma caixa de entrada no celular. Há só três, para você silenciar ou dar um som diferente a cada um. Para trocar o nome, escreva só o final: o começo é fixo.'),
        el('div', { class: 'grid g3' }, Object.entries(data.topics).map(([topic, info]) => el('label', { 'data-help': info.help },
            `${info.label}`, el('div', { class: 'muted' }, info.help),
            el('div', { class: 'toolbar' }, el('span', { class: 'muted' }, `${prefix}-`),
                el('input', { name: `topic-${topic}`, value: config.topics[topic], maxlength: 77, pattern: '[a-z0-9]+(-[a-z0-9]+){0,2}', disabled: !editable, required: true })))))),
    el('section', { class: 'panel' },
        el('h3', {}, 'Tipos de aviso'),
        el('p', { class: 'muted' }, 'Ligue só o que você quer receber. Toque em “Ver mensagem” para ler como cada aviso chega.'),
        el('table', { class: 'notify-events' },
            el('thead', {}, el('tr', {}, ['Ligado', 'Aviso', 'Tópico', 'Não repetir antes de', ''].map((label) => el('th', {}, label)))),
            el('tbody', {}, rows))),
    el('section', { class: 'panel' },
        el('h3', {}, 'Proteções contra excesso'),
        el('p', { class: 'muted' }, 'Para o celular não virar uma enxurrada. Os avisos urgentes sempre passam.'),
        el('label', { class: 'switch-row', 'data-help': 'Nesse horário só os avisos urgentes tocam. O resto fica guardado e entra no resumo do dia.' },
            el('input', { type: 'checkbox', role: 'switch', name: 'quiet_enabled', checked: config.quiet_enabled, disabled: !editable }), ' Horário de silêncio'),
        el('div', { class: 'grid g4' },
            el('label', {}, 'Silêncio começa às', el('input', { type: 'time', name: 'quiet_start', value: config.quiet_start, disabled: !editable, required: true })),
            el('label', {}, 'Silêncio termina às', el('input', { type: 'time', name: 'quiet_end', value: config.quiet_end, disabled: !editable, required: true })),
            el('label', { 'data-help': 'Todo dia, nesta hora, chega o resumo de ontem. Às segundas chega também o resumo da semana.' }, 'Hora do resumo do dia', el('input', { type: 'time', name: 'report_time', value: config.report_time, disabled: !editable, required: true })),
            el('label', { 'data-help': 'Avisos comuns acima deste número, na mesma hora, ficam guardados e entram no resumo. Urgentes não contam.' }, 'No máximo por hora', el('input', { type: 'number', name: 'hourly_cap', min: 1, max: 60, value: config.hourly_cap, disabled: !editable, required: true }))),
        el('div', { class: 'grid g4' },
            el('label', { 'data-help': 'O problema precisa durar este tanto, sem parar, para virar aviso. Evita alarme falso por um soluço.' }, 'Confirmar o problema por (minutos)', el('input', { type: 'number', name: 'confirm_minutes', min: 1, max: 30, value: config.confirm_minutes, disabled: !editable, required: true })),
            el('label', { 'data-help': 'Se um problema continuar, o aviso lembra de novo depois deste tempo.' }, 'Lembrar de problema aberto a cada (horas)', el('input', { type: 'number', name: 'reminder_hours', min: 1, max: 48, value: config.reminder_hours, disabled: !editable, required: true })))),
    editable ? el('div', { class: 'toolbar end' }, el('button', { type: 'submit', class: 'primary' }, 'Salvar')) : null);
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

export async function notifyView(render) {
    const data = await call('/notifications');
    const on = data.catalog.filter((item) => item.key !== 'teste' && data.config.events[item.key].enabled).length;
    const total = data.catalog.length - 1;
    const sentToday = data.ledger.filter((item) => item.state === 'enviada' && !item.test && new Date(item.at).toDateString() === new Date().toDateString()).length;
    const serverText = !data.server.configured ? 'Não instalado' : data.server.reachable ? 'No ar' : 'Sem resposta';
    return el('div', {},
        pageHeader('Notificações', 'Avisos no celular em linguagem simples. Só avisos: nenhum comando passa por aqui.'),
        el('div', { class: 'grid g4' },
            tile('Servidor ntfy', serverText, { warn: data.server.configured && !data.server.reachable, hint: data.server.detail }),
            tile('Avisos ligados', `${on} de ${total}`, { warn: !data.config.enabled, hint: data.config.enabled ? 'Envio ligado' : 'Tudo desligado' }),
            tile('Enviados hoje', String(sentToday), { hint: 'Sem contar testes' }),
            tile('Silêncio', data.config.quiet_enabled ? `${data.config.quiet_start}–${data.config.quiet_end}` : 'Desligado', { hint: 'Só urgentes tocam' })),
        subscribePanel(data),
        settingsForm(data, render),
        ledgerPanel(data));
}
