// Wrapped: liga e desliga a retrospectiva, define o período e libera as cartas extras.
import { base, call, confirmation, el, hasPermission, notice } from './dashboard-core.js';
import { pageHeader } from './dashboard-ui.js';

const MAIN = [
    ['wrapped', 'Wrapped ligado (chave geral)', 'Desligado: some tudo (cartão da Início, item em Retrospectivas, no Perfil, e o próprio endereço do Wrapped). Ligado: valem as opções abaixo.'],
    ['wrapped_home_card', 'Cartão na Início', 'Ligado: o cartão aparece na Início dentro da janela de datas. Desligado: o Wrapped atual deixa de ser oferecido; dá para manter só os períodos anteriores, em Retrospectivas, no Perfil. Para esconder também esses, use a página Conta do Perfil.'],
    ['wrapped_preload', 'Preparar os dados em segundo plano', 'Ligado por padrão. Assim que o aluno abre o app logado (em qualquer tela), o Wrapped começa a ser preparado em ritmo leve em segundo plano, sem travar a navegação, e fica salvo no aparelho. Desligado, as consultas ao SIGAA começam só ao abrir a retrospectiva.'],
    ['wrapped_compare_pace', 'Comparar o ritmo com o fluxo padrão', 'Ligado: o cartão de integralização compara o avanço da pessoa com o ritmo esperado pela duração mínima da matriz do curso. Desligado: só mostra o avanço.'],
    ['wrapped_compare_classrooms', 'Comparar com os alunos das mesmas turmas', 'Ligado: o cartão de menções compara a aprovação da pessoa com a de todos os alunos das mesmas turmas, pelo gráfico público de situação do SIGAA (só turmas encerradas, sem trancados). Só entram turmas com menção da pessoa e estatística, no mínimo 3. O índice vem do banco quando outro aluno da turma já o trouxe (dado público e anônimo, sem identificar ninguém); só o que falta é lido no SIGAA, numa consulta só. Desligado: a linha some.'],
    ['wrapped_compare_approval', 'Comparar aprovação com o Anuário (DPO)', 'Ligado: o cartão de menções compara a aprovação da pessoa com a taxa de aprovação das disciplinas do curso no último Anuário publicado (e informa o ano). É o único cartão que usa dado do DPO. A taxa é aprovados ÷ matrículas do curso e conta trancamentos, por isso fica abaixo da aprovação de quem concluiu a turma. Desligado: a linha some.'],
    ['wrapped_audit', 'Tela de conferência', 'Ligado: quem abre /wrapped?conferencia=1 vê, só no próprio aparelho, os números lidos por turma e a fonte de cada cartão. Desligado: o endereço abre o Wrapped normal.'],
    ['wrapped_classmates', 'Cartas com colegas de turma', 'Ligado: o Wrapped mostra com quem a pessoa mais dividiu turmas, com as fotos. Desligado: essas cartas somem e a lista de colegas nem é buscada.'],
];
// o terceiro item de cada carta é o nome da imagem de exemplo (dados de mentira)
const EXTRAS = [
    ['wrapped_card_busy_day', 'Dia mais cheio', 'O dia da semana em que a pessoa teve mais aulas registradas no período.'],
    ['wrapped_card_busy_month', 'Mês mais cheio', 'O mês com mais aulas registradas.'],
    ['wrapped_card_streak', 'Sequência sem faltas', 'A maior sequência de dias de aula seguidos sem nenhuma falta registrada.'],
    ['wrapped_card_timeline', 'Linha do tempo dos semestres', 'Compara os semestres do período (matérias, horas e SS). Só aparece quando o período tem mais de um semestre.'],
    ['wrapped_card_campus_days', 'Dias em que foi à aula', 'Quantos dias diferentes a pessoa teve aula registrada.'],
    ['wrapped_card_hours', 'Horas em sala de aula', 'Soma das horas-aula em que a pessoa esteve presente, pelas aulas registradas.'],
];

const DAY = 86400000;
const between = (from, to) => Math.round((Date.parse(to) - Date.parse(from)) / DAY);
const isoDay = (ms) => new Date(ms).toISOString().slice(0, 10);
const dayLabel = (iso) => iso.split('-').reverse().join('/');
const isRegular = (name) => /\.[12]$/.test(name);
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const today = () => new Date().toLocaleDateString('sv-SE', { timeZone: 'America/Sao_Paulo' });

