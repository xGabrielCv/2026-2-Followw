// Aprovação prévia: o que os alunos enviaram e ainda não subiu para o aplicativo.
import { call, confirmation, el, hasPermission, lastPage, notice, when } from './dashboard-core.js';
import { bytes, pageHeader, sectionNav } from './dashboard-ui.js';
import { attachments } from './dashboard-files.js';
import { rulesPanel } from './dashboard-community-rules.js';

const filters = { kind: '', q: '', order: 'oldest', page: 1 };

function settingsPanel(settings, render) {
    const canEdit = hasPermission('configure');
    const switches = settings.kinds.map((item) => el('input', { type: 'checkbox', role: 'switch', checked: item.held, disabled: !canEdit, 'data-kind': item.kind, 'aria-label': item.label }));
    const daily = settings.review_hours % 24 === 0;
    const amount = el('input', { type: 'number', min: 1, max: 720, required: true, value: daily ? settings.review_hours / 24 : settings.review_hours, disabled: !canEdit, 'aria-label': 'Tempo médio de análise' });
    const unit = el('select', { 'aria-label': 'Unidade do tempo de análise', disabled: !canEdit },
        el('option', { value: '1', selected: !daily }, 'hora(s)'), el('option', { value: '24', selected: daily }, 'dia(s)'));
    const preview = el('p', { class: 'notice', role: 'status' });
    const describe = () => {
        const n = Number(amount.value) || 0;
        const word = unit.value === '24' ? (n === 1 ? 'dia' : 'dias') : (n === 1 ? 'hora' : 'horas');
        preview.textContent = `O aluno verá: “passa por aprovação antes de aparecer. Tempo médio de análise: cerca de ${n} ${word}.”`;
    };
    amount.addEventListener('input', describe);
    unit.addEventListener('change', describe);
    describe();
    const terms = el('textarea', { rows: 3, disabled: !canEdit, 'aria-label': 'Palavras que sempre pedem aprovação', placeholder: 'Uma por linha. Ex.: gabarito' }, settings.blocked_terms.join('\n'));
    const links = el('input', { type: 'checkbox', role: 'switch', checked: settings.hold_links, disabled: !canEdit, 'aria-label': 'Segurar envios com links' });
    const expire = el('input', { type: 'number', min: 0, max: 90, required: true, value: settings.expire_days, disabled: !canEdit, 'aria-label': 'Descartar envios parados (dias)' });
    const maxPending = el('input', { type: 'number', min: 20, max: 1000, step: 1, required: true, value: settings.max_pending_per_kind ?? 500, disabled: !canEdit, 'aria-label': 'Máximo de envios pendentes por tipo' });
    const syncReviewCap = () => { amount.max = Number(unit.value) === 24 ? 30 : 720; };
    syncReviewCap();
    unit.addEventListener('change', syncReviewCap);
    const all = (held) => { for (const input of switches) input.checked = held; };
    const rules = settings.personal_data;
    const toggle = (label, checked, data, help) => {
        const input = el('input', { type: 'checkbox', role: 'switch', checked, disabled: !canEdit, 'aria-label': label, ...data });
        return el('label', { class: 'switch' }, el('span', {}, label, help ? el('small', { class: 'muted' }, ` ${help}`) : null), input);
    };
    const rule = (key, label) => toggle(label, rules[key], { 'data-rule': key });
    const filter = rule('enabled', 'Bloquear publicações com dados pessoais');
    const groups = [['cpf', 'CPF'], ['registration', 'Matrícula'], ['email', 'E-mail'], ['phone', 'Celular e telefone']].map(([type, title]) => {
        const master = rule(type, title);
        const formats = el('div', { class: 'switch-grid' }, settings.personal_formats.filter((f) => f.type === type)
            .map((f) => toggle(f.label, f.on, { 'data-format': f.code }, f.example)),
            type === 'email' ? rule('allow_unb_email', 'Liberar e-mail oficial @unb.br') : null);
        return el('fieldset', { class: 'rule-group', 'aria-label': title }, master, formats);
    });
    const options = el('div', { class: 'field-stack' }, groups);
    const fileFormats = el('fieldset', { class: 'rule-group', 'aria-label': 'Formatos verificados nos materiais' },
        el('strong', {}, 'Formatos verificados nos materiais'),
        el('div', { class: 'switch-grid' }, (settings.personal_formats || []).filter((f) => f.code !== 'phone_landline').map((f) => toggle(f.label, f.in_file, { 'data-file-format': f.code, 'aria-label': `${f.label} (em arquivos)` }, f.example))));
    const scanRow = rule('scan_files', 'Ler também o texto dentro dos materiais');
    const exceptions = el('textarea', { rows: 3, disabled: !canEdit, placeholder: 'Um por linha. Ex.: 23106.012345/2026-11', 'aria-label': 'Exceções que nunca são bloqueadas' }, rules.exceptions.join('\n'));
    const syncPersonal = () => {
        const masterOn = filter.querySelector('input').checked;
        for (const box of [scanRow, fileFormats, options]) {
            for (const input of box.querySelectorAll('input, textarea')) input.disabled = !canEdit || !masterOn;
            box.style.opacity = masterOn ? '' : '0.55';
        }
        exceptions.disabled = !canEdit || !masterOn;
    };
    syncPersonal();
    filter.querySelector('input').addEventListener('change', syncPersonal);
    const sync = () => {
        const on = filter.querySelector('input').checked;
        for (const group of groups) {
            const [master, ...rest] = group.querySelectorAll('input');
            master.disabled = !canEdit || !on;
            for (const input of rest) input.disabled = !canEdit || !on || !master.checked;
        }
    };
    options.addEventListener('change', sync);
    filter.addEventListener('change', sync);
    sync();
    return el('form', { class: 'panel field-stack', onsubmit: async (event) => {
        event.preventDefault();
        const body = {
            kinds: Object.fromEntries(switches.map((input) => [input.dataset.kind, input.checked])),
            review_hours: Number(amount.value) * Number(unit.value),
            max_pending_per_kind: Number(maxPending.value),
            blocked_terms: terms.value.split('\n').map((term) => term.trim()).filter(Boolean),
            hold_links: links.checked,
            expire_days: Number(expire.value),
            personal_data: {
                ...Object.fromEntries([...event.target.querySelectorAll('[data-rule]')].map((input) => [input.dataset.rule, input.checked])),
                // o telefone fixo é uma grafia na tela, mas uma chave própria na configuração
                landline: event.target.querySelector('[data-format="phone_landline"]').checked,
                formats: Object.fromEntries([...event.target.querySelectorAll('[data-format]')].filter((input) => input.dataset.format !== 'phone_landline').map((input) => [input.dataset.format, input.checked])),
                file_formats: [...event.target.querySelectorAll('[data-file-format]:checked')].map((input) => input.dataset.fileFormat),
                exceptions: exceptions.value.split('\n').map((line) => line.trim()).filter(Boolean),
            },
        };
        try {
            await call('/approvals/settings', { method: 'PUT', body: JSON.stringify(body) });
            notice('Regras de aprovação salvas.');
            void render();
        } catch (error) { notice(error.message, true); }
    } },
        el('h2', {}, 'O que precisa da sua aprovação'),
        el('p', { class: 'muted' }, 'Ligado: o envio espera na fila abaixo. Desligado: aparece no aplicativo na hora.'),
        el('div', { class: 'switch-grid' }, settings.kinds.map((item, index) => el('label', { class: 'switch' }, el('span', {}, item.label), switches[index]))),
        canEdit ? el('div', { class: 'toolbar' }, el('button', { type: 'button', onclick: () => all(true) }, 'Ligar para todos'), el('button', { type: 'button', onclick: () => all(false) }, 'Desligar para todos')) : null,
        el('h3', {}, 'Dados pessoais'),
        el('p', { class: 'muted' }, 'O envio com um destes dados é recusado na hora e não é guardado. Vale em todo lugar onde o aluno escreve: fórum, avaliações, materiais, achados e perdidos, grupos, guias, denúncias e chamados. Achados e perdidos têm ainda uma regra própria, sempre ligada. Nomes de pessoas não são reconhecidos.'),
        filter, scanRow,
        el('p', { class: 'muted' }, 'Por padrão, em PDF, DOCX, PPTX, XLSX e texto procura só CPF com pontuação ou rotulado e matrícula escrita depois da palavra. Fotos e PDFs escaneados não são lidos.'),
        fileFormats,
        options,
        el('label', { class: 'form-field' }, 'Exceções que nunca são bloqueadas', exceptions),
        el('h3', {}, 'Regras de análise'),
        el('div', { class: 'toolbar filters' }, el('label', {}, 'Tempo médio de análise', amount), el('label', {}, 'Unidade', unit), el('label', {}, 'Descartar envios parados (dias)', expire), el('label', {}, 'Máximo de envios pendentes por tipo', maxPending)),
        preview,
        el('label', { class: 'form-field' }, 'Palavras que sempre pedem aprovação', terms),
        el('label', { class: 'switch' }, el('span', {}, 'Segurar envios com links'), links),
        canEdit ? el('div', { class: 'toolbar end' }, el('button', { class: 'primary', type: 'submit' }, 'Salvar regras'))
            : el('p', { class: 'muted' }, 'Só quem tem permissão de configuração muda estas regras.'));
}

