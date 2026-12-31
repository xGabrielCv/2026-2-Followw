// Spam, limites de criação e prioridade por denúncias: o mesmo painel na Central, na Moderação e na Aprovação.
import { call, el, hasPermission, notice } from './dashboard-core.js';
import { fmt } from './dashboard-ui.js';

const EXTENSIONS = ['exe', 'bat', 'cmd', 'scr', 'msi', 'js', 'vbs', 'jar', 'ps1', 'lnk', 'apk', 'dll', 'hta', 'reg'];
const BASE = { mode: 'mark', hold_score: 60, block_score: 90, max_links: 2, duplicate_limit: 3, flood_threshold: 0, flag_shorteners: true, flag_commercial: true, flag_repetition: true, flag_caps: true, flag_file_names: true, blocked_extensions: EXTENSIONS };
const PRESETS = [
    ['Como era (só sinalizar)', 'Nada é segurado nem recusado; o filtro só marca o que parece spam para você ver.', { ...BASE }, { strong: 2, burst: 20 }],
    ['Equilibrado (recomendado)', 'Segura para aprovação o que tem nota 60 ou mais e recusa links bloqueados. Poucos falsos alarmes.', { ...BASE, mode: 'hold', flood_threshold: 40 }, { strong: 2, burst: 20 }],
    ['Rigoroso', 'Recusa nota 85+, segura 45+, no máximo 1 link, enxurrada a partir de 15 envios em 10 min.', { ...BASE, mode: 'block', hold_score: 45, block_score: 85, max_links: 1, duplicate_limit: 2, flood_threshold: 15 }, { strong: 2, burst: 10 }],
];
const MODES = [['off', 'Desligado'], ['mark', 'Só sinalizar (padrão)'], ['hold', 'Segurar para aprovação'], ['block', 'Recusar o muito suspeito e segurar o suspeito']];

function field(label, help, input) { return el('label', { class: 'rule-field' }, el('span', {}, label), input, help ? el('small', { class: 'muted' }, help) : null); }
function toggle(label, help, input) { return el('label', { class: 'switch rule-switch' }, el('span', {}, label, help ? el('small', { class: 'muted' }, ` ${help}`) : null), input); }
function block(title, description, ...children) { return el('section', { class: 'panel rule-block field-stack' }, el('h3', {}, title), description ? el('p', { class: 'muted' }, description) : null, ...children); }

