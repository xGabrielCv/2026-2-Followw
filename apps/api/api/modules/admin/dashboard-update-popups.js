// Avisos de atualização: pop-ups quando sai algo novo e lembretes aleatórios.
import { call, el, notice } from './dashboard-core.js';
import { needs, pageHeader } from './dashboard-ui.js';

const EVENTS = [
    ['offer', 'Oferta do próximo semestre', 'Avisa quando a oferta de turmas de um semestre novo é divulgada.'],
    ['calendar', 'Calendário novo', 'Avisa quando um calendário acadêmico novo é publicado.'],
    ['group', 'Grupo novo na turma', 'Avisa quando alguém cadastra o grupo de uma turma em que o aluno está. O aparelho compara com as turmas dele; o servidor só diz quais matérias tiveram grupo novo.'],
    ['material', 'Material novo na matéria', 'Avisa quando um material novo entra numa matéria que o aluno cursa.'],
    ['internship', 'Estágio novo', 'Avisa quando aparece um estágio novo no mural. O mural é lido junto com a atualização da conta do aluno, e a primeira leitura só anota o que já existe.'],
    ['guide', 'Guia novo', 'Avisa quando um guia novo é aprovado na comunidade.'],
];
const REMINDERS = [
    ['remind_review', 'Lembrete de avaliar professores', 'Convida a avaliar os professores, inclusive os de semestres passados.'],
    ['remind_group', 'Lembrete de cadastrar o grupo da turma', 'Convida a cadastrar o grupo das turmas para ajudar os novatos.'],
    ['remind_material', 'Lembrete de compartilhar material', 'Convida a compartilhar materiais importantes das matérias.'],
    ['remind_share', 'Lembrete de compartilhar índices das turmas', 'Convida a compartilhar as aprovações e reprovações das turmas, sem dado pessoal. Nunca aparece para quem já compartilha. A chance padrão é alta.'],
    ['remind_backup', 'Lembrete de fazer backup', 'Lembra de exportar o backup em Uso de dados, para não perder planos, presenças marcadas e configurações.'],
];

const PRIORITY = {
    whatsnew: ['O que há de novo', 'Aviso da versão do app, que aparece ao abrir.'],
    alert: ['Convite de avaliação do semestre', 'Avaliar professores no primeiro dia, no meio e no fim do semestre. Já inclui a opção de compartilhar os índices.'],
    share: ['Convite de compartilhar (primeira abertura)', 'Pergunta uma vez se o aluno quer compartilhar os índices das turmas.'],
    event: ['Avisos de novidade', 'Oferta, calendário, grupo, material, estágio e guia novos.'],
    reminder: ['Lembretes aleatórios', 'Avaliar professores, cadastrar grupo, compartilhar material ou índices e fazer backup.'],
};

