import { refusedFields } from './dashboard-audit-names.js';

export const $ = (selector) => document.querySelector(selector);
export const base = location.pathname.replace(/\/+$/, '') + '/api';
let readSignal;
let user;

export const setReadSignal = (signal) => { readSignal = signal; };
export const currentUser = () => user;
export const setUser = (value) => { user = value; };
export const hasPermission = (permission) => Boolean(user?.permissions?.includes(permission));
export const ROLES = { moderator: 'Moderador', administrator: 'Administrador', owner: 'Owner' };

export function el(tag, attrs = {}, ...children) {
    const node = document.createElement(tag);
    for (const [key, value] of Object.entries(attrs)) {
        if (value === undefined || value === null || value === false) continue;
        if (key === 'class') node.className = value;
        // a política de segurança bloqueia o atributo style; pela propriedade ele vale
        else if (key === 'style') node.style.cssText = value;
        else if (key === 'widthPercent') node.style.width = `${Math.max(0, Math.min(100, Number(value) || 0))}%`;
        else if (key.startsWith('on')) node.addEventListener(key.slice(2), value);
        else node.setAttribute(key, value === true ? '' : value);
    }
    for (const child of children.flat()) {
        if (child !== null && child !== undefined && child !== false) node.append(child instanceof Node ? child : document.createTextNode(String(child)));
    }
    return node;
}

/** Pedaços vazios de uma tela nunca podem virar o texto "null" ou "false". */
export const present = (children) => children.flat(Infinity).filter((child) => child !== null && child !== undefined && child !== false);

/** O servidor diz só o código dos campos recusados; aqui eles viram os nomes que aparecem na tela. */
function refusal(status, detail) {
    const fields = Array.isArray(detail) ? refusedFields(detail) : [];
    if (!fields.length) return `Não foi possível concluir (${status}). Confira os campos e tente novamente.`;
    return `Nada foi salvo. Confira: ${fields.join('; ')}.`;
}

const sending = new Map();

/** Dois toques no mesmo botão são um pedido só: com internet lenta, o aluno recebia duas respostas iguais. */
export function call(path, options = {}, _retried = false) {
    if (!options.method || options.method === 'GET' || options.body instanceof FormData) return request(path, options, _retried);
    const key = `${options.method} ${path} ${options.body ?? ''}`;
    if (!sending.has(key)) sending.set(key, request(path, options, _retried).finally(() => sending.delete(key)));
    return sending.get(key);
}

const never = () => new Promise(() => {});

let opening = 0;
/** Detalhe de um item: quem toca em outro antes de o primeiro chegar só vê o último. */
export async function callDetail(path) {
    const turn = ++opening;
    const answer = await call(path).catch((error) => { if (turn === opening) throw error; });
    return turn === opening ? answer : never();
}

/**
 * O navegador explica a falta de conexão em inglês. Num envio, a resposta pode ter se perdido depois de
 * gravar: repetir às cegas duplicaria. Leitura cancelada é de uma tela que já não existe, e ninguém a espera.
 */
const unanswered = (write) => (error) => {
    if (error.name === 'AbortError') return never();
    throw new TypeError(write ? 'O servidor não respondeu. Atualize a tela para ver se a mudança foi feita antes de repetir.' : 'Sem conexão com o servidor. Confira a internet e tente de novo.');
};

async function request(path, options, _retried) {
    const write = Boolean(options.method) && options.method !== 'GET';
    const headers = { ...options.headers, 'X-Admin-Request': '1' };
    if (options.body && !(options.body instanceof FormData)) headers['Content-Type'] = 'application/json';
    const response = await fetch(base + path, { ...options, signal: options.signal ?? (write ? undefined : readSignal), headers, credentials: 'same-origin', cache: 'no-store' }).catch(unanswered(write));
    if (response.status === 401 && response.headers.get('X-Admin-Session') === 'expired') document.dispatchEvent(new Event('admin:expired'));
    if (response.status === 403 && response.headers.get('X-Admin-Step-Up') === 'mfa' && !_retried && path !== '/self/mfa-check') {
        const renewed = await promptStepUpMfa();
        if (renewed) return request(path, options, true);
    }
    if (!response.ok) {
        const body = await response.json().catch(() => null);
        throw new Error(typeof body?.detail === 'string' ? body.detail : refusal(response.status, body?.detail));
    }
    return response.status === 204 ? null : response.json().catch(unanswered(write));
}

export function promptStepUpMfa() {
    return new Promise((resolve) => {
        const dialog = $('#confirmation');
        let ok = false;
        const input = el('input', { 'aria-label': 'Código MFA ou recuperação', placeholder: 'Código de 6 dígitos ou recuperação', autocomplete: 'one-time-code', maxlength: 64, required: true });
        const error = el('p', { class: 'error', role: 'alert' });
        const submit = el('button', { class: 'primary', type: 'submit' }, 'Validar MFA');
        const form = el('form', { onsubmit: async (event) => {
            event.preventDefault();
            const code = input.value.trim().toLowerCase();
            if (!code) return;
            submit.disabled = true;
            error.textContent = '';
            try {
                await call('/self/mfa-check', { method: 'POST', body: JSON.stringify({ code }) }, true);
                ok = true;
                notice('MFA revalidado por mais 15 minutos.');
                dialog.close();
            } catch (failure) {
                error.textContent = failure.message;
            } finally {
                submit.disabled = false;
            }
        } }, el('h2', {}, 'Confirmar MFA recente'), el('p', { class: 'muted' }, 'Esta operação sensível exige confirmação de MFA nos últimos 15 minutos. Digite um código atual do autenticador ou de recuperação.'), el('label', { class: 'form-field' }, 'Código MFA', input), error, el('div', { class: 'toolbar' }, el('button', { type: 'button', onclick: () => dialog.close() }, 'Cancelar'), submit));
        dialog.replaceChildren(form);
        dialog.addEventListener('close', () => { dialog.replaceChildren(); resolve(ok); }, { once: true });
        if (!dialog.open) dialog.showModal();
    });
}

