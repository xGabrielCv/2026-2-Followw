import { call, el, hasPermission, notice, when } from './dashboard-core.js';
import { pageHeader, tile } from './dashboard-ui.js';

const VERDICT = {
    em_dia: ['Em dia', 'A VPS está com o commit mais novo do GitHub.'],
    atrasado: ['Há versão nova', 'O GitHub tem commits que ainda não foram publicados na VPS.'],
    adiantado: ['No ar é mais novo', 'A VPS está com um commit que o GitHub não tem como mais novo (ramo foi desfeito?).'],
    divergente: ['Divergiu', 'A VPS e o GitHub seguiram caminhos diferentes; vale conferir antes de publicar.'],
    sem_registro: ['Sem registro', 'Ainda não há registro do que está no ar. Na VPS ele aparece depois da primeira publicação pelo update.sh.'],
    erro: ['Não consegui conferir', 'A consulta ao GitHub falhou; veja o motivo abaixo.'],
    desligado: ['Acompanhamento desligado', 'Ligue a verificação nas configurações abaixo.'],
};
const STATE = { sucesso: 'Publicado', voltou: 'Voltou à versão anterior', falhou: 'Falhou', em_andamento: 'Em andamento' };
const INTERVALS = [[5, '5 minutos'], [15, '15 minutos'], [30, '30 minutos'], [60, '1 hora'], [180, '3 horas'], [360, '6 horas'], [720, '12 horas'], [1440, '1 dia']];
const short = (sha) => (sha ? sha.slice(0, 8) : '—');
const REPO_PATTERN = /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/;

function resultPanel(status) {
    const last = status.last;
    if (!status.available || !last) {
        return el('section', { class: 'panel' }, el('h3', {}, 'Último resultado da publicação'),
            el('p', { class: 'muted' }, 'Nenhum registro encontrado. É o esperado fora da VPS; lá, o registro nasce na primeira vez que o update.sh roda.'));
    }
    const bad = last.state === 'falhou' || last.state === 'voltou';
    return el('section', { class: 'panel' }, el('h3', {}, 'Último resultado da publicação'),
        el('p', {}, el('span', { class: `badge ${bad ? 'warn' : ''}` }, STATE[last.state] || last.state), ' ', last.message),
        el('p', { class: 'muted' },
            `${short(last.from)} → ${short(last.to)}`, last.subject ? ` · ${last.subject}` : '',
            last.finished_at ? ` · terminou em ${when(last.finished_at)}` : last.started_at ? ` · começou em ${when(last.started_at)}` : '',
            last.mode ? ` · modo ${last.mode}` : ''));
}

function historyPanel(status) {
    const items = status.history || [];
    const rows = items.map((item) => el('tr', {},
        el('td', {}, item.finished_at ? when(item.finished_at) : '—'),
        el('td', {}, el('span', { class: `badge ${item.state === 'sucesso' ? '' : 'warn'}` }, STATE[item.state] || item.state)),
        el('td', {}, `${short(item.from)} → ${short(item.to)}`),
        el('td', {}, item.subject || item.message)));
    return el('details', { class: 'panel alert-version' }, el('summary', {}, `Histórico de publicações (${items.length})`),
        items.length
            ? el('table', {}, el('thead', {}, el('tr', {}, ['Quando', 'Resultado', 'Versão', 'O que foi'].map((label) => el('th', {}, label)))), el('tbody', {}, rows))
            : el('p', { class: 'muted' }, 'Ainda não há publicações registradas.'));
}