export async function updatePopupsView(render) {
    const cfg = await call('/update-popups');
    const checkbox = (checked) => el('input', { type: 'checkbox', checked });
    const rows = new Map();
    const row = ([key, name, explanation], reminder) => {
        const rule = cfg[key];
        const on = checkbox(rule.mode !== 'off');
        const test = checkbox(rule.mode === 'test');
        needs(on, test);
        const title = el('input', { type: 'text', value: rule.title || '', maxlength: 120, placeholder: 'Usar o título padrão' });
        const message = el('textarea', { rows: 2, maxlength: 400, placeholder: 'Usar a mensagem padrão' }, rule.message || '');
        const chance = reminder ? el('input', { type: 'number', min: 0, max: 100, step: 1, value: rule.chance, required: true }) : null;
        rows.set(key, { on, test, title, message, chance });
        const badge = rule.mode === 'test' ? ' · teste' : rule.mode === 'off' ? ' · desligado' : '';
        return el('details', { class: 'alert-version' },
            el('summary', { 'data-help': explanation }, name + badge), el('p', { class: 'muted' }, explanation),
            el('div', { class: 'grid g2' },
                el('label', { class: 'switch' }, el('span', {}, 'Ativar este aviso'), on),
                el('label', { class: 'switch' }, el('span', {}, 'Modo de teste (aparece sempre)'), test)),
            chance ? el('label', { class: 'form-field' }, 'Chance de aparecer por abertura (%)', chance) : null,
            el('label', { class: 'form-field' }, 'Título próprio (opcional)', title),
            el('label', { class: 'form-field' }, 'Mensagem própria (opcional)', message));
    };
    let order = [...cfg.priority];
    const list = el('ol', { class: 'steps' });
    const draw = () => list.replaceChildren(...order.map((id, index) => el('li', {},
        el('div', { class: 'toolbar' },
            el('strong', { 'data-help': PRIORITY[id][1] }, PRIORITY[id][0]),
            el('button', { type: 'button', disabled: index === 0, 'aria-label': `Subir ${PRIORITY[id][0]}`, onclick: () => { [order[index - 1], order[index]] = [order[index], order[index - 1]]; draw(); } }, '▲'),
            el('button', { type: 'button', disabled: index === order.length - 1, 'aria-label': `Descer ${PRIORITY[id][0]}`, onclick: () => { [order[index + 1], order[index]] = [order[index], order[index + 1]]; draw(); } }, '▼')),
        el('span', { class: 'muted' }, PRIORITY[id][1]))));
    draw();
    const interval = el('input', { type: 'number', min: 1, max: 90, step: 1, value: cfg.reminder_interval_days, required: true });
    const novelty = el('input', { type: 'number', min: 3, max: 21, step: 1, value: cfg.novelty_days, required: true });
    const integralization = cfg.integralization_notice;
    const integralizationEnabled = checkbox(integralization.enabled);
    const integralizationFields = [
        ['title', 'Título do pop-up', 120, false],
        ['introduction', 'Introdução', 300, true],
        ['semester_end_title', 'Título do aviso de fim de semestre', 160, false],
        ['semester_end_message', 'Aviso de fim de semestre', 600, true],
        ['rounding_message', 'Aviso sobre o percentual inteiro', 400, true],
        ['curriculum_message', 'Aviso sobre as regras da matriz e do PPC', 400, true],
    ].map(([key, label, max, multiline]) => {
        const attrs = { maxlength: max, placeholder: 'Usar o texto padrão' };
        const input = multiline
            ? el('textarea', { ...attrs, rows: 2 }, integralization[key])
            : el('input', { ...attrs, type: 'text', value: integralization[key] });
        return { key, input, field: el('label', { class: 'form-field' }, label, input) };
    });
    const payload = () => {
        const body = {
            reminder_interval_days: Number(interval.value),
            novelty_days: Number(novelty.value),
            priority: order,
            integralization_notice: {
                enabled: integralizationEnabled.checked,
                ...Object.fromEntries(integralizationFields.map(({ key, input }) => [key, input.value.trim()])),
            },
        };
        for (const [key, r] of rows) {
            body[key] = { mode: !r.on.checked ? 'off' : r.test.checked ? 'test' : 'on', title: r.title.value.trim(), message: r.message.value.trim() };
            if (r.chance) body[key].chance = Number(r.chance.value);
        }
        return body;
    };
    const all = [...EVENTS, ...REMINDERS].map(([key]) => cfg[key].mode);
    const form = el('form', { class: 'panel alert-settings', onsubmit: (event) => event.preventDefault() },
        el('h3', {}, 'Avisos de atualização e lembretes'),
        el('p', { class: 'muted' }, 'Pop-ups só para quem está logado. O app confere o que mudou ao abrir e compara com as turmas do próprio aparelho; o servidor nunca sabe quem viu o quê. Só um pop-up aparece por vez.'),
        el('div', { class: 'alert-status' },
            el('strong', {}, `${all.filter((mode) => mode === 'on').length} ligados`),
            el('span', {}, `${all.filter((mode) => mode === 'test').length} em teste`),
            el('span', { class: 'muted' }, `${all.filter((mode) => mode === 'off').length} desligados`)),
        el('h4', {}, 'Avisos de novidade'),
        el('p', { class: 'muted' }, 'Cada aviso mostra "Continuar", o botão que leva à tela e "Não mostrar novamente", que pergunta se silencia só este aviso ou o tipo inteiro. No teste ele aparece sempre, mesmo sem novidade, e nada fica gravado.'),
        ...EVENTS.map((item) => row(item, false)),
        el('label', { class: 'form-field' }, 'Dias em que um grupo ou material conta como novidade', novelty),
        el('h4', {}, 'Lembretes aleatórios'),
        el('p', { class: 'muted' }, 'Aparecem por sorteio a cada abertura do app, no máximo um por intervalo para a mesma pessoa.'),
        ...REMINDERS.map((item) => row(item, true)),
        el('label', { class: 'form-field' }, 'Dias mínimos entre dois lembretes', interval),
        el('h4', {}, 'Avisos ao entrar em uma ferramenta'),
        el('details', { class: 'alert-version' },
            el('summary', {}, 'Simular integralização futura'),
            el('p', { class: 'muted' }, 'Quando ativado, aparece a cada entrada na Integralização Futura. Desativar mantém o aviso amarelo na tela. Campos em branco usam o texto padrão.'),
            el('label', { class: 'switch' }, el('span', {}, 'Ativar aviso da Integralização Futura'), integralizationEnabled),
            ...integralizationFields.map(({ field }) => field)),
        el('h4', {}, 'Prioridade dos pop-ups'),
        el('p', { class: 'muted' }, 'Quando mais de um pop-up quer aparecer, o de cima abre primeiro e os outros esperam a vez. Nunca aparecem dois juntos.'),
        list,
        el('div', { class: 'toolbar' },
            el('button', { class: 'primary', type: 'button', onclick: async () => {
                if (!form.reportValidity()) return;
                try {
                    await call('/update-popups', { method: 'PUT', body: JSON.stringify(payload()) });
                    notice('Avisos salvos.');
                    await render();
                } catch (error) { notice(error.message, true); }
            } }, 'Salvar configuração')));
    return [pageHeader('Avisos de atualização', 'Quando o app avisa sozinho que algo novo saiu e quando faz lembretes raros.'), form];
}