/** "98%@2026.2" ou "2026-12-20" ou "auto" para o estado do editor. */
function parseRule(value) {
    if (DATE.test(value || '')) return { mode: 'date', date: value, pct: 98, sem: '' };
    const match = /^(\d{1,3})%(?:@(\d{4}\.\d))?$/.exec(value || '');
    if (match) return { mode: 'percent', date: '', pct: Number(match[1]), sem: match[2] || '' };
    return { mode: 'auto', date: '', pct: 98, sem: '' };
}
function ruleText(rule) {
    if (rule.mode === 'date') return rule.date || 'auto';
    if (rule.mode === 'percent') return `${rule.pct}%${rule.sem ? `@${rule.sem}` : ''}`;
    return 'auto';
}
/** Primeiro dia em que o semestre chega ao percentual das aulas (a mesma conta do aplicativo). */
function dateAtProgress(semester, pct) {
    const total = Math.max(1, between(semester.start, semester.end) + 1);
    const offset = Math.max(0, Math.ceil((pct / 100) * total) - 1);
    return isoDay(Date.parse(semester.start) + offset * DAY);
}

/** Datas que a configuração produz hoje, com o calendário acadêmico do painel. */
function resolveWindow(opens, closes, periodText, calendar) {
    const semesters = calendar?.semesters || [];
    if (!semesters.length) return null;
    const find = (name) => semesters.find((item) => item.semester === name);
    const value = (periodText || 'auto').trim();
    const year = /^\d{4}/.test(value) ? value.slice(0, 4) : String(calendar.current_semester || '').slice(0, 4);
    const lastName = /^\d{4}\.\d$/.test(value) ? value : `${year}.2`;
    const last = find(lastName);
    const next = last ? semesters.filter((item) => isRegular(item.semester) && item.start > last.end).sort((a, b) => a.start.localeCompare(b.start))[0] : undefined;
    const open = parseRule(opens);
    const close = parseRule(closes);
    const openOn = open.mode === 'percent' ? (open.sem ? find(open.sem) : last) : null;
    const closeOn = close.mode === 'percent' ? (close.sem ? find(close.sem) : next) : null;
    const openDate = open.mode === 'date' ? open.date : openOn ? dateAtProgress(openOn, open.pct) : null;
    // data fixa fecha depois do dia; percentual fecha ao atingi-lo
    const closeDate = close.mode === 'date' ? close.date : closeOn ? dateAtProgress(closeOn, close.pct) : null;
    return { openDate, closeDate, closeIsDay: close.mode === 'date', openOn, closeOn, open, close, last, next };
}

/** O período que o painel resolve hoje: "2026" (2026.1 e 2026.2) ou um semestre. */
function resolvePeriod(periodText, calendar) {
    const value = (periodText || 'auto').trim();
    const auto = value === 'auto';
    const key = auto ? String(calendar?.current_semester || '').slice(0, 4) : value;
    if (!key) return { auto, key: '', label: '—', semesters: [] };
    const semesters = /^\d{4}\.\d$/.test(key) ? [key] : [`${key}.1`, `${key}.2`];
    return { auto, key, label: key, semesters };
}

function windowSummary(opens, closes, periodText, calendar) {
    const resolved = resolveWindow(opens, closes, periodText, calendar);
    if (!resolved) return 'Sem o calendário acadêmico carregado, não dá para calcular as datas.';
    const today = new Date().toLocaleDateString('sv-SE', { timeZone: 'America/Sao_Paulo' });
    const { openDate, closeDate, closeIsDay, open, close, openOn, closeOn } = resolved;
    const parts = [];
    parts.push(open.mode === 'auto' ? 'Abre: sempre aberto.'
        : openDate ? `Abre em ${dayLabel(openDate)}${open.mode === 'percent' ? ` (${open.pct}% de ${openOn.semester})` : ''}.`
        : 'Abre: o semestre pedido não tem calendário, então não restringe nada.');
    parts.push(close.mode === 'auto' ? 'Fecha: nunca.'
        : closeDate ? `Fecha ${closeIsDay ? 'depois de' : 'em'} ${dayLabel(closeDate)}${close.mode === 'percent' ? ` (${close.pct}% de ${closeOn.semester})` : ''}.`
        : 'Fecha: o semestre pedido não tem calendário, então não fecha.');
    const opened = !openDate || today >= openDate;
    const closed = closeDate ? (closeIsDay ? today > closeDate : today >= closeDate) : false;
    parts.push(`Hoje (${dayLabel(today)}): ${opened && !closed ? 'aberto' : 'fechado'}.`);
    if (openDate && closeDate && openDate > closeDate) parts.push('Atenção: abre depois de fechar, então nunca fica aberto.');
    return parts.join(' ');
}