let noticeTimer;
/** Erros ficam até serem fechados; confirmações de sucesso somem sozinhas para não cobrir a tela. */
export function notice(message, error = false) {
    const output = $('#notice');
    clearTimeout(noticeTimer);
    output.replaceChildren(el('span', {}, message), el('button', { type: 'button', class: 'ghost', 'aria-label': 'Fechar aviso', onclick: () => { output.hidden = true; } }, '×'));
    output.classList.toggle('error', error);
    output.hidden = false;
    if (!error) noticeTimer = setTimeout(() => { output.hidden = true; }, 12_000);
}

export function openDrawer(...children) {
    const drawer = $('#drawer');
    drawer.replaceChildren(el('button', { class: 'drawer-close ghost', type: 'button', 'aria-label': 'Fechar detalhes', onclick: closeDrawer }, 'Fechar ×'), ...present(children));
    if (!drawer.open) drawer.showModal();
}
export function closeDrawer() { $('#drawer').close(); $('#drawer').replaceChildren(); }

/**
 * Pergunta antes de agir. Cancelar devolve `null`; com `reason`, confirmar devolve o texto escrito, que
 * pode ser vazio. `required`: não deixa confirmar sem o motivo (o servidor recusaria).
 */
export function confirmation(title, description, { reason = false, required = false, text = '', label = 'Confirmar' } = {}) {
    return new Promise((resolve) => {
        const dialog = $('#confirmation');
        let answer = null;
        const input = reason ? el('textarea', { maxlength: 300, rows: 3, placeholder: required ? 'Motivo, sem dados pessoais' : 'Motivo, sem dados pessoais (opcional)', 'aria-label': 'Motivo', required }) : text ? el('input', { 'aria-label': 'Confirmação textual', placeholder: `Digite ${text}`, autocomplete: 'off' }) : null;
        const problem = el('p', { class: 'error', role: 'alert' });
        const confirm = () => {
            const written = input?.value.trim() ?? '';
            if (text && written !== text) problem.textContent = `Digite ${text} para confirmar.`;
            else if (reason && written.length < 3 && (required || written)) problem.textContent = required ? 'Escreva o motivo (3 letras ou mais).' : 'Escreva 3 letras ou mais, ou deixe em branco.';
            else { answer = reason ? written : true; dialog.close(); return; }
            input.focus();
        };
        dialog.replaceChildren(...present([el('h2', {}, title), el('p', { class: 'muted' }, description), input, problem]),
            el('div', { class: 'toolbar end' }, el('button', { onclick: () => dialog.close() }, 'Cancelar'),
                el('button', { class: 'primary', onclick: confirm }, label)));
        dialog.addEventListener('close', () => { dialog.replaceChildren(); resolve(answer); }, { once: true });
        dialog.showModal();
    });
}

export function safeCsvCell(value) {
    const raw = value === null || value === undefined ? '' : typeof value === 'object' ? JSON.stringify(value) : String(value);
    const neutralized = /^\s*[=+\-@\t\r]/.test(raw) ? `'${raw}` : raw;
    return `"${neutralized.replaceAll('"', '""')}"`;
}

export function downloadData(filename, rows, format = 'json') {
    if (!rows.length) { notice('Não há registros para exportar.', true); return; }
    let content, mime;
    if (format === 'csv') {
        const columns = [...new Set(rows.flatMap((row) => Object.keys(row)))];
        const lines = [columns.map(safeCsvCell).join(','), ...rows.map((row) => columns.map((col) => safeCsvCell(row[col])).join(','))];
        content = '\uFEFF' + lines.join('\r\n');
        mime = 'text/csv;charset=utf-8';
    } else {
        content = JSON.stringify(rows, null, 2);
        mime = 'application/json;charset=utf-8';
    }
    saveFile(new Blob([content], { type: mime }), `${filename}.${format}`);
}

/** Entrega um arquivo ao navegador. O Safari só o lê depois do clique, às vezes depois de perguntar. */
export function saveFile(blob, filename) {
    const url = URL.createObjectURL(blob);
    const link = el('a', { href: url, download: filename });
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 40_000);
}

/** Quantidade com a palavra no singular ou no plural: "1 curso", "2 cursos". */
export const counted = (total, one, many) => `${Number(total).toLocaleString('pt-BR')} ${Number(total) === 1 ? one : many}`;
export const when = (iso) => new Date(iso).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' });

/** A página pedida deixou de existir (o último item dela saiu)? Devolve a última que existe. */
export function lastPage(result, page) {
    const last = Math.max(1, Math.ceil(result.total / result.page_size));
    return !result.items.length && result.total && page > last ? last : null;
}