export async function approvalsView(render, { rules: spamRules = true } = {}) {
    const params = new URLSearchParams({ q: filters.q, order: filters.order, page: filters.page, page_size: 20 });
    if (filters.kind) params.set('kind', filters.kind);
    const [settings, queue] = await Promise.all([call('/approvals/settings'), call('/approvals?' + params)]);
    const last = lastPage(queue, filters.page);
    if (last) { filters.page = last; return approvalsView(render, { rules: spamRules }); }
    const selected = new Set();
    const decide = async (ids, action) => {
        if (!ids.length) { notice('Selecione pelo menos um envio.', true); return; }
        const approve = action === 'approve';
        const reason = await confirmation(
            `${approve ? 'Aprovar' : 'Recusar'} ${ids.length} envio(s)?`,
            approve ? 'O conteúdo passa a aparecer no aplicativo. O motivo é opcional.' : 'O conteúdo é apagado e nunca aparece. Não dá para desfazer. O motivo é opcional.',
            { reason: true, label: approve ? 'Aprovar' : 'Recusar' });
        if (reason === null) return;
        try {
            await call('/approvals', { method: 'POST', body: JSON.stringify({ action, ids, reason: reason || null }) });
            notice(approve ? 'Aprovado. Já está no aplicativo.' : 'Recusado e apagado.');
            void render();
        } catch (error) { notice(error.message, true); }
    };
    const total = Object.values(queue.counts).reduce((a, b) => a + b, 0);
    const chip = (kind, label, count) => el('button', { type: 'button', 'aria-pressed': String(filters.kind === kind), onclick: () => { Object.assign(filters, { kind, page: 1 }); void render(); } }, `${label} (${count})`);
    const search = el('input', { type: 'search', class: 'grow', value: filters.q, maxlength: 120, placeholder: 'Buscar no que foi enviado', 'aria-label': 'Buscar no que foi enviado' });
    const boxes = [];
    const card = (item) => {
        const box = el('input', { type: 'checkbox', 'aria-label': `Selecionar ${item.title}`, onchange: (event) => { if (event.target.checked) selected.add(item.id); else selected.delete(item.id); } });
        boxes.push([box, item.id]);
        return el('article', { class: 'panel submission' },
            el('div', { class: 'toolbar' }, box, el('span', { class: 'badge ok' }, item.kind_label), item.action === 'edit' ? el('span', { class: 'badge warn' }, 'Alteração do que já está no ar') : null, el('span', { class: 'muted grow' }, `Enviado em ${when(item.created_at)}`)),
            el('h3', {}, item.title),
            Object.keys(item.fields).length ? el('p', {}, Object.entries(item.fields).map(([key, value]) => el('span', { class: 'badge' }, `${key}: ${value}`))) : null,
            item.detail ? el('p', { class: 'pre clamp' }, item.detail) : null,
            item.detail && item.detail.length > 400 ? el('button', { type: 'button', class: 'ghost', onclick: (event) => { const text = event.target.previousElementSibling; const open = text.classList.toggle('open'); event.target.textContent = open ? 'Recolher' : 'Ler tudo'; } }, 'Ler tudo') : null,
            attachments({
                file: item.file && { ...item.file, url: `/approvals/${item.id}/file`, label: `${item.file.name} · ${bytes(item.file.size)}` },
                photos: item.photos,
                photoUrl: (position) => `/approvals/${item.id}/photos/${position}`,
            }),
            el('div', { class: 'toolbar end' },
                el('button', { type: 'button', class: 'danger', onclick: () => void decide([item.id], 'reject') }, 'Recusar'),
                el('button', { type: 'button', class: 'primary', onclick: () => void decide([item.id], 'approve') }, 'Aprovar')));
    };
    const pages = Math.max(1, Math.ceil(queue.total / queue.page_size));
    const list = el('section', { class: 'field-stack' },
        el('h2', {}, 'Fila de análise'),
        el('div', { class: 'tabs' }, chip('', 'Tudo', total), settings.kinds.map((item) => chip(item.kind, item.label, queue.counts[item.kind] || 0))),
        el('form', { class: 'toolbar filters', onsubmit: (event) => { event.preventDefault(); Object.assign(filters, { q: search.value.trim(), page: 1 }); void render(); } },
            search,
            el('select', { 'aria-label': 'Ordenação da fila', onchange: (event) => { Object.assign(filters, { order: event.target.value, page: 1 }); void render(); } },
                [['oldest', 'Mais antigos primeiro'], ['newest', 'Mais recentes primeiro']].map(([value, label]) => el('option', { value, selected: filters.order === value }, label))),
            el('button', { type: 'submit' }, 'Buscar')),
        queue.items.length ? el('div', { class: 'toolbar' },
            el('button', { type: 'button', onclick: () => { const check = boxes.some(([box]) => !box.checked); for (const [box, id] of boxes) { box.checked = check; if (check) selected.add(id); else selected.delete(id); } } }, 'Selecionar a página'),
            el('button', { type: 'button', class: 'primary', onclick: () => void decide([...selected], 'approve') }, 'Aprovar selecionados'),
            el('button', { type: 'button', class: 'danger', onclick: () => void decide([...selected], 'reject') }, 'Recusar selecionados')) : null,
        queue.items.length ? queue.items.map(card) : el('p', { class: 'panel muted', role: 'status' }, 'Nada esperando análise.'),
        el('div', { class: 'pager' },
            el('button', { disabled: filters.page <= 1, onclick: () => { filters.page--; void render(); } }, 'Anterior'),
            el('span', { class: 'muted' }, `Página ${filters.page} de ${pages}`),
            el('button', { disabled: filters.page >= pages, onclick: () => { filters.page++; void render(); } }, 'Próxima')));
    const rules = settingsPanel(settings, render);
    const spamBlock = spamRules ? el('div', { class: 'grid' }, el('h2', {}, 'Spam e limites da comunidade'), await rulesPanel(render)) : null;
    return [
        pageHeader('Aprovação de envios', 'Confira o que os alunos enviaram antes de aparecer no aplicativo.', el('button', { onclick: () => void render() }, 'Atualizar')),
        sectionNav([['Fila', list], ['Regras', rules], ...(spamBlock ? [['Spam e limites', spamBlock]] : [])]),
        list,
        rules,
        spamBlock,
    ].filter(Boolean);
}