const semesterLabel = (item) => `${item.semester} · aulas ${dayLabel(item.start).slice(0, 5)} a ${dayLabel(item.end).slice(0, 5)}${isRegular(item.semester) ? '' : ' · férias/verão'}`;

/** Um lado da janela: modo (automático, data ou percentual), valor e semestre de referência. */
function ruleEditor({ title, rule, calendar, editable, defaultLabel, onChange, help, hint, prefillDate = () => '' }) {
    const set = (patch) => { Object.assign(rule, patch); if (patch.mode === 'date' && !rule.date) rule.date = prefillDate(); onChange(true); };
    const semesters = [...(calendar?.semesters || [])].sort((a, b) => a.start.localeCompare(b.start));
    const mode = el('select', { disabled: !editable, 'aria-label': `${title}: como definir`, onchange: (event) => set({ mode: event.target.value }) },
        ...[['auto', 'Automático (sem limite)'], ['date', 'Data exata'], ['percent', 'Percentual das aulas de um semestre']]
            .map(([value, label]) => el('option', { value, selected: rule.mode === value }, label)));
    const date = el('input', { type: 'date', value: rule.date, disabled: !editable, 'aria-label': `${title}: data`, onchange: (event) => set({ date: event.target.value }) });
    const number = el('input', { type: 'number', min: 0, max: 100, step: 1, value: rule.pct, disabled: !editable, 'aria-label': `${title}: percentual`, oninput: (event) => { rule.pct = Math.max(0, Math.min(100, Number(event.target.value) || 0)); range.value = rule.pct; onChange(false); }, onchange: () => onChange(true) });
    const range = el('input', { type: 'range', min: 0, max: 100, step: 1, value: rule.pct, disabled: !editable, 'aria-label': `${title}: percentual (controle deslizante)`, oninput: (event) => { rule.pct = Number(event.target.value); number.value = rule.pct; onChange(false); }, onchange: () => onChange(true) });
    const semester = el('select', { disabled: !editable, 'aria-label': `${title}: semestre de referência`, onchange: (event) => set({ sem: event.target.value }) },
        el('option', { value: '', selected: !rule.sem }, defaultLabel),
        ...semesters.map((item) => el('option', { value: item.semester, selected: rule.sem === item.semester }, semesterLabel(item))));
    const hintEl = hint ? el('p', { class: 'alert-status' }, hint) : el('p', { class: 'alert-status', hidden: true });
    return el('div', { class: 'panel wrapped-rule', 'data-help': help },
        el('h4', {}, title),
        el('label', { class: 'form-field' }, 'Como definir', mode),
        rule.mode === 'date' ? el('label', { class: 'form-field' }, 'Data', date) : null,
        rule.mode === 'percent' ? el('div', {},
            el('label', { class: 'form-field' }, 'Percentual das aulas (%)', number, range),
            el('label', { class: 'form-field' }, 'Semestre de referência', semester)) : null,
        hintEl);
}

