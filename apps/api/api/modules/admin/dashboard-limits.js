import { call, confirmation, el, notice } from './dashboard-core.js';

import { bytes, pageHeader } from './dashboard-ui.js';

const fields = [
    ['lost_storage_gb', 'Espaço global das fotos de achados e perdidos (GB)', 500],
    ['lost_archive_days', 'Dias sem atualização para arquivar (0 usa 3 meses)', 365, 0],
    ['lost_expiry_days', 'Dias desde a publicação para excluir (0 usa 6 meses)', 365, 0],
    ['lost_photos', 'Fotos por aviso de achados e perdidos (0 desativa)', 4, 0],
    ['lost_total_mb', 'MB no total das fotos de cada aviso', 20],
    ['materials_file_mb', 'MB por arquivo', 20],
    ['materials_per_subject', 'Arquivos por matéria', 30],
    ['materials_subject_mb', 'MB por matéria', 30],
    ['materials_total_gb', 'Espaço global máximo do projeto (GB · interno)', 500],
    ['forum_replies', 'Respostas por conversa', 500],
    ['upload_attempts_per_day', 'Autorizações de envio por matéria, navegador e dia', 10],
    ['tutorials_pending', 'Guias aguardando moderação', 60],
    ['requests_open_days', 'Dias até um pedido de material vencer', 180, 30],
    ['ticket_reopen_days', 'Dias para o aluno reabrir um chamado encerrado', 90, 7],
    ['network_quota_multiplier', 'Folga para muitos alunos na mesma rede (multiplica os limites de envio por hora)', 20],
];

export async function limitsView(render) {
    const [values, overview, photos] = await Promise.all([call('/limits'), call('/overview'),call('/limits/notice-photos')]);
    const photoCap=values.lost_storage_gb*1024**3;
    const amount=el('input',{type:'number',min:1,max:Math.min(1000,photos.photos),value:1,required:true});
    const cleanup=async(event)=>{
        event.preventDefault();
        const form=event.currentTarget;
        const count=Number(amount.value);
        if(!await confirmation('Excluir as fotos mais antigas?', 'Quantidade solicitada: '+count+'. Os avisos continuam públicos. Essa operação não pode ser desfeita.'))return;
        const submit=form.querySelector('button');
        submit.disabled=true;
        try{
            const result=await call('/limits/notice-photos/cleanup',{method:'POST',body:JSON.stringify({count})});
            notice('Fotos excluídas: '+result.removed+'.');void render();
        }catch(error){notice(error.message,true);submit.disabled=false;}
    };
    const capBytes = values.materials_total_gb * 1024 ** 3;
    const usedBytes = overview.materials_bytes || 0;
    const pct = Math.min(100, (usedBytes / Math.max(capBytes, 1)) * 100);
    const groups = [['Achados e perdidos', 'lost_'], ['Materiais', 'materials_'], ['Conversas, envios e guias', ''], ['Prazos', 'prazo']];
    const groupOf = (key) => (key.endsWith('_days') && !key.startsWith('lost_') ? 'prazo' : groups.find(([, prefix]) => prefix && key.startsWith(prefix))?.[1] ?? '');
    const grouped = groups.map(([title, prefix]) => [title, fields.filter(([key]) => groupOf(key) === prefix)]);
    return [pageHeader('Limites da comunidade', 'Valem para novos envios. Diminuir o espaço de fotos pode apagar as mais antigas na hora. Os tetos de segurança não mudam aqui.'),
        el('div',{class:'panel'},
          el('strong',{},'Fotos de achados e perdidos'),
          el('p',{},photos.photos+' fotos · '+bytes(photos.used_bytes)+' de '+values.lost_storage_gb+' GB'),
          el('div',{class:'meter'},el('span',{widthPercent:100*photos.used_bytes/photoCap})),
          el('p',{class:'muted'},'Espaço independente dos materiais. Ao atingir o limite, o sistema remove as fotos dos avisos mais antigos e preserva os registros. Consulte as imagens em Dados → Achados e perdidos.'),
          photos.photos?el('form',{class:'toolbar',onsubmit:cleanup},el('label',{},'Quantidade de fotos a excluir',amount),el('button',{type:'submit',class:'danger'},'Excluir fotos mais antigas')):null),
        el('div', { class: 'panel' },
            el('div', { class: 'toolbar' },
                el('strong', { class: 'grow' }, 'Armazenamento global de materiais (visível só no admin)'),
                el('span', { class: 'muted' }, `${bytes(usedBytes)} de ${values.materials_total_gb} GB (${pct.toFixed(1)}%)`)),
            el('div', { class: 'meter' }, el('span', { widthPercent: pct.toFixed(1) })),
            el('p', { class: 'muted' },
                `Varredura ativa: ${(overview.scanner_engines || ['yara-x', 'pdf-inspector', 'office-ole', 'image-reencode']).join(', ')}` +
                (overview.clamav_enabled ? ' + ClamAV' : ' (ClamAV opcional via CLAMAV_HOST)') +
                ` · Envios recusados pela segurança: ${overview.material_rejections_count || 0}.`)),
        el('form', { class: 'panel', onsubmit: async (event) => {
            event.preventDefault();
            const form = event.currentTarget;
            const changes = Object.fromEntries([...new FormData(form)].map(([key, value]) => [key, Number(value)]));
            const retention=changes.lost_archive_days!==values.lost_archive_days || changes.lost_expiry_days!==values.lost_expiry_days;
            const accepted = await confirmation('Atualizar limites?', (retention?'Os prazos serão recalculados também para avisos existentes. Avisos vencidos e suas fotos serão excluídos imediatamente. Se a exclusão ocorrer primeiro, o aviso não passará pelo arquivo. ':'')+(changes.lost_storage_gb*1024**3 < photos.used_bytes ? 'Atenção! As fotos mais antigas serão excluídas definitivamente até caberem no novo limite. ' : '') + fields.map(([key, label]) => `${label}: ${changes[key]}`).join(' · '));
            if (!accepted) return;
            const submit = form.querySelector('[type="submit"]');
            if (submit) submit.disabled = true;
            try { await call('/limits', { method: 'PUT', body: JSON.stringify(changes) }); notice('Limites atualizados e registrados na auditoria.'); void render(); }
            catch (error) { notice(error.message, true); if (submit) submit.disabled = false; }
        } }, grouped.map(([title, list]) => el('fieldset', { class: 'field-group' }, el('h3', {}, title),
            el('div', { class: 'grid g2' }, list.map(([key, label, maximum, minimum = 1]) => el('label', {}, label,
                el('input', { name: key, type: 'number', min: minimum, max: maximum, step: 1, required: true, value: values[key] }),
                el('small', { class: 'muted' }, `Entre ${minimum} e ${maximum}`)))))),
            el('p', { class: 'muted' }, 'O limite de arquivos é por matéria (no máximo 30 arquivos / 30 MB), nunca por estudante. O teto global do projeto em GB protege o disco do servidor e não aparece ao usuário final.'),
            el('button', { type: 'submit', class: 'primary' }, 'Salvar limites'))];
}
