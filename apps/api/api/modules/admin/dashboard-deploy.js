import { call, counted, el, hasPermission, notice, when } from './dashboard-core.js';
import { copyText, pageHeader, tile } from './dashboard-ui.js';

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
    const shown = compare.commits.slice(0, data.config.commits_shown || 30);
    const rows = shown.map((commit) => el('tr', {},
        el('td', {}, REPO_PATTERN.test(data.config.repo) ? el('a', { href: `https://github.com/${data.config.repo}/commit/${commit.sha}`, target: '_blank', rel: 'noopener noreferrer' }, el('code', {}, commit.sha)) : el('code', {}, commit.sha)), el('td', {}, commit.message || '—'), el('td', {}, commit.date ? when(commit.date) : '—')));
    return el('section', { class: 'panel' },
        el('h3', {}, `O que há de novo no GitHub (${compare.ahead_by} ${compare.ahead_by === 1 ? 'commit' : 'commits'})`),
        el('p', { class: 'muted' }, compare.files_capped ? `${compare.files} arquivos ou mais mudaram. ` : `${compare.files} arquivos mudaram. `, link),
        Object.keys(compare.areas || {}).length
            ? el('p', {}, 'Onde mexeu: ', Object.entries(compare.areas).map(([area, count]) => el('span', { class: 'badge' }, `${AREAS[area] || area} · ${count}`)))
            : null,
        compare.migrations?.length
            ? el('p', {}, el('span', { class: 'badge warn' }, 'Mexe no banco'), ` ${compare.migrations.join(', ')}. Mudanças no banco não são desfeitas numa volta: confira o backup antes de publicar.`)
            : compare.files_capped
                ? el('p', {}, el('span', { class: 'badge warn' }, 'Confira o banco'), ' O GitHub só lista os 300 primeiros arquivos. Para saber se mexe no banco, rode ', el('code', {}, 'bash deploy/update.sh --check'), ' na VPS.')
                : null,
        compare.touches_deploy ? el('p', {}, el('span', { class: 'badge warn' }, 'Mexe nos arquivos de deploy'), ' Vale ler a mudança antes de publicar.') : null,
        compare.ahead_by > shown.length ? el('p', { class: 'muted' }, `Mostrando os ${shown.length} mais recentes.`) : null,
        el('table', {}, el('thead', {}, el('tr', {}, ['Commit', 'Mensagem', 'Data'].map((label) => el('th', {}, label)))), el('tbody', {}, rows)),
        data.config.show_files && compare.file_list?.length
            ? el('details', {}, el('summary', {}, `Arquivos que mudaram (${compare.files})`), el('ul', {}, compare.file_list.map((name) => el('li', {}, el('code', {}, name)))), compare.files > compare.file_list.length ? el('p', { class: 'muted' }, `Mostrando os ${compare.file_list.length} primeiros.`) : null)
            : null);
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

function ago(iso) {
    if (!iso) return '—';
    const minutes = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 60000));
    if (minutes < 2) return 'agora há pouco';
    if (minutes < 120) return `há ${minutes} minutos`;
    if (minutes < 2880) return `há ${Math.round(minutes / 60)} horas`;
    return `há ${Math.round(minutes / 1440)} dias`;
}

function duration(item) {
    if (!item?.started_at || !item?.finished_at) return null;
    const seconds = Math.round((new Date(item.finished_at) - new Date(item.started_at)) / 1000);
    if (!(seconds >= 0)) return null;
    return seconds < 90 ? `${seconds} s` : `${Math.round(seconds / 60)} min`;
}