/** Período e janela de abertura/fechamento, com presets e a prévia das datas calculadas. */
function windowPanel(entry, calendar, editable, render) {
    const rules = { opens: parseRule(entry.wrapped_opens), closes: parseRule(entry.wrapped_closes) };
    const known = [...new Set((calendar?.semesters || []).filter((item) => isRegular(item.semester)).map((item) => item.semester.slice(0, 4)))].sort().reverse();
    // por enquanto só o Wrapped anual (os dois semestres do ano); o semestral ainda será desenhado
    const choices = known.map((year) => [year, `Ano ${year} (${year}.1 e ${year}.2)`]);
    const current = entry.wrapped_period || 'auto';
    const selectedYear = current === 'auto' ? current : current.slice(0, 4);
    if (selectedYear !== 'auto' && !choices.some(([value]) => value === selectedYear)) {
        choices.unshift([selectedYear, `Ano ${selectedYear} (fora do calendário carregado)`]);
    }
    const autoPeriod = resolvePeriod('auto', calendar);
    const periodInput = el('select', { name: 'wrapped_period', disabled: !editable, 'data-help': 'Qual período o Wrapped mostra. Automático acompanha o ano do semestre atual.', onchange: () => redraw(true) },
        el('option', { value: 'auto', selected: current === 'auto' }, `Automático${autoPeriod.key ? ` (hoje: ${autoPeriod.key})` : ''}`),
        ...choices.map(([value, label]) => el('option', { value, selected: selectedYear === value }, label)));
    const summary = el('p', { class: 'alert-status', role: 'status' });
    const periodNote = el('p', { class: 'alert-status' });
    const slot = el('div', { class: 'grid g2' });
    const update = () => { summary.textContent = windowSummary(ruleText(rules.opens), ruleText(rules.closes), periodInput.value, calendar); };
    function redraw(rebuild = true) {
        const resolved = resolveWindow(ruleText(rules.opens), ruleText(rules.closes), periodInput.value, calendar);
        const hintFor = (rule, date, semesterName, closing) => {
            if (!resolved) return '';
            if (rule.mode === 'auto') return closing ? 'Hoje: nunca fecha.' : 'Hoje: sempre aberto.';
            if (!date) return 'O semestre escolhido não tem calendário; a regra não restringe nada.';
            return rule.mode === 'percent' ? `${rule.pct}% de ${semesterName} = ${dayLabel(date)}` : `${closing ? 'Fecha depois de' : 'Abre em'} ${dayLabel(date)}`;
        };
        if (rebuild) {
            slot.replaceChildren(
                ruleEditor({ title: 'Abre', rule: rules.opens, calendar, editable, defaultLabel: 'Último semestre do período (padrão)', onChange: redraw, hint: hintFor(rules.opens, resolved?.openDate, resolved?.openOn?.semester, false), prefillDate: () => resolved?.openDate || today(), help: 'Quando o Wrapped passa a aparecer. Percentual: dia em que o semestre chega a essa parte das aulas.' }),
                ruleEditor({ title: 'Fecha', rule: rules.closes, calendar, editable, defaultLabel: 'Semestre regular seguinte, sem contar o de férias (padrão)', onChange: redraw, hint: hintFor(rules.closes, resolved?.closeDate, resolved?.closeOn?.semester, true), prefillDate: () => resolved?.closeDate || today(), help: 'Quando o Wrapped atual deixa de aparecer. Percentual: dia em que o semestre seguinte chega a essa parte das aulas.' }));
        } else {
            const hints = slot.querySelectorAll('.wrapped-rule .alert-status');
            if (hints[0]) { hints[0].textContent = hintFor(rules.opens, resolved?.openDate, resolved?.openOn?.semester, false); hints[0].hidden = !hints[0].textContent; }
            if (hints[1]) { hints[1].textContent = hintFor(rules.closes, resolved?.closeDate, resolved?.closeOn?.semester, true); hints[1].hidden = !hints[1].textContent; }
        }
        const period = resolvePeriod(periodInput.value, calendar);
        periodNote.textContent = period.auto ? `Automático: hoje resolve para ${period.label}${period.semesters.length ? ` (${period.semesters.join(' e ')})` : ''}.` : `Fixo em ${period.label}${period.semesters.length ? ` (${period.semesters.join(' e ')})` : ''}.`;
        update();
    }
    const preset = (label, help, apply) => el('button', { type: 'button', disabled: !editable, 'data-help': help, onclick: () => { apply(); redraw(); } }, label);
    redraw();
    return el('form', { class: 'panel', onsubmit: async (event) => {
        event.preventDefault();
        const period = String(periodInput.value || 'auto');
        if (rules.opens.mode === 'date' && !rules.opens.date) return notice('Escolha a data de abertura.', true);
        if (rules.closes.mode === 'date' && !rules.closes.date) return notice('Escolha a data de fechamento.', true);
        const submit = event.submitter;
        if (submit) submit.disabled = true;
        try {
            await call('/app-entry/wrapped', { method: 'PUT', body: JSON.stringify({
                wrapped_period: period,
                wrapped_opens: ruleText(rules.opens),
                wrapped_closes: ruleText(rules.closes),
            }) });
            notice('Período e janela salvos e registrados na auditoria.');
            render();
        } catch (error) {
            notice(error.message, true);
        } finally {
            if (submit) submit.disabled = false;
        }
    } },
    el('h3', {}, 'Período e janela'),
    el('label', { class: 'form-field' }, 'Período do Wrapped', periodInput),
    periodNote,
    el('p', { class: 'muted' }, 'O Wrapped é anual: junta os dois semestres do ano. A versão por semestre, com cartas próprias, ainda será desenvolvida. Os períodos passados continuam disponíveis em Retrospectivas, no Perfil; a página Conta do Perfil decide se aparecem.'),
    el('h4', {}, 'Quando abre e quando fecha'),
    el('p', { class: 'muted' }, 'Escolha data exata ou percentual das aulas de um semestre. A regra base abre aos 98% do último semestre do período e fecha aos 10% do semestre seguinte; o semestre de férias é ignorado a menos que você o escolha. Fechado, o cartão da Início some e o período atual sai de Retrospectivas, no Perfil; os anteriores continuam lá, a menos que a página Conta do Perfil diga o contrário.'),
    editable ? el('div', { class: 'toolbar' },
        preset('Regra base (98% e 10%)', 'Abre aos 98% do último semestre do período e fecha aos 10% do semestre regular seguinte.', () => { rules.opens = { mode: 'percent', date: '', pct: 98, sem: '' }; rules.closes = { mode: 'percent', date: '', pct: 10, sem: '' }; }),
        preset('Sempre aberto', 'Sem limite de datas: o Wrapped fica disponível o tempo todo.', () => { rules.opens = parseRule('auto'); rules.closes = parseRule('auto'); }),
        preset('Fixar as datas de hoje', 'Troca as regras por percentual pelas datas que elas produzem hoje, para ajustar o dia à mão.', () => {
            const resolved = resolveWindow(ruleText(rules.opens), ruleText(rules.closes), periodInput.value, calendar);
            if (resolved?.openDate) rules.opens = { mode: 'date', date: resolved.openDate, pct: 98, sem: '' };
            if (resolved?.closeDate) rules.closes = { mode: 'date', date: resolved.closeDate, pct: 10, sem: '' };
        })) : null,
    slot,
    summary,
    editable ? el('div', { class: 'toolbar' }, el('button', { type: 'submit', class: 'primary' }, 'Salvar configuração')) : null);
}