function newPanel(data) {
    const compare = data.github?.compare;
    if (!compare || compare.status === 'identical' || !compare.commits?.length) return null;
    const running = data.status.running;
    const head = data.github.head.sha;
    const link = REPO_PATTERN.test(data.config.repo)
        ? el('a', { href: `https://github.com/${data.config.repo}/compare/${short(running)}...${short(head)}`, target: '_blank', rel: 'noopener noreferrer' }, 'Ver a comparação no GitHub')
        : null;
    const rows = compare.commits.map((commit) => el('tr', {},
        el('td', {}, el('code', {}, commit.sha)), el('td', {}, commit.message || '—'), el('td', {}, commit.date ? when(commit.date) : '—')));
    return el('section', { class: 'panel' },
        el('h3', {}, `O que há de novo no GitHub (${compare.ahead_by} ${compare.ahead_by === 1 ? 'commit' : 'commits'})`),
        el('p', { class: 'muted' }, `${compare.files} arquivos mudaram. `, link),
        Object.keys(compare.areas || {}).length
            ? el('p', {}, 'Onde mexeu: ', Object.entries(compare.areas).map(([area, count]) => el('span', { class: 'badge' }, `${AREAS[area] || area} · ${count}`)))
            : null,
        compare.migrations?.length
            ? el('p', {}, el('span', { class: 'badge warn' }, 'Tem migração de banco'), ` ${compare.migrations.join(', ')}. Migrações não são desfeitas numa volta: confira o backup antes de publicar.`)
            : null,
        compare.touches_deploy ? el('p', {}, el('span', { class: 'badge warn' }, 'Mexe nos arquivos de deploy'), ' Vale ler a mudança antes de publicar.') : null,
        compare.ahead_by > compare.commits.length ? el('p', { class: 'muted' }, `Mostrando os ${compare.commits.length} mais recentes.`) : null,
        el('table', {}, el('thead', {}, el('tr', {}, ['Commit', 'Mensagem', 'Data'].map((label) => el('th', {}, label)))), el('tbody', {}, rows)));
}

const AREAS = { 'apps/api': 'Servidor (API e painel)', 'apps/web': 'Site e app', deploy: 'Arquivos de deploy', packages: 'Pacotes internos', docs: 'Documentação' };

function schedulePanel(status) {
    const plan = status.schedule;
    let text;
    if (!plan) text = 'A VPS ainda não informou nenhum agendamento. Quando você agendar, ele aparece aqui.';
    else if (plan.mode === 'off') text = 'Nenhuma atualização automática agendada.';
    else if (plan.mode === 'daily') text = `Atualização automática todo dia às ${plan.at} (${plan.timezone || 'Brasília'}), só se houver versão nova.`;
    else text = `Atualização automática marcada uma vez para ${plan.at} (${plan.timezone || 'Brasília'}).`;
    return el('section', { class: 'panel' }, el('h3', {}, 'Agendamento da atualização'),
        el('p', {}, el('span', { class: `badge ${plan && plan.mode !== 'off' ? 'ok' : ''}` }, !plan ? 'Sem informação' : plan.mode === 'off' ? 'Desligado' : 'Agendado'), ' ', text),
        plan?.next ? el('p', { class: 'muted' }, `Próxima tentativa: ${when(plan.next)}.`) : null,
        el('p', { class: 'muted' }, 'Só informação: o agendamento é feito na VPS, com o arquivo deploy/schedule.sh (veja o deploy/LEIA-ME.txt). Este painel não agenda nem publica.'));
}

