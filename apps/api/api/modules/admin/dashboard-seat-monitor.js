import { call, confirmation, el, hasPermission, notice, when } from './dashboard-core.js';
import { pageHeader, tile } from './dashboard-ui.js';

const fmt = (value) => new Intl.NumberFormat('pt-BR').format(value ?? 0);
const date = (iso) => (iso ? when(iso) : '—');
const RESULT = { ran: 'Leitura feita.', idle: 'Nenhuma turma acompanhada: nada a consultar.', closed: 'Monitor fechado: fora do período.', paused: 'A coleta está pausada.', waiting: 'Outra leitura está em andamento.' };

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

function settingsForm(data, render) {
    const settings = data.settings;
    const toggle = (name, label) => el('label', { class: 'switch' }, el('span', {}, label), el('input', { type: 'checkbox', name, checked: settings[name] }));
    const number = (name, label, min, max) => el('label', {}, label, el('input', { name, type: 'number', min, max, step: 1, required: true, value: settings[name] }));
    const semesters = [...new Set([settings.semester, ...data.semesters].filter(Boolean))];
    return el('form', { class: 'panel', onsubmit: async (event) => {
        event.preventDefault();
        const form = new FormData(event.currentTarget);
        const body = {
            semester: String(form.get('semester')),
            starts_at: isoValue(form.get('starts_at')),
            ends_at: isoValue(form.get('ends_at')),
            closed_message: String(form.get('closed_message')).trim(),
        };
        for (const name of ['registrations_open', 'collection_paused', 'sending_paused', 'test_mode']) body[name] = form.get(name) === 'on';
        for (const name of ['interval_minutes', 'max_targets', 'silence_minutes']) body[name] = Number(form.get(name));
        if (!await confirmation('Salvar a configuração?', 'Se o novo período estiver fechado ou for outra matrícula, todos os cadastros do monitor são apagados agora.')) return;
        await act(() => call('/seat-monitor/settings', { method: 'PUT', body: JSON.stringify(body) }), 'Configuração salva e registrada na auditoria.', render);
    } },
    el('h3', {}, 'Configuração do monitor'),
    el('div', { class: 'grid g2' },
        el('label', {}, 'Semestre das turmas', el('select', { name: 'semester' }, el('option', { value: '' }, 'Escolha'), semesters.map((value) => el('option', { value, selected: value === settings.semester }, value)))),
        number('interval_minutes', 'Intervalo entre leituras (minutos)', 1, 60),
        el('label', {}, 'Início da matrícula extraordinária', el('input', { name: 'starts_at', type: 'datetime-local', value: localValue(settings.starts_at) })),
        el('label', {}, 'Fim da matrícula extraordinária', el('input', { name: 'ends_at', type: 'datetime-local', value: localValue(settings.ends_at) })),
        number('max_targets', 'Turmas por pessoa', 1, 30),
        number('silence_minutes', 'Silêncio entre avisos da mesma turma (minutos)', 0, 240),
        toggle('registrations_open', 'Aceitar novos cadastros'),
        toggle('collection_paused', 'Pausar a leitura no SIGAA'),
        toggle('sending_paused', 'Pausar o envio de avisos'),
        data.test_allowed ? toggle('test_mode', 'Modo de teste (vagas simuladas)') : null,
        el('label', {}, 'Mensagem com cadastros fechados', el('input', { name: 'closed_message', maxlength: 240, value: settings.closed_message }))),
    hasPermission('configure') ? el('button', { type: 'submit', class: 'primary' }, 'Salvar configuração') : null);
}

function simulator(data, render) {
    if (!data.settings.test_mode || !data.test_allowed || !hasPermission('configure')) return null;
    const code = el('input', { required: true, placeholder: 'MAT0025', maxlength: 11 });
    const number = el('input', { required: true, placeholder: '01', maxlength: 4 });
    return el('form', { class: 'panel', onsubmit: async (event) => {
        event.preventDefault();
        await act(
            () => call('/seat-monitor/simulate', { method: 'POST', body: JSON.stringify({ code: code.value.trim().toUpperCase(), number: number.value.trim() }) }),
            (result) => `Simulação feita: ${fmt(result.opened)} abertura(s) e ${fmt(result.sent)} aviso(s) enviado(s).`,
            render,
        );
    } },
    el('h3', {}, 'Simular uma vaga'),
    el('p', { class: 'muted' }, 'Lota a turma, lê, abre uma vaga e lê de novo. Quem acompanha recebe o aviso de verdade, sem nenhuma consulta ao SIGAA.'),
    el('div', { class: 'grid g2' }, el('label', {}, 'Código da matéria', code), el('label', {}, 'Número da turma', number)),
    el('button', { type: 'submit' }, 'Simular abertura de vaga'));
}

export async function seatMonitorView(render) {
    const data = await call('/seat-monitor');
    const run = () => act(() => call('/seat-monitor/run', { method: 'POST' }), (result) => RESULT[result.result] || 'Feito.', render);
    const purge = async () => {
        if (!await confirmation('Apagar todos os cadastros do monitor?', 'Códigos, turmas escolhidas e avisos somem. Não dá para desfazer.')) return;
        await act(() => call('/seat-monitor/purge', { method: 'POST' }), (result) => `${fmt(result.removed)} cadastro(s) apagado(s).`, render);
    };
    return [
        pageHeader('Monitor de vagas', 'Avisos de vaga na matrícula extraordinária. Só números somados: ninguém é identificado.',
            el('button', { type: 'button', onclick: run }, 'Ler vagas agora')),
        data.courier ? null : el('div', { class: 'panel warn' }, el('p', { class: 'error' }, 'O carteiro não respondeu. Sem ele não há cadastro novo nem envio de aviso.')),
        el('div', { class: 'grid g4' },
            tile('Situação', data.open ? 'Aberto' : 'Fechado', { hint: data.settings.test_mode ? 'modo de teste' : '' }),
            tile('Cadastros ativos', fmt(data.alerts)),
            tile('Turmas acompanhadas', fmt(data.targets), { hint: `${fmt(data.subjects)} matéria(s)` }),
            tile('Avisos gerados', fmt(data.notices))),
        el('section', { class: 'panel' },
            el('h3', {}, 'Última leitura'),
            el('p', { class: 'muted' }, `Terminou: ${date(data.last_finished)} · Departamentos consultados: ${fmt(data.units)} · Falhas: ${fmt(data.failures)} · Turmas que abriram: ${fmt(data.opened)} · Avisos enviados: ${fmt(data.sent)}`),
            data.error ? el('p', { class: 'error' }, `Erro na última leitura: ${data.error}`) : null),
        settingsForm(data, render),
        simulator(data, render),
        hasPermission('configure') ? el('details', { class: 'panel' },
            el('summary', {}, 'Apagar dados do monitor'),
            el('p', { class: 'muted' }, 'Acontece sozinho no fim da matrícula extraordinária. Use só para encerrar antes.'),
            el('button', { type: 'button', class: 'danger', onclick: purge }, 'Apagar todos os cadastros')) : null,
    ];
}