// Como cada carta é calculada: [nome, depende da chamada?, de onde vêm os dados, como é calculado]
const EXPLAIN = [
    ['Matérias do período', false, 'A lista de turmas do aluno no SIGAA (semestres do período). Turmas trancadas, negadas ou com matrícula pendente ficam de fora.', 'Quantidade de códigos de disciplina diferentes e soma da carga horária dessas disciplinas.'],
    ['Progresso no curso', false, 'A integralização do perfil e as turmas cursadas, mais a taxa de aprovação pública do curso (Anuário) e o número mínimo de semestres do curso.', 'É uma estimativa: calcula quanto do curso a pessoa tinha no começo e no fim do período pela carga horária cursada e compara com o ritmo esperado e com a média do curso.'],
    ['Presença', true, 'A chamada que os professores lançam na folha de frequência do SIGAA. Só entram aulas com presença ou falta registrada, até hoje. Marcações que o próprio aluno faz no Followw não contam.', 'Porcentagem = presenças ÷ (presenças + faltas), em horas-aula. As horas em sala somam o tempo das aulas em que a pessoa esteve presente. As aulas de manhã (antes das 8h30) e à noite (a partir das 18h) vêm do horário das turmas e do calendário acadêmico, sem feriados e recessos.'],
    ['Dia da semana mais difícil', true, 'A mesma chamada da carta de Presença.', 'O dia (segunda a sábado) com mais faltas registradas. Não aparece sem faltas ou quando mais de dois dias empatam.'],
    ['Matéria que mais faltou', true, 'A chamada de cada turma.', 'Até 3 matérias com pelo menos 20 aulas registradas e presença abaixo de 90%, da maior taxa de falta para a menor.'],
    ['Matéria com mais presença', true, 'A chamada de cada turma.', 'A matéria com a menor taxa de falta, desde que a presença seja de 90% ou mais.'],
    ['Professores', false, 'Os professores de cada turma no SIGAA (nome e foto).', 'Até 3 professores com mais turmas em comum com a pessoa. Empate: quem teve mais horas de presença (aí depende da chamada), depois ordem alfabética.'],
    ['Menções', false, 'A menção final (ou a menção reportada pelo aluno quando ainda não fechada) de cada turma, mais o gráfico público de aprovação da turma e a taxa do Anuário DPO quando ligados.', 'Contagem por menção; a melhor menção e as matérias dela. Turmas sem menção lançada contam como pendentes e ficam fora da conta. Quando ligado, compara sua aprovação com a das mesmas turmas e com a taxa do curso no Anuário.'],
    ['Parceiros de turma', false, 'A lista de alunos de cada turma (SIGAA), com nome e foto. Desligável acima.', 'Para cada pessoa, em quantas turmas ela dividiu o período com você (você não entra). Mostra as 5 primeiras e o total de pessoas diferentes.'],
    ['Personalidade', true, 'Os números das outras cartas.', 'Vale a mais rara que se encaixar: Majestade SS (mais de 60% das menções SS), Foguete (progresso de 20 pontos ou mais no curso), Multitarefas (7 matérias ou mais num semestre), Inabalável (presença de 95% ou mais), Sábado (teve aula no sábado), Quase lá (integralização de 90% ou mais), Madrugador e Coruja (20 aulas ou mais no horário e 60% de presença nele), Estrategista (presença de 80% ou menos), Maratona (600 horas ou mais de carga) e Social (400 colegas diferentes ou mais). Sem nenhuma, é Constante. Inabalável, Madrugador, Coruja e Estrategista dependem da chamada.'],
    ['Emblemas', false, 'As personalidades desbloqueadas.', 'O emblema resgatado fica guardado só no aparelho (e no backup da pessoa). Nada vai para o servidor.'],
    ['Extra: dia mais cheio', true, 'As aulas registradas na chamada.', 'O dia da semana com mais aulas registradas. Só aparece com pelo menos 10 aulas nesse dia.'],
    ['Extra: mês mais cheio', true, 'As aulas registradas na chamada.', 'O mês com mais aulas registradas. Só aparece com pelo menos 10 aulas nesse mês.'],
    ['Extra: sequência sem faltas', true, 'A chamada: um dia só "quebra" a sequência se houver falta (inteira ou parcial) em alguma aula dele.', 'Maior número de dias de aula seguidos sem nenhuma falta. Só aparece com 5 dias ou mais.'],
    ['Extra: linha do tempo dos semestres', false, 'As turmas de cada semestre do período.', 'Por semestre: matérias diferentes, carga horária somada e quantas menções SS. Só aparece quando o período tem mais de um semestre.'],
    ['Extra: dias em que foi à aula', true, 'A chamada.', 'Quantos dias diferentes tiveram pelo menos uma hora-aula com presença. Só aparece com 5 dias ou mais.'],
    ['Extra: horas em sala de aula', true, 'A chamada.', 'Soma das horas-aula presentes (a falta parcial desconta). Só aparece com 10 horas ou mais.'],
];