function configPanel(data, render) {
    const config = data.config;
    const editable = hasPermission('configure');
    const form = el('form', { class: 'panel', onsubmit: async (event) => {
        event.preventDefault();
        const values = new FormData(event.currentTarget);
        const repo = String(values.get('repo')).trim();
        if (!REPO_PATTERN.test(repo)) { notice('Informe o repositório como dono/nome, por exemplo usuario/projeto.', true); return; }
        const submit = event.currentTarget.querySelector('button[type=submit]');
        submit.disabled = true;
        try {
            await call('/deploy/config', { method: 'PUT', body: JSON.stringify({
                enabled: values.get('enabled') === 'on', repo, branch: String(values.get('branch')).trim() || 'main',
                interval_minutes: Number(values.get('interval_minutes')) } ) });
            notice('Acompanhamento salvo.');
            await render();
        } catch (error) { notice(error.message, true); submit.disabled = false; }
    } },
    el('h3', {}, 'Como acompanhar'),
    el('p', { class: 'muted' }, 'O servidor pergunta ao GitHub, de forma pública e anônima, qual é o commit mais novo do ramo. Nada de usuário sai nessa consulta, e o painel nunca publica nada.'),
    el('label', { class: 'switch-row', 'data-help': 'Ligado: o servidor confere o GitHub no intervalo escolhido. Desligado: o painel só mostra o registro da VPS.' },
        el('input', { type: 'checkbox', role: 'switch', name: 'enabled', checked: config.enabled, disabled: !editable }), ' Verificar o GitHub automaticamente'),
    el('div', { class: 'grid g3' },
        el('label', { 'data-help': 'Dono/nome do repositório público de onde vem o código publicado.' }, 'Repositório', el('input', { name: 'repo', value: config.repo, maxlength: 201, disabled: !editable, required: true })),
        el('label', { 'data-help': 'O ramo que a VPS acompanha (normalmente main).' }, 'Ramo', el('input', { name: 'branch', value: config.branch, maxlength: 80, disabled: !editable })),
        el('label', { 'data-help': 'De quanto em quanto tempo o servidor consulta o GitHub. O GitHub aceita 60 consultas por hora sem login; este painel usa 2 por verificação.' }, 'Verificar a cada',
            el('select', { name: 'interval_minutes', disabled: !editable }, INTERVALS.map(([minutes, label]) => el('option', { value: minutes, selected: minutes === config.interval_minutes }, label))))),
    editable ? el('div', { class: 'toolbar' }, el('button', { type: 'submit', class: 'primary' }, 'Salvar')) : null);
    return form;
}

export async function deployView(render) {
    const data = await call('/deploy');
    const [verdictLabel, verdictText] = VERDICT[data.verdict] || VERDICT.erro;
    const head = data.github?.head;
    const running = data.status.running;
    const lastGood = data.stale && data.last_good_at ? `Dado de ${when(data.last_good_at)} (a consulta mais recente falhou).` : '';
    const run = el('button', { class: 'primary', hidden: !hasPermission('operations'), 'data-help': 'Consulta o GitHub agora. Só lê: não publica nada.', onclick: async (event) => {
        event.target.disabled = true;
        event.target.textContent = 'Consultando…';
        try { await call('/deploy/check', { method: 'POST' }); await render(); }
        catch (error) { notice(error.message, true); event.target.disabled = false; event.target.textContent = 'Verificar agora'; }
    } }, 'Verificar agora');
    const warn = ['atrasado', 'divergente', 'erro', 'adiantado'].includes(data.verdict);
    return el('div', {},
        pageHeader('Deploy', 'O que está no ar na VPS e o que há de novo no GitHub. Só informação: a publicação é feita na própria VPS, nunca por este painel.', run),
        el('div', { class: 'grid g4' },
            tile('No ar agora', short(running), { hint: data.status.last?.state === 'sucesso' || data.status.last?.state === 'voltou' ? (data.status.last.subject || '') : (running ? '' : 'Sem registro de publicação') }),
            tile('Último no GitHub', short(head?.sha), { hint: head ? head.message : (data.github_error || 'Ainda não consultado') }),
            tile('Situação', verdictLabel, { warn, hint: verdictText }),
            tile('Última consulta', data.checked_at ? when(data.checked_at) : '—', { hint: `${data.config.repo} · ${data.config.branch}` })),
        data.github_error ? el('p', { class: 'muted' }, `Motivo: ${data.github_error} ${lastGood}`) : (lastGood ? el('p', { class: 'muted' }, lastGood) : null),
        data.github?.compare_error ? el('p', { class: 'muted' }, data.github.compare_error) : null,
        newPanel(data),
        schedulePanel(data.status),
        resultPanel(data.status),
        historyPanel(data.status),
        configPanel(data, render));
}
