// Rede: quem pode chegar ao aplicativo. Tudo começa desligado.
import { call, confirmation, el, notice, when } from './dashboard-core.js';
import { fmt, pageHeader, sectionNav, tile } from './dashboard-ui.js';

const YOU = {
    local: 'Este computador ou a rede interna: nunca é bloqueado.',
    brasil: 'Endereço do Brasil.',
    fora: 'Endereço de fora do Brasil.',
    'sem lista': 'Endereço público. Baixe a lista do Brasil para saber o país.',
    desconhecido: 'Não foi possível identificar o endereço.',
};

export async function networkView(render) {
    const data = await call('/network');
    const s = data.settings;
    const toggle = (label, checked, data_) => {
        const input = el('input', { type: 'checkbox', role: 'switch', checked, 'aria-label': label, ...data_ });
        return [input, el('label', { class: 'switch' }, el('span', {}, label), input)];
    };
    const number = (label, value, min, max) => {
        const input = el('input', { type: 'number', min, max, required: true, value, 'aria-label': label });
        return [input, el('label', {}, label, input)];
    };
    const list = (label, value, placeholder) => {
        const input = el('textarea', { rows: 4, spellcheck: 'false', 'aria-label': label, placeholder }, value.join('\n'));
        return [input, el('label', { class: 'form-field' }, label, input)];
    };
    const lines = (input) => input.value.split('\n').map((line) => line.trim()).filter(Boolean);
    const hint = (text) => el('p', { class: 'muted' }, text);
    const card = (title, ...content) => el('div', { class: 'panel field-stack' }, el('h2', {}, title), ...content);

    const mode = el('select', { 'aria-label': 'Modo das regras' },
        el('option', { value: 'bloquear', selected: s.mode === 'bloquear' }, 'Bloquear de verdade'),
        el('option', { value: 'observar', selected: s.mode === 'observar' }, 'Só observar (registra, não barra)'));

    // Cada lista é baixada por um botão; atualizar uma não apaga o que ainda não foi salvo.
    const source = (title, checked, info, credit, path, data_) => {
        const [input, row] = toggle(title, checked, data_);
        const status = el('p', { class: 'muted' });
        const button = el('button', { type: 'button' });
        const paint = (current) => {
            input.disabled = !current.ranges && !input.checked;
            status.textContent = current.ranges
                ? `${fmt(current.ranges)} faixas, atualizada em ${when(current.updated_at)}. ${credit}`
                : `Ainda não baixada. ${credit}`;
            button.textContent = current.ranges ? 'Atualizar lista' : 'Baixar lista';
            button.setAttribute('aria-label', `${button.textContent}: ${title}`);
        };
        paint(info);
        button.onclick = async () => {
            button.disabled = true;
            button.textContent = 'Baixando…';
            let fresh = info;
            try {
                const next = await call(path, { method: 'POST' });
                fresh = path.endsWith('brazil') ? next.brazil : next.lists.find((item) => path.endsWith(item.id));
                info = fresh;
                notice('Lista atualizada.');
            } catch (error) { notice(error.message, true); }
            button.disabled = false;
            paint(fresh);
        };
        return { input, node: el('div', { class: 'rule-group' }, row, status, button) };
    };

    const brazil = source('Só aceitar endereços do Brasil', s.brazil_only, data.brazil, 'Fonte: registro público LACNIC (cerca de 2 MB).', '/network/brazil');
    const publicLists = data.lists.map((item) => source(item.label, Boolean(s.lists[item.id]), item, `Fonte: ${item.credit}.`, `/network/lists/${item.id}`, { 'data-list': item.id }));

    const [strict, strictRow] = toggle('Barrar enquanto a lista do Brasil não chegar', s.block_without_list);
    const [trap, trapRow] = toggle('Armadilhas contra invasores (honeypot)', s.honeypot.enabled);
    const [unknown, unknownRow] = toggle('Contar qualquer endereço da API que não existe', s.honeypot.unknown_paths);
    const [progressive, progressiveRow] = toggle('Dobrar o tempo de quem reincidir', s.honeypot.progressive);
    const [hits, hitsRow] = number('Tentativas até bloquear', s.honeypot.hits, 1, 50);
    const [windowMinutes, windowRow] = number('Contadas em (minutos)', s.honeypot.window_minutes, 1, 1440);
    const [hours, hoursRow] = number('Duração do bloqueio (horas)', s.honeypot.ban_hours, 1, 720);
    const [paths, pathsRow] = list('Armadilhas suas (caminhos)', s.honeypot.custom_paths, 'Um por linha. Ex.: /backup.zip');

    const limit = (title, help, value, unit) => {
        const [on, onRow] = toggle(title, value.enabled);
        const [amount, amountRow] = number(unit, value.amount, 3, 10000);
        const [minutes, minutesRow] = number('Janela (minutos)', value.window_minutes, 1, 1440);
        const [ban, banRow] = number('Bloqueio (horas)', value.ban_hours, 1, 720);
        const [prog, progRow] = toggle('Dobrar o tempo de quem reincidir', value.progressive);
        return {
            node: el('div', { class: 'rule-group' }, onRow, hint(help), el('div', { class: 'toolbar filters' }, amountRow, minutesRow, banRow), progRow),
            value: () => ({ enabled: on.checked, amount: Number(amount.value), window_minutes: Number(minutes.value), ban_hours: Number(ban.value), progressive: prog.checked }),
        };
    };
    const flood = limit('Bloquear excesso de pedidos', 'Contra robôs que disparam pedidos. No campus muitos alunos saem pelo mesmo endereço: mantenha o número alto.', s.flood, 'Pedidos permitidos');
    const passwords = limit('Bloquear senha errada repetida', 'Contra quem testa senhas no login. Conta só as tentativas recusadas pelo SIGAA.', s.passwords, 'Senhas erradas até bloquear');

    const [scanners, scannersRow] = toggle('Barrar ferramentas de varredura', s.block_scanners);
    const [emptyAgent, emptyRow] = toggle('Barrar pedidos sem identificação de programa', s.block_empty_agent);
    const [agents, agentsRow] = list('Programas recusados', s.blocked_agents, 'Um trecho do nome por linha. Ex.: python-requests');
    const [block, blockRow] = list('Endereços bloqueados', s.block, 'Um por linha. Ex.: 203.0.113.7 ou 203.0.113.0/24');
    const [allow, allowRow] = list('Endereços sempre liberados', s.allow, 'Ex.: a faixa da sua rede ou do campus');

    const save = async (event) => {
        event.preventDefault();
        const body = {
            mode: mode.value,
            allow: lines(allow), block: lines(block), brazil_only: brazil.input.checked,
            block_without_list: strict.checked,
            lists: Object.fromEntries(publicLists.map((item) => [item.input.dataset.list, item.input.checked])),
            block_scanners: scanners.checked, block_empty_agent: emptyAgent.checked, blocked_agents: lines(agents),
            honeypot: { enabled: trap.checked, hits: Number(hits.value), window_minutes: Number(windowMinutes.value), ban_hours: Number(hours.value), unknown_paths: unknown.checked, custom_paths: lines(paths), progressive: progressive.checked },
            flood: flood.value(), passwords: passwords.value(),
        };
        if (!await confirmation('Salvar as regras de rede?', 'Elas passam a valer em poucos segundos para quem usa o aplicativo. O painel continua acessível.')) return;
        try {
            await call('/network/settings', { method: 'PUT', body: JSON.stringify(body) });
            notice('Regras de rede salvas.');
            void render();
        } catch (error) { notice(error.message, true); }
    };
    const unban = async (id) => {
        if (!await confirmation(id ? 'Liberar este bloqueio?' : 'Liberar todos os bloqueios temporários?', 'Quem foi bloqueado volta a acessar o aplicativo.')) return;
        try {
            await call('/network/bans' + (id ? `?id=${encodeURIComponent(id)}` : ''), { method: 'DELETE' });
            notice('Bloqueio liberado.');
            void render();
        } catch (error) { notice(error.message, true); }
    };

    const total = Object.values(data.blocked).reduce((a, b) => a + b, 0);
    const now = el('section', { class: 'field-stack' },
        el('div', { class: 'grid g2' },
            tile('Pedidos barrados', fmt(total), { hint: 'Contagem aproximada desde que o servidor ligou.' }),
            tile('Bloqueios temporários', fmt(data.bans.length))),
        el('div', { class: 'panel' },
            el('h3', {}, 'Seu acesso agora'),
            el('p', {}, YOU[data.you.kind], data.you.address ? ` (${data.you.address})` : ''),
            total ? el('p', {}, Object.entries(data.blocked).map(([reason, count]) => el('span', { class: 'badge' }, `${reason}: ${count}`))) : null));

    const rules = el('form', { class: 'field-stack', onsubmit: save },
        card('Proteções',
            el('label', { class: 'form-field' }, 'Modo das regras', mode),
            hint('Comece em "Só observar" para ver em "Ocorrências recentes" quem seria barrado antes de barrar de verdade.')),
        card('Origem do acesso', brazil.node, strictRow,
            hint('Quem usa VPN estrangeira ou viaja fica de fora. As listas abaixo barram também quem se esconde atrás de um endereço brasileiro. Nenhuma lista pega todas as VPNs.'),
            el('div', { class: 'switch-grid' }, publicLists.map((item) => item.node))),
        card('Armadilhas', trapRow,
            hint('Endereços falsos (como /.env ou /wp-login.php) que só invasores procuram. Um site de terceiros não consegue fazer o visitante ser bloqueado.'),
            el('div', { class: 'toolbar filters' }, hitsRow, windowRow, hoursRow),
            unknownRow, progressiveRow, pathsRow),
        card('Abuso', flood.node, passwords.node),
        card('Programas', scannersRow, emptyRow, agentsRow),
        card('Listas manuais', blockRow, allowRow),
        el('div', { class: 'toolbar end' }, el('button', { type: 'submit', class: 'primary' }, 'Salvar regras de rede')));

    const address = el('input', { required: true, placeholder: 'Ex.: 8.8.8.8', 'aria-label': 'Endereço para testar' });
    const path = el('input', { value: '/', 'aria-label': 'Caminho pedido' });
    const agent = el('input', { value: 'Mozilla/5.0', 'aria-label': 'Programa' });
    const answer = el('p', { role: 'status', class: 'item', hidden: true });
    const test = el('form', {
        class: 'panel field-stack',
        onsubmit: async (event) => {
            event.preventDefault();
            try {
                const result = await call('/network/test', { method: 'POST', body: JSON.stringify({ address: address.value, path: path.value, agent: agent.value }) });
                answer.textContent = `${result.blocked ? 'Seria barrado' : 'Não seria barrado'}: ${result.reason}`;
                answer.hidden = false;
            } catch (error) { notice(error.message, true); }
        },
    },
        el('h2', {}, 'Testar um acesso'),
        hint('Simula um pedido com as regras já salvas. Útil porque o seu próprio computador nunca é barrado.'),
        el('div', { class: 'toolbar filters' }, el('label', {}, 'Endereço para testar', address), el('label', {}, 'Caminho pedido', path), el('label', {}, 'Programa', agent), el('button', { type: 'submit' }, 'Testar')),
        answer);

    const bans = el('section', { class: 'panel field-stack' },
        el('h2', {}, 'Bloqueios temporários'),
        hint('O endereço não é guardado, só um código que não dá para reverter.'),
        data.bans.length
            ? [el('div', { class: 'list' }, data.bans.map((ban) => el('div', { class: 'toolbar' },
                el('span', { class: 'grow' }, `${ban.reason} · até ${when(ban.expires_at)}`),
                el('button', { type: 'button', onclick: () => void unban(ban.id) }, 'Liberar')))),
            el('div', { class: 'toolbar end' }, el('button', { type: 'button', class: 'danger', onclick: () => void unban() }, 'Liberar todos'))]
            : el('p', { class: 'muted', role: 'status' }, 'Nenhum bloqueio ativo.'),
        el('h3', {}, 'Ocorrências recentes'),
        data.recent.length
            ? el('div', { class: 'list' }, data.recent.map((item) => el('div', { class: 'item' }, `${when(item.at)} · ${item.reason}${item.observed ? ' · só observado' : ''}`)))
            : hint('Nada desde que o servidor ligou.'));

    return [
        pageHeader('Rede', 'Proteções contra acesso indesejado ao aplicativo. Tudo começa desligado.', el('button', { onclick: () => void render() }, 'Atualizar')),
        sectionNav([['Agora', now], ['Regras', rules], ['Teste', test], ['Bloqueios', bans]]),
        now, rules, test, bans,
    ];
}