function statsPanel(status) {
    const items = (status.history || []).filter((item) => item.state !== 'em_andamento');
    if (!items.length) return null;
    const count = (state) => items.filter((item) => item.state === state).length;
    const done = items.filter((item) => duration(item));
    const seconds = done.map((item) => (new Date(item.finished_at) - new Date(item.started_at)) / 1000);
    const average = seconds.length ? Math.round(seconds.reduce((a, b) => a + b, 0) / seconds.length) : null;
    const rate = Math.round((count('sucesso') / items.length) * 100);
    return el('div', { class: 'grid g4' },
        tile('Publicações registradas', String(items.length), { hint: `${count('sucesso')} deram certo · ${count('voltou')} voltaram · ${count('falhou')} falharam` }),
        tile('Taxa de sucesso', `${rate}%`, { warn: rate < 80, hint: 'Entre as últimas publicações do histórico' }),
        tile('Duração média', average === null ? '—' : average < 90 ? `${average} s` : `${Math.round(average / 60)} min`, { hint: `Última: ${duration(items[0]) || '—'}` }),
        tile('Última publicação', ago(items[0].finished_at), { hint: STATE[items[0].state] || items[0].state }));
}

function stepsPanel() {
    const steps = [
        ['bash deploy/update.sh --check', 'Só confere se há versão nova e se pode atualizar. Não muda nada.'],
        ['bash deploy/update.sh', 'Atualiza agora: backup, nova versão, espera ficar saudável e volta sozinho se falhar.'],
        ['bash deploy/rollback.sh', 'Volta para a versão anterior, se algo der errado depois.'],
        ['sudo bash deploy/schedule.sh daily 00:00', 'Agenda a atualização automática todo dia, à meia-noite.'],
        ['bash deploy/schedule.sh status', 'Mostra o que está agendado e o último resultado.'],
    ];
    return el('details', { class: 'panel alert-version' }, el('summary', {}, 'Como publicar, na VPS (passo a passo)'),
        el('p', { class: 'muted' }, 'Este painel só informa. Para publicar, entre na VPS, vá à pasta do Followw e rode um destes comandos:'),
        el('div', { class: 'table-scroll' }, el('table', {}, el('thead', {}, el('tr', {}, ['Comando', 'O que faz', 'Copiar'].map((name) => el('th', {}, name)))), el('tbody', {}, steps.map(([command, text]) => el('tr', {},
            el('td', {}, el('code', {}, command)), el('td', {}, text),
            el('td', {}, el('button', { type: 'button', onclick: () => copyText(command, 'Comando copiado.') }, 'Copiar'))))))));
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
                interval_minutes: Number(values.get('interval_minutes')),
                warn_after_days: Number(values.get('warn_after_days')), commits_shown: Number(values.get('commits_shown')),
                show_files: values.get('show_files') === 'on' } ) });
            notice('Acompanhamento salvo.');
            await render();
        } catch (error) { notice(error.message, true); submit.disabled = false; }
    } },
    el('h3', {}, 'Como acompanhar'),
    el('p', { class: 'muted' }, 'O servidor pergunta ao GitHub, de forma pública e anônima, qual é o commit mais novo do ramo. Nada de usuário sai nessa consulta, e o painel nunca publica nada.'),
    el('label', { class: 'switch', 'data-help': 'Ligado: o servidor confere o GitHub no intervalo escolhido. Desligado: o painel só mostra o registro da VPS.' },
        el('input', { type: 'checkbox', role: 'switch', name: 'enabled', checked: config.enabled, disabled: !editable }), ' Verificar o GitHub automaticamente'),
    el('div', { class: 'grid g3' },
        el('label', { 'data-help': 'Dono/nome do repositório público de onde vem o código publicado.' }, 'Repositório', el('input', { name: 'repo', value: config.repo, maxlength: 201, disabled: !editable, required: true })),
        el('label', { 'data-help': 'O ramo que a VPS acompanha (normalmente main).' }, 'Ramo', el('input', { name: 'branch', value: config.branch, maxlength: 80, disabled: !editable })),
        el('label', { 'data-help': 'De quanto em quanto tempo o servidor consulta o GitHub. O GitHub aceita 60 consultas por hora sem login; este painel usa 2 por verificação.' }, 'Verificar a cada',
            el('select', { name: 'interval_minutes', disabled: !editable }, INTERVALS.map(([minutes, label]) => el('option', { value: minutes, selected: minutes === config.interval_minutes }, label))))),
    el('h3', {}, 'Como mostrar'),
    el('div', { class: 'grid g3' },
        el('label', { 'data-help': 'Se há versão nova esperando há mais de tantos dias, a situação fica em destaque. 0 desliga o destaque.' }, 'Destacar atraso depois de (dias)', el('input', { type: 'number', name: 'warn_after_days', min: 0, max: 365, value: config.warn_after_days, disabled: !editable, required: true })),
        el('label', { 'data-help': 'Quantos commits novos listar na tabela (os mais recentes).' }, 'Commits na lista', el('input', { type: 'number', name: 'commits_shown', min: 5, max: 30, value: config.commits_shown, disabled: !editable, required: true })),
        el('label', { class: 'switch', 'data-help': 'Mostra a lista dos arquivos que mudaram na versão nova.' }, el('input', { type: 'checkbox', role: 'switch', name: 'show_files', checked: config.show_files, disabled: !editable }), ' Listar os arquivos que mudaram')),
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
    const oldest = data.github?.compare?.commits?.at(-1)?.date;
    const lateDays = oldest ? Math.floor((Date.now() - new Date(oldest).getTime()) / 86400000) : 0;
    const late = data.config.warn_after_days > 0 && data.verdict === 'atrasado' && lateDays >= data.config.warn_after_days;
    const warn = late || ['atrasado', 'divergente', 'erro', 'adiantado'].includes(data.verdict);
    return el('div', {},
        pageHeader('Deploy', 'O que está no ar na VPS e o que há de novo no GitHub. Só informação: a publicação é feita na própria VPS, nunca por este painel.', run),
        el('div', { class: 'grid g3' },
            tile('No ar agora', short(running), { hint: data.status.last?.state === 'sucesso' || data.status.last?.state === 'voltou' ? (data.status.last.subject || '') : (running ? '' : 'Sem registro de publicação') }),
            tile('Último no GitHub', short(head?.sha), { hint: head ? head.message : (data.github_error || 'Ainda não consultado') }),
            tile('Situação', verdictLabel, { warn, hint: verdictText }),
            tile('Backup antes de atualizar', data.status.backup_at ? ago(data.status.backup_at) : 'Sem registro', { warn: !data.status.backup_at && data.status.available, hint: data.status.backup_at ? when(data.status.backup_at) : 'O update.sh grava quando faz o backup' }),
            tile('Atualização automática', data.status.schedule ? (data.status.schedule.mode === 'daily' ? `Todo dia ${data.status.schedule.at}` : data.status.schedule.mode === 'once' ? data.status.schedule.at : 'Desligada') : 'Sem informação', { hint: data.status.schedule?.next ? `Próxima: ${when(data.status.schedule.next)}` : 'Agendada na VPS, só mostrada aqui' }),
            tile('Última consulta', data.checked_at ? when(data.checked_at) : '—', { hint: `${data.config.repo} · ${data.config.branch}` })),
        data.github_error ? el('p', { class: 'muted' }, `Motivo: ${data.github_error} ${lastGood}`) : (lastGood ? el('p', { class: 'muted' }, lastGood) : null),
        data.github?.compare_error ? el('p', { class: 'muted' }, data.github.compare_error) : null,
        late ? el('p', {}, el('span', { class: 'badge warn' }, `Atrasado há ${counted(lateDays, 'dia', 'dias')}`), ' Há versão nova esperando além do prazo que você definiu.') : null,
        statsPanel(data.status),
        newPanel(data),
        schedulePanel(data.status),
        resultPanel(data.status),
        historyPanel(data.status),
        stepsPanel(),
        configPanel(data, render));
}