function explainPanel() {
    return el('section', { class: 'panel', 'data-help': 'De onde vem cada número do Wrapped e como é calculado.' },
        el('h3', {}, 'Como cada carta é calculada'),
        el('p', { class: 'muted' }, 'Tudo é calculado no aparelho da pessoa, com as turmas dela no SIGAA; o servidor não recebe o resultado. As cartas marcadas com "depende da chamada" usam presenças e faltas lançadas pelos professores. Quando o professor não lança a chamada, ou lança de forma incompleta, essas cartas ficam incompletas ou nem aparecem (aulas sem registro são ignoradas, não viram falta). As demais não dependem disso. Nas cartas extras há uma proteção: só entram turmas em que pelo menos 60% das aulas já ocorridas têm chamada lançada (e ao menos 8 aulas registradas); turma em que o professor quase não lançou fica de fora.'),
        EXPLAIN.map(([name, attendance, source, how]) => el('details', { class: 'alert-version' },
            el('summary', {}, name, ' ', el('small', { class: 'muted' }, attendance ? '· depende da chamada' : '· não depende da chamada')),
            el('p', {}, el('strong', {}, 'De onde vêm os dados: '), source),
            el('p', {}, el('strong', {}, 'Como é calculado: '), how))));
}

export async function wrappedView(render) {
    const [flags, entry, calendar] = await Promise.all([call('/flags'), call('/app-entry'), call('/calendar').catch(() => null)]);
    const editable = hasPermission('configure');
    const toggle = ([key, label, help]) => el('label', { class: 'switch', 'data-help': help },
        el('span', {}, label),
        el('input', {
            type: 'checkbox', role: 'switch', checked: Boolean(flags[key]), disabled: !editable, 'aria-label': label,
            onchange: async (event) => {
                const input = event.currentTarget;
                const enabled = input.checked;
                if (key === 'wrapped' && enabled && flags.recap) {
                    const accepted = await confirmation('Ligar o Wrapped?', 'O Recap mensal está ligado e será desligado agora. Os dois nunca ficam ligados juntos.', { label: 'Ligar o Wrapped' });
                    if (!accepted) { input.checked = false; return; }
                }
                input.disabled = true;
                try {
                    await call(`/flags/${key}`, { method: 'PUT', body: JSON.stringify({ enabled }) });
                    notice(`${label}: ${enabled ? 'ligado' : 'desligado'}.`);
                    if (key === 'wrapped') render();
                } catch (error) {
                    input.checked = !enabled;
                    notice(error.message, true);
                } finally {
                    input.disabled = false;
                }
            },
        }));
    const PREVIEWS = {
        wrapped_card_busy_day: 'busy_day', wrapped_card_busy_month: 'busy_month', wrapped_card_streak: 'streak',
        wrapped_card_timeline: 'timeline', wrapped_card_campus_days: 'campus_days', wrapped_card_hours: 'hours',
    };
    const extra = (item) => el('div', { class: 'wrapped-extra' }, toggle(item),
        el('details', { class: 'wrapped-preview' },
            el('summary', {}, 'Ver exemplo da carta'),
            el('img', { src: `${base}/wrapped-preview/${PREVIEWS[item[0]]}`, alt: `Exemplo da carta ${item[1]}, com dados de mentira`, loading: 'lazy', width: 220 }),
            el('p', { class: 'muted' }, 'Exemplo com dados de mentira, só para mostrar como a carta aparece.')));
    const setAll = async (enabled) => {
        try {
            for (const [key] of EXTRAS) await call(`/flags/${key}`, { method: 'PUT', body: JSON.stringify({ enabled }) });
            notice(enabled ? 'Todas as cartas extras ligadas.' : 'Todas as cartas extras desligadas.');
        } catch (error) {
            notice(error.message, true);
        }
        render();
    };
    return [
        pageHeader('Wrapped', 'A retrospectiva do período, calculada no aparelho de cada aluno. A mudança vale em poucos segundos.'),
        el('section', { class: 'panel' }, el('h3', {}, 'Retrospectiva'), MAIN.map(toggle)),
        windowPanel(entry, calendar, editable, render),
        el('section', { class: 'panel' },
            el('h3', {}, 'Cartas extras'),
            el('p', { class: 'muted' }, 'O padrão são só as cartas do projeto original. Estas nascem desligadas: ligue uma por uma para testar. Cada carta só aparece quando há dado suficiente.'),
            el('details', { class: 'alert-version', open: true }, el('summary', {}, 'Cartas extras (em teste)'), EXTRAS.map(extra)),
            editable ? el('div', { class: 'toolbar' },
                el('button', { type: 'button', 'data-help': 'Liga as seis cartas extras de uma vez.', onclick: () => void setAll(true) }, 'Ligar todas'),
                el('button', { type: 'button', 'data-help': 'Volta ao padrão: só as cartas originais.', onclick: () => void setAll(false) }, 'Desligar todas')) : null),
        explainPanel(),
    ];
}
