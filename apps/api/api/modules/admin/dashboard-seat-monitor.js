import { call, confirmation, el, hasPermission, notice, when } from './dashboard-core.js';
import { pageHeader, tile } from './dashboard-ui.js';

const fmt = (value) => new Intl.NumberFormat('pt-BR').format(value ?? 0);
const date = (iso) => (iso ? when(iso) : '—');
const onlyDay = (iso, back = 0) => (iso ? new Date(Date.parse(iso) - back).toLocaleDateString('pt-BR') : '—');
const RESULT = { ran: 'Leitura feita.', idle: 'Nenhuma turma acompanhada: nada a consultar.', closed: 'Monitor fechado: fora do período.', paused: 'A coleta está pausada.', waiting: 'Outra leitura está em andamento.' };
const TABS = [['overview', 'Situação'], ['classes', 'Turmas acompanhadas'], ['period', 'Semestre e período'], ['reading', 'Leitura e limites'], ['notice', 'Notificação'], ['test', 'Testar avisos'], ['data', 'Apagar dados']];
let tab = 'overview';
let offer = null;

// O campo datetime-local trabalha no horário deste computador; o servidor recebe com fuso.
const localValue = (iso) => {
    if (!iso) return '';
    const at = new Date(iso);
    return new Date(at.getTime() - at.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
};
const isoValue = (value) => (value ? new Date(value).toISOString() : null);

async function act(action, success, render) {
    try {
        const result = await action();
        notice(typeof success === 'function' ? success(result) : success);
        render();
    } catch (error) {
        notice(error.message, true);
    }
}

const canEdit = () => hasPermission('configure');
const field = (label, input, help) => el('label', { class: 'form-field' }, label, input, help ? el('small', { class: 'muted' }, help) : null);
const toggle = (settings, name, label) => el('label', { class: 'switch' }, el('span', {}, label), el('input', { type: 'checkbox', name, checked: settings[name], disabled: !canEdit() }));
const number = (settings, name, label, min, max, help) => field(label, el('input', { name, type: 'number', min, max, step: 1, required: true, value: settings[name], disabled: !canEdit() }), help);

/** Cada aba envia só o que mostra; o resto segue como está. */
function form(data, render, title, help, read, ...content) {
    return el('form', { class: 'panel', onsubmit: async (event) => {
        event.preventDefault();
        const body = { ...data.settings, ...read(new FormData(event.currentTarget)) };
        if (!await confirmation('Salvar a configuração?', 'Se o monitor ficar fechado ou mudar de matrícula, todos os cadastros são apagados agora.')) return;
        await act(() => call('/seat-monitor/settings', { method: 'PUT', body: JSON.stringify(body) }), 'Configuração salva e registrada na auditoria.', render);
    } },
    el('h3', {}, title),
    help ? el('p', { class: 'muted' }, help) : null,
    ...content,
    canEdit() ? el('button', { type: 'submit', class: 'primary' }, 'Salvar') : null);
}

const booleans = (values, names) => Object.fromEntries(names.map((name) => [name, values.get(name) === 'on']));
const numbers = (values, names) => Object.fromEntries(names.map((name) => [name, Number(values.get(name))]));

function overview(data, render) {
    const status = data.status || {};
    const run = () => act(() => call('/seat-monitor/run', { method: 'POST' }), (result) => RESULT[result.result] || 'Feito.', render);
    return [
        el('div', { class: 'grid g4' },
            tile('Situação', data.open ? 'Aberto' : 'Fechado', { hint: data.settings.test_mode ? 'modo de teste' : `semestre ${data.semester || '—'}` }),
            tile('Pessoas com código', fmt(data.people)),
            tile('Turmas acompanhadas', fmt(data.boxes), { hint: `${fmt(data.subjects)} matéria(s)` }),
            tile('Avisos gerados', fmt(data.notices))),
        el('section', { class: 'panel' },
            el('h3', {}, 'Última leitura'),
            el('p', {}, `Terminou em ${date(status.last_finished)}, a cada ${data.settings.interval_minutes} min.`),
            el('div', { class: 'grid g4' },
                tile('Departamentos consultados', fmt(status.units), { hint: 'só os das turmas acompanhadas' }),
                tile('Consultas em paralelo', fmt(status.workers), { hint: `máximo ${data.settings.workers}` }),
                tile('Turmas lidas', fmt(status.classes), { hint: `${fmt(status.failures)} falha(s)` }),
                tile('Duração', `${((status.duration_ms || 0) / 1000).toFixed(1).replace('.', ',')} s`, { hint: `${fmt(status.opened)} abertura(s), ${fmt(status.sent)} aviso(s)` })),
            status.error ? el('p', { class: 'error' }, `Erro na última leitura: ${status.error}`) : null,
            el('button', { type: 'button', onclick: run }, 'Ler vagas agora')),
    ];
}

async function simulate(code, number, render) {
    await act(
        () => call('/seat-monitor/simulate', { method: 'POST', body: JSON.stringify({ code, number }) }),
        (result) => `Vaga simulada em ${code} turma ${number}: ${fmt(result.opened)} abertura(s), ${fmt(result.sent)} aviso(s) enviado(s).`,
        render,
    );
}

const simulating = (data) => data.settings.test_mode && data.test_allowed && canEdit();

function classes(data, render) {
    if (!data.watched.length) {
        return [el('section', { class: 'panel' }, el('h3', {}, 'Turmas acompanhadas'), el('p', { class: 'muted' }, 'Ninguém está acompanhando turma agora. Só o que aparecer aqui é consultado no SIGAA.'))];
    }
    return [el('section', { class: 'panel' },
        el('h3', {}, 'Turmas acompanhadas'),
        el('p', { class: 'muted' }, 'Só estas turmas são consultadas. A contagem é somada: não há como saber quem acompanha.'),
        el('table', {},
            el('thead', {}, el('tr', {}, ['Matéria', 'Turma', 'Unidade', 'Acompanham', 'Última leitura', ''].map((label) => el('th', {}, label)))),
            el('tbody', {}, data.watched.map((item) => el('tr', {},
                el('td', {}, `${item.code} · ${item.name}`),
                el('td', {}, item.number || 'qualquer'),
                el('td', {}, item.unit || '—'),
                el('td', { class: 'num' }, fmt(item.people)),
                el('td', {}, item.vacancies === null ? '—' : `${item.occupied}/${item.vacancies}`),
                el('td', {}, simulating(data) && item.number ? el('button', { type: 'button', onclick: () => simulate(item.code, item.number, render) }, 'Simular vaga') : null))))))];
}

function period(data, render) {
    const settings = data.settings;
    const semesters = [...new Set([settings.semester, ...data.semesters, ...data.windows.map((w) => w.semester)].filter(Boolean))];
    return [
        el('section', { class: 'panel' },
            el('h3', {}, 'Valendo agora'),
            el('p', {}, `Semestre ${data.semester || '—'} · de ${onlyDay(data.starts_at)} até ${onlyDay(data.ends_at, 1000)}.`),
            el('p', { class: 'muted' }, `Calendário acadêmico: ${data.windows.map((w) => `${w.semester} em ${onlyDay(w.starts_at)}`).join(' · ') || 'sem datas publicadas'}.`)),
        form(data, render, 'Semestre e período', 'No automático, depois que uma matrícula extraordinária termina o monitor passa sozinho para a seguinte, com as datas do calendário.',
            (values) => ({
                ...booleans(values, ['auto_semester', 'auto_dates', 'include_summer']),
                semester: String(values.get('semester')),
                starts_at: isoValue(values.get('starts_at')),
                ends_at: isoValue(values.get('ends_at')),
            }),
            toggle(settings, 'auto_semester', 'Escolher o semestre automaticamente'),
            toggle(settings, 'auto_dates', 'Usar as datas do calendário acadêmico'),
            toggle(settings, 'include_summer', 'Incluir períodos de verão (.4)'),
            el('div', { class: 'grid g2' },
                field('Semestre manual', el('select', { name: 'semester', disabled: !canEdit() }, el('option', { value: '' }, 'Nenhum'), semesters.map((value) => el('option', { value, selected: value === settings.semester }, value))), 'Vale só com a escolha automática desligada.'),
                el('span', {}),
                field('Abre em', el('input', { name: 'starts_at', type: 'datetime-local', value: localValue(settings.starts_at), disabled: !canEdit() }), 'Vale só com as datas do calendário desligadas.'),
                field('Fecha em', el('input', { name: 'ends_at', type: 'datetime-local', value: localValue(settings.ends_at), disabled: !canEdit() }), 'Neste momento tudo é apagado.'))),
    ];
}

function reading(data, render) {
    const settings = data.settings;
    const names = ['interval_minutes', 'workers', 'request_gap_ms', 'confirm_seconds', 'max_targets', 'max_boxes', 'silence_minutes', 'notice_ttl_minutes', 'max_attempts'];
    const flags = ['registrations_open', 'collection_paused', 'sending_paused'];
    return [form(data, render, 'Leitura e limites', 'A tela do aluno mostra o intervalo que você escolher aqui.',
        (values) => ({ ...numbers(values, names), ...booleans(values, flags), closed_message: String(values.get('closed_message')).trim() }),
        el('div', { class: 'grid g2' },
            number(settings, 'interval_minutes', 'Intervalo entre leituras (minutos)', 1, 60),
            number(settings, 'workers', 'Consultas em paralelo', 1, 6, 'Departamentos consultados ao mesmo tempo.'),
            number(settings, 'request_gap_ms', 'Pausa de cada consulta (ms)', 200, 5000, 'Espera antes da próxima no SIGAA.'),
            number(settings, 'confirm_seconds', 'Espera para confirmar a vaga (s)', 0, 60, 'Relê antes de avisar.'),
            number(settings, 'max_targets', 'Turmas por pessoa', 1, 30, 'Limite aplicado na tela do aluno.'),
            number(settings, 'max_boxes', 'Máximo de turmas acompanhadas no total', 10, 100000),
            number(settings, 'silence_minutes', 'Silêncio entre avisos da mesma turma (minutos)', 0, 240),
            number(settings, 'notice_ttl_minutes', 'Validade do aviso (minutos)', 5, 240, 'Depois disso não é mais enviado.'),
            number(settings, 'max_attempts', 'Tentativas de envio', 1, 8)),
        toggle(settings, 'registrations_open', 'Aceitar novas turmas'),
        toggle(settings, 'collection_paused', 'Pausar a leitura no SIGAA'),
        toggle(settings, 'sending_paused', 'Pausar o envio de avisos'),
        field('Mensagem com cadastros fechados', el('input', { name: 'closed_message', maxlength: 240, value: settings.closed_message, disabled: !canEdit() })))];
}

function noticeTab(data, render) {
    const title = el('input', { name: 'notice_title', maxlength: 80, required: true, value: data.settings.notice_title, disabled: !canEdit() });
    const body = el('textarea', { name: 'notice_body', maxlength: 240, rows: 5, required: true, disabled: !canEdit() }, data.settings.notice_body);
    const shownTitle = el('strong', {});
    const shownBody = el('span', { style: 'white-space:pre-line' });
    const error = el('p', { class: 'error' });
    let timer;
    const preview = async () => {
        try {
            const result = await call('/seat-monitor/preview', { method: 'POST', body: JSON.stringify({ notice_title: title.value, notice_body: body.value }) });
            shownTitle.textContent = result.title;
            shownBody.textContent = result.body;
            error.textContent = '';
        } catch (failure) {
            error.textContent = failure.message;
        }
    };
    for (const input of [title, body]) input.addEventListener('input', () => { clearTimeout(timer); timer = setTimeout(preview, 400); });
    void preview();
    const restore = el('button', { type: 'button', onclick: () => { title.value = data.defaults.notice_title; body.value = data.defaults.notice_body; void preview(); } }, 'Voltar ao texto padrão');
    return [
        form(data, render, 'Texto da notificação', 'Campos que você pode usar: {materia}, {codigo}, {turma}, {vagas}, {horario}, {professor} e {hora}. Linha sem conteúdo some.',
            (values) => ({ notice_title: String(values.get('notice_title')).trim(), notice_body: String(values.get('notice_body')).trim() }),
            field('Título', title),
            field('Mensagem', body),
            canEdit() ? restore : null,
            error),
        el('section', { class: 'panel' },
            el('h3', {}, 'Como aparece no aparelho'),
            el('div', { style: 'max-width:360px;border:1px solid var(--line);border-radius:16px;padding:14px;display:flex;gap:12px;align-items:flex-start' },
                el('span', { class: 'brand-mark', 'aria-hidden': 'true' }, 'F'),
                el('div', { style: 'display:flex;flex-direction:column;gap:4px;min-width:0' }, el('small', { class: 'muted' }, 'Followw · agora'), shownTitle, shownBody)),
            el('p', { class: 'muted' }, 'O desenho final é o do sistema de cada aparelho. Salve e use "Enviar teste" no monitor para ver o de verdade.')),
    ];
}

function test(data, render) {
    const settings = data.settings;
    if (!data.test_allowed) return [el('section', { class: 'panel' }, el('p', { class: 'muted' }, 'A simulação não existe em produção. Use "Enviar teste" na tela do monitor.'))];
    const mode = form(data, render, 'Modo de teste', 'Abre o monitor fora do período e usa vagas simuladas, sem nenhuma consulta ao SIGAA.',
        (values) => booleans(values, ['test_mode']),
        toggle(settings, 'test_mode', 'Modo de teste (vagas simuladas)'));
    if (!simulating(data)) return [mode];

    const code = el('input', { required: true, list: 'seat-codes', placeholder: 'Ex.: CIC0004', autocomplete: 'off' });
    const codes = el('datalist', { id: 'seat-codes' });
    const turma = el('select', { required: true }, el('option', { value: '' }, 'Escolha a matéria'));
    const fill = () => {
        const subject = offer?.subjects.find((s) => s.code === code.value.trim().toUpperCase());
        turma.replaceChildren(...(subject
            ? subject.classes.map((c) => el('option', { value: c.number }, `Turma ${c.number} · ${c.professors.join(', ') || 'sem docente'} · ${c.schedule || ''}`))
            : [el('option', { value: '' }, 'Escolha a matéria')]));
    };
    code.addEventListener('input', fill);
    void (offer?.semester === data.semester ? Promise.resolve(offer) : fetch('/seat-monitor/offer').then((r) => r.json())).then((result) => {
        offer = result;
        codes.replaceChildren(...result.subjects.map((s) => el('option', { value: s.code }, s.name)));
    }).catch(() => notice('Não foi possível carregar a oferta.', true));

    return [
        mode,
        el('form', { class: 'panel', onsubmit: (event) => { event.preventDefault(); void simulate(code.value.trim().toUpperCase(), turma.value, render); } },
            el('h3', {}, 'Simular uma vaga'),
            el('ol', { class: 'muted' },
                el('li', {}, 'Abra o monitor no aparelho, escolha uma turma e toque em "Ativar avisos".'),
                el('li', {}, 'Volte aqui e simule a vaga nessa turma (ou use o botão em "Turmas acompanhadas").'),
                el('li', {}, 'A notificação chega como chegaria de verdade.')),
            el('div', { class: 'grid g2' }, field('Matéria', code, 'Digite o código ou escolha na lista.'), field('Turma', turma)),
            codes,
            el('button', { type: 'submit', class: 'primary' }, 'Simular abertura de vaga')),
    ];
}

function erase(data, render) {
    if (!canEdit()) return [el('section', { class: 'panel' }, el('p', { class: 'muted' }, 'Sem permissão para apagar.'))];
    const purge = async () => {
        if (!await confirmation('Apagar todos os cadastros do monitor?', 'Turmas acompanhadas, cofres e avisos somem. Não dá para desfazer.')) return;
        await act(() => call('/seat-monitor/purge', { method: 'POST' }), (result) => `${fmt(result.removed)} turma(s) acompanhada(s) apagada(s).`, render);
    };
    return [el('section', { class: 'panel' },
        el('h3', {}, 'Apagar dados do monitor'),
        el('p', { class: 'muted' }, 'Acontece sozinho no fim da matrícula extraordinária. Use só para encerrar antes.'),
        el('button', { type: 'button', class: 'danger', onclick: purge }, 'Apagar todos os cadastros'))];
}

export async function seatMonitorView(render) {
    const data = await call('/seat-monitor');
    const views = { overview, classes, period, reading, notice: noticeTab, test, data: erase };
    return [
        pageHeader('Monitor de vagas', 'Avisos de vaga na matrícula extraordinária. Só números somados: ninguém é identificado.'),
        data.courier ? null : el('div', { class: 'panel warn' }, el('p', { class: 'error' }, 'O carteiro não respondeu. Sem ele não há cadastro novo nem envio de aviso.')),
        el('div', { class: 'tabs' }, TABS.map(([key, label]) => el('button', { type: 'button', 'aria-pressed': String(tab === key), onclick: () => { tab = key; render(); } }, label))),
        ...views[tab](data, render),
    ];
}