export async function rulesPanel(render) {
    const [{ hub, spam }, quotaData] = await Promise.all([call('/community/settings'), call('/community/quotas')]);
    const { quotas } = quotaData;
    const canEdit = hasPermission('configure');
    const num = (name, value, min, max) => el('input', { type: 'number', name, min, max, value, disabled: !canEdit, required: true });
    const chk = (name, value) => el('input', { type: 'checkbox', role: 'switch', name, checked: value, disabled: !canEdit });
    const mode = el('select', { name: 'mode', disabled: !canEdit }, MODES.map(([v, l]) => el('option', { value: v, selected: spam.mode === v }, l)));
    const domains = el('textarea', { name: 'domains', rows: 4, disabled: !canEdit, placeholder: 'exemplo.com' }, spam.blocked_domains.join('\n'));
    const extensions = el('textarea', { name: 'extensions', rows: 3, disabled: !canEdit, placeholder: 'exe' }, spam.blocked_extensions.join('\n'));
    const inputs = {
        hold_score: num('hold_score', spam.hold_score, 10, 100), block_score: num('block_score', spam.block_score, 20, 100), max_links: num('max_links', spam.max_links, 0, 20),
        duplicate_limit: num('duplicate_limit', spam.duplicate_limit, 0, 50), flood_threshold: num('flood_threshold', spam.flood_threshold, 0, 500),
        strong_reports: num('strong_reports', hub.strong_reports, 1, 20), burst: num('burst', quotaData.burst_per_minute, 0, 500),
        flag_shorteners: chk('flag_shorteners', spam.flag_shorteners), flag_commercial: chk('flag_commercial', spam.flag_commercial),
        flag_repetition: chk('flag_repetition', spam.flag_repetition), flag_caps: chk('flag_caps', spam.flag_caps), flag_file_names: chk('flag_file_names', spam.flag_file_names),
    };
    const edits = {};
    const quotaRows = quotas.map((q) => {
        const hour = el('input', { type: 'number', min: 1, max: 2000, required: true, value: q.hour, disabled: !canEdit, 'aria-label': `${q.label}: por hora` });
        const day = el('input', { type: 'number', min: 0, max: 20000, required: true, value: q.day, disabled: !canEdit, 'aria-label': `${q.label}: por dia` });
        edits[q.key] = { q, hour, day };
        return el('tr', {}, el('td', {}, el('strong', {}, q.label), q.custom ? el('span', { class: 'badge warn' }, 'personalizado') : null), el('td', {}, hour), el('td', {}, day), el('td', { class: 'muted' }, `usual: ${q.default_hour}/h · ${q.default_day}/dia`));
    });
    const apply = (values, extra) => {
        mode.value = values.mode;
        for (const key of ['hold_score', 'block_score', 'max_links', 'duplicate_limit', 'flood_threshold']) inputs[key].value = values[key];
        for (const key of ['flag_shorteners', 'flag_commercial', 'flag_repetition', 'flag_caps', 'flag_file_names']) inputs[key].checked = values[key];
        extensions.value = values.blocked_extensions.join('\n');
        inputs.strong_reports.value = extra.strong; inputs.burst.value = extra.burst;
        notice('Valores aplicados no formulário. Clique em “Salvar tudo” para valer.');
    };
    const presetRow = el('div', { class: 'preset-row' }, PRESETS.map(([title, text, values, extra]) => el('button', { type: 'button', class: 'preset', disabled: !canEdit, onclick: () => apply(values, extra) }, el('strong', {}, title), el('span', { class: 'muted' }, text))));
    const resetQuotas = el('button', { type: 'button', disabled: !canEdit, onclick: () => { for (const { q, hour, day } of Object.values(edits)) { hour.value = q.default_hour; day.value = q.default_day; } notice('Limites usuais aplicados no formulário. Salve para valer.'); } }, 'Voltar aos limites usuais');
    const sample = el('textarea', { rows: 3, 'aria-label': 'Texto para testar com as regras', placeholder: 'Cole um texto, um link ou um nome de arquivo para ver a nota do filtro (nada é salvo)' });
    const result = el('div', { role: 'status', class: 'muted' });
    const tryIt = el('button', { type: 'button', onclick: async () => {
        try {
            const r = await call('/community/spam/test', { method: 'POST', body: JSON.stringify({ text: sample.value, spam: collect().spam }) });
            result.replaceChildren(el('strong', {}, `Nota ${r.score}/100 (${r.level}) — ${r.action}.`), el('ul', {}, r.reasons.map((x) => el('li', {}, x))));
        } catch (error) { notice(error.message, true); }
    } }, 'Testar com as regras do formulário');
    const wrap = el('form', { class: 'grid rules-form' });
    function collect() {
        const lines = (area) => area.value.split('\n').map((s) => s.trim()).filter(Boolean);
        return {
            hub: { strong_reports: Number(inputs.strong_reports.value) },
            spam: {
                mode: mode.value, hold_score: Number(inputs.hold_score.value), block_score: Number(inputs.block_score.value), max_links: Number(inputs.max_links.value),
                duplicate_limit: Number(inputs.duplicate_limit.value), flood_threshold: Number(inputs.flood_threshold.value),
                flag_shorteners: inputs.flag_shorteners.checked, flag_commercial: inputs.flag_commercial.checked, flag_repetition: inputs.flag_repetition.checked, flag_caps: inputs.flag_caps.checked, flag_file_names: inputs.flag_file_names.checked,
                blocked_domains: lines(domains), blocked_extensions: lines(extensions),
            },
        };
    }
    wrap.append(
        block('Atalhos de configuração', 'Preenchem o formulário abaixo de uma vez. Nada vale até você salvar.', presetRow),
        block('Filtro de spam: textos e links', 'Todo texto enviado (avaliação, dúvida, resposta, guia, grupo, achado) passa por aqui antes de publicar.',
            field('O que fazer quando parece spam', 'Só sinalizar mantém tudo como era: o item entra e aparece em “Suspeitos de spam”.', mode),
            el('div', { class: 'grid g3' },
                field('Segurar a partir da nota', 'De 10 a 100. Vai para “Aguardando aprovação”.', inputs.hold_score),
                field('Recusar a partir da nota', 'Só no modo “recusar”. O aluno vê um aviso.', inputs.block_score),
                field('Máximo de links por texto', 'Links de grupos conhecidos (WhatsApp, Telegram, Drive) também contam.', inputs.max_links)),
            toggle('Desconfiar de link encurtado', 'bit.ly e parecidos escondem o destino.', inputs.flag_shorteners),
            toggle('Desconfiar de propaganda, golpe e apostas', 'Palavras como “renda extra”, “cassino”, “pix”.', inputs.flag_commercial),
            toggle('Desconfiar de repetição e texto sem sentido', 'Mesma palavra muitas vezes, letras repetidas, excesso de emojis.', inputs.flag_repetition),
            toggle('Desconfiar de texto gritado', 'Quase tudo em maiúsculas e muitas exclamações.', inputs.flag_caps),
            field('Endereços sempre bloqueados (um por linha)', 'Qualquer link para estes sites (e subdomínios) recebe nota 100.', domains)),
        block('Filtro de spam: arquivos e anexos', 'O nome do arquivo enviado é examinado junto com o texto; o conteúdo continua passando pelos motores de segurança e pelo antivírus.',
            toggle('Desconfiar de arquivos perigosos', 'Inclusive disfarçados, como “boleto.pdf.exe”.', inputs.flag_file_names),
            field('Finais de arquivo suspeitos (um por linha)', 'Só o final, sem o ponto: exe, bat, js…', extensions)),
        block('Repetição e enxurrada', 'Protege contra quem manda a mesma coisa várias vezes ou contra muitos envios de uma vez.',
            el('div', { class: 'grid g3' },
                field('Textos idênticos em 10 minutos', 'Acima disso vira spam em massa. 0 desliga.', inputs.duplicate_limit),
                field('Modo enxurrada: envios do mesmo tipo em 10 minutos', 'Acima disso os novos esperam aprovação (modos segurar/recusar). 0 desliga.', inputs.flood_threshold),
                field('Denúncias para subir na prioridade', 'Itens com esse número de denúncias abertas ficam no topo.', inputs.strong_reports))),
        block('Limites de criação por rede', `Quantos envios cada rede pode fazer. Hoje a folga de rede é ×${quotaData.multiplier} (muda em “Limites de tamanho”). Vale em até 30 segundos. 0 em “dia” tira o teto diário.`,
            el('div', { class: 'grid g3' }, field('Rajada: envios por minuto (qualquer tipo)', 'Freia script que dispara muitos envios de uma vez. 0 desliga.', inputs.burst)),
            el('table', { class: 'quota-table' }, el('thead', {}, el('tr', {}, ['Tipo de envio', 'Por hora', 'Por dia', 'Valor usual'].map((h) => el('th', {}, h)))), el('tbody', {}, quotaRows)),
            el('div', { class: 'toolbar' }, resetQuotas)),
        block('Testar o filtro', 'Veja a nota de um texto, link ou nome de arquivo sem publicar nada.', sample, el('div', { class: 'toolbar' }, tryIt), result),
        canEdit ? el('div', { class: 'savebar' }, el('span', { class: 'muted' }, 'Spam, prioridade e limites são salvos juntos e ficam no registro de auditoria.'), el('button', { type: 'submit', class: 'primary' }, 'Salvar tudo')) : el('p', { class: 'notice' }, 'Só quem tem permissão de configuração pode alterar estas regras.'));
    wrap.addEventListener('submit', async (event) => {
        event.preventDefault();
        const overrides = {};
        for (const [key, { q, hour, day }] of Object.entries(edits)) {
            if (Number(hour.value) !== q.default_hour || Number(day.value) !== q.default_day) overrides[key] = { hour: Number(hour.value), day: Number(day.value) };
        }
        try {
            await call('/community/settings', { method: 'PUT', body: JSON.stringify(collect()) });
            await call('/community/quotas', { method: 'PUT', body: JSON.stringify({ overrides, burst_per_minute: Number(inputs.burst.value) }) });
            notice('Regras e limites salvos.'); void render();
        } catch (error) { notice(error.message, true); }
    });
    return wrap;
}

export { fmt };
