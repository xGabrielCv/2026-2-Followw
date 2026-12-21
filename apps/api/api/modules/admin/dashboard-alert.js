import { currentSemester, datesEditor } from './dashboard-calendar.js';
import { call, confirmation, el, notice, when } from './dashboard-core.js';
import { day } from './dashboard-ui.js';

export function alertPanel(info, refresh, calendar) {
  if (!info) return null;
  const cfg = info.config;
  const titleInput = el("input", { type:"text", value:cfg.title, maxlength:120, required:true });
  const messageInput = el("textarea", { rows:3, maxlength:600, required:true }, cfg.message);
  const presetSelect = el("select", { "aria-label":"Modelo de aviso" }, [
    ["custom", "Personalizado (Disparo manual)"],
    ["mid_semester", "50% do semestre"],
    ["last_day", "Último dia do semestre"],
    ["post_semester", "Semestre encerrado / recesso (anterior)"],
    ["first_day", "Primeiro dia (semestre anterior)"],
  ].map(([value, label]) => el("option", { value, selected: cfg.preset === value }, label)));
  presetSelect.addEventListener("change", () => {
    const preset = info.presets?.[presetSelect.value];
    if (!preset) return;
    titleInput.value = preset.title;
    messageInput.value = preset.message;
  });
  const enabledInput = el("input", { type:"checkbox", checked: cfg.enabled });
  const alwaysOnInput = el("input", { type:"checkbox", checked: cfg.always_on });
  const targetSemesterSelect = el("select", { "aria-label":"Semestre dos docentes (teste e disparo manual)" }, [
    ["auto", "Automático (atual; se vazio ou encerrado, semestre anterior)"],
    ["current", "Somente semestre atual"],
    ["previous", "Sempre último semestre regular encerrado"],
  ].map(([value, label]) => el("option", { value, selected: (cfg.target_semester || "auto") === value }, label)));
  const midEnabledInput = el("input", { type:"checkbox", checked: cfg.mid_semester_enabled });
  const midEveryNInput = el("input", { type:"number", min:1, max:20, step:1, value: cfg.mid_semester_every_n ?? 3, required:true });
  const midTitleInput = el("input", { type:"text", value: cfg.mid_semester_title, maxlength:120, required:true });
  const midMessageInput = el("textarea", { rows:2, maxlength:600, required:true }, cfg.mid_semester_message);
  const lastDayEnabledInput = el("input", { type:"checkbox", checked: cfg.last_day_enabled ?? true });
  const lastDayTitleInput = el("input", { type:"text", value: cfg.last_day_title || "Último dia do semestre: avalie seus professores", maxlength:120, required:true });
  const lastDayMessageInput = el("textarea", { rows:2, maxlength:600, required:true }, cfg.last_day_message || "Último dia letivo do semestre! Avalie seus professores e compartilhe as estatísticas das suas turmas anonimamente.");
  const postSemesterEnabledInput = el("input", { type:"checkbox", checked: cfg.post_semester_enabled ?? true });
  const postSemesterTitleInput = el("input", { type:"text", value: cfg.post_semester_title || "Semestre encerrado: avalie seus professores", maxlength:120, required:true });
  const postSemesterMessageInput = el("textarea", { rows:2, maxlength:600, required:true }, cfg.post_semester_message || "As aulas do último semestre terminaram! Avalie seus professores de forma anônima e ajude os próximos estudantes.");
  const firstDayEnabledInput = el("input", { type:"checkbox", checked: cfg.first_day_enabled ?? true });
  const firstDayTitleInput = el("input", { type:"text", value: cfg.first_day_title || "Avalie seus professores do semestre anterior", maxlength:120, required:true });
  const firstDayMessageInput = el("textarea", { rows:2, maxlength:600, required:true }, cfg.first_day_message || "Novo semestre começando! Aproveite para avaliar seus professores do semestre anterior e ajudar os colegas.");
  const readPayload = () => ({
    enabled: enabledInput.checked,
    always_on: alwaysOnInput.checked,
    target_semester: targetSemesterSelect.value,
    preset: presetSelect.value,
    title: titleInput.value.trim(),
    message: messageInput.value.trim(),
    mid_semester_enabled: midEnabledInput.checked,
    mid_semester_every_n: Number(midEveryNInput.value),
    mid_semester_title: midTitleInput.value.trim(),
    mid_semester_message: midMessageInput.value.trim(),
    last_day_enabled: lastDayEnabledInput.checked,
    last_day_title: lastDayTitleInput.value.trim(),
    last_day_message: lastDayMessageInput.value.trim(),
    post_semester_enabled: postSemesterEnabledInput.checked,
    post_semester_title: postSemesterTitleInput.value.trim(),
    post_semester_message: postSemesterMessageInput.value.trim(),
    first_day_enabled: firstDayEnabledInput.checked,
    first_day_title: firstDayTitleInput.value.trim(),
    first_day_message: firstDayMessageInput.value.trim(),
    trigger_id: cfg.trigger_id,
    triggered_at: cfg.triggered_at,
  });
  const version = (title, explanation, ...fields) => el("details", { class:"alert-version" },
    el("summary", {}, title), el("p", { class:"muted" }, explanation), ...fields);
  const form = el("form", { class:"panel alert-settings", onsubmit:(event) => event.preventDefault() },
    el("h3", {}, "Lembretes de avaliações e compartilhamento"),
    el("p", { class:"muted" }, "Convide estudantes a avaliar docentes e, se quiserem, compartilhar índices das turmas. A participação é opcional. Nenhuma avaliação ou estatística é enviada automaticamente."),
    currentSemester(calendar, info.progress_percent) || el("div", { class:"alert-status" },
      el("strong", {}, `Semestre: ${info.current_semester}`),
      el("span", {}, info.progress_percent != null ? `${info.progress_percent}% do período de aulas` : "Fora do período de aulas")),
    info.last_ended_semester ? el("p", { class:"muted" }, `Último semestre regular encerrado detectado: ${info.last_ended_semester}.`) : null,
    el("p", { class:"muted" }, cfg.triggered_at ? `Última campanha enviada: ${when(cfg.triggered_at)}` : "Nenhuma campanha manual enviada ainda."),
    el("div", { class:"grid g2" },
      el("label", { class:"switch" }, el("span", {}, "Ativar lembretes"), enabledInput),
      el("label", { class:"switch" }, el("span", {}, "Forçar exibição para teste"), alwaysOnInput)),
    el("label", { class:"form-field" }, "Semestre dos docentes (teste e disparo manual)", targetSemesterSelect),
    el("p", { class:"muted" }, "Desativar lembretes interrompe os convites, inclusive o modo de teste. Ativo, o teste permite abrir sem avaliações pendentes. No modo automático, quando o semestre atual não tem turmas ou já encerrou (recesso ou verão), o pop-up usa os docentes do último semestre regular encerrado. Fechar vale para esta sessão; ‘Não mostrar novamente’ vale para a versão ou campanha neste aparelho."),
    datesEditor(calendar, refresh),
    el("h4", {}, "Lembretes automáticos"),
    el("p", { class:"muted" }, "Usam as datas publicadas do semestre, sem precisar trocar o ano. Só aparecem para estudantes autenticados com avaliações pendentes. Prioridade: primeiro dia, último dia, campanha manual, pós-semestre/recesso e metade do semestre."),
    version("Metade do semestre", "A partir de 50% do período de aulas, na primeira abertura e depois a cada N novas sessões do navegador.",
      el("label", { class:"switch" }, el("span", {}, "Ativar aviso aos 50%+ do semestre"), midEnabledInput),
      el("div", { class:"grid g2" },
        el("label", { class:"form-field" }, "Intervalo entre exibições (sessões)", midEveryNInput),
        el("label", { class:"form-field" }, "Título", midTitleInput)),
      el("label", { class:"form-field" }, "Mensagem", midMessageInput)),
    version("Último dia de aulas", "Convida a avaliar os docentes das turmas atuais no último dia letivo publicado.",
      el("label", { class:"switch" }, el("span", {}, "Ativar no último dia do semestre"), lastDayEnabledInput),
      el("label", { class:"form-field" }, "Título", lastDayTitleInput),
      el("label", { class:"form-field" }, "Mensagem", lastDayMessageInput)),
    version("Pós-semestre e recesso", "Entre o fim das aulas de um semestre regular e o início do próximo (incluindo férias e verão .4), convida a avaliar os docentes do último semestre regular encerrado.",
      el("label", { class:"switch" }, el("span", {}, "Ativar após o fim do semestre (recesso)"), postSemesterEnabledInput),
      el("label", { class:"form-field" }, "Título", postSemesterTitleInput),
      el("label", { class:"form-field" }, "Mensagem", postSemesterMessageInput)),
    version("Primeiro dia de aulas", "Convida a avaliar docentes do semestre regular anterior no primeiro dia letivo do novo semestre. Usa o histórico lido pelo navegador, sem guardar turmas pessoais no servidor.",
      el("label", { class:"switch" }, el("span", {}, "Ativar no primeiro dia do semestre"), firstDayEnabledInput),
      el("label", { class:"form-field" }, "Título", firstDayTitleInput),
      el("label", { class:"form-field" }, "Mensagem", firstDayMessageInput)),
    el("h4", {}, "Campanha manual"),
    el("p", { class:"muted" }, "Salvar altera os textos e regras. Disparar cria uma nova campanha para a próxima abertura dos estudantes elegíveis; não envia notificações e não reabre uma sessão que já fechou o aviso."),
    el("div", { class:"grid g2" },
      el("label", {}, "Modelo rápido (disparo manual)", presetSelect),
      el("label", { class:"form-field" }, "Título da campanha", titleInput)),
    el("label", { class:"form-field" }, "Mensagem da campanha", messageInput),
    el("div", { class:"toolbar" },
      el("button", { class:"primary", type:"button", onclick:async () => {
        if (!form.reportValidity()) return;
        try {
          await call("/alert", { method:"PUT", body:JSON.stringify(readPayload()) });
          notice("Configuração do aviso salva.");
          void refresh();
        } catch (error) { notice(error.message, true); }
      } }, "Salvar configuração"),
      el("button", { type:"button", onclick:async () => {
        if (!form.reportValidity()) return;
        if (!await confirmation("Disparar aviso agora?", "Gera uma nova campanha: mesmo quem clicou em 'Não mostrar novamente' verá este aviso (a menos que já tenha avaliado todos os professores do semestre atual).")) return;
        try {
          await call("/alert", { method:"PUT", body:JSON.stringify(readPayload()) });
          await call("/alert/trigger", { method:"POST", body:JSON.stringify({ title: titleInput.value.trim(), message: messageInput.value.trim() }) });
          notice("Nova campanha disponível na próxima abertura dos estudantes elegíveis.");
          void refresh();
        } catch (error) { notice(error.message, true); }
      } }, "Disparar campanha")));
  return form;
}

/** Dia em que o semestre atual chega à porcentagem escolhida. */
function reachDay(calendar, percent) {
  const semester = calendar?.semesters?.find((item) => item.current);
  if (!semester) return null;
  const start = Date.parse(semester.start);
  const total = (Date.parse(semester.end) - start) / 86400000 + 1;
  const reach = new Date(start + (Math.ceil(total * percent / 100) - 1) * 86400000).toISOString();
  return el("span", {}, `Chega a ${percent}% em ${day(reach)}`);
}

export function sharingPolicyPanel(info, refresh, calendar) {
  if (!info) return null;
  const cfg = info.config;
  const percentInput = el("input", { type:"number", min:50, max:100, step:1, value: cfg.semester_percent ?? 98, required:true });
  const daysInput = el("input", { type:"number", min:30, max:365, step:1, value: cfg.interval_days ?? 180, required:true });
  const form = el("form", { class:"panel alert-settings", onsubmit:(event) => event.preventDefault() },
    el("h3", {}, "Compartilhamento automático dos índices de turmas"),
    el("p", { class:"muted" }, "Controla quando o navegador de estudantes que ativaram o compartilhamento reenvia automaticamente as estatísticas anônimas. O servidor nunca guarda quem compartilhou e ignora turmas já salvas."),
    el("div", { class:"alert-status" },
      el("strong", {}, `Semestre: ${info.current_semester}`),
      el("span", {}, info.progress_percent != null ? `${info.progress_percent}% do período de aulas` : "Progresso indisponível sem calendário"),
      reachDay(calendar, cfg.semester_percent ?? 98),
      el("span", { class:"muted" }, cfg.triggered_at ? `Último disparo global: ${when(cfg.triggered_at)}` : "Nenhum disparo global manual")),
    el("div", { class:"grid g2" },
      el("label", { class:"form-field" }, "Porcentagem de conclusão do semestre (50–100%)", percentInput),
      el("label", { class:"form-field" }, "Intervalo periódico de segurança (30–365 dias)", daysInput)),
    el("p", { class:"muted" }, "Além da porcentagem configurada, o app também detecta automaticamente qualquer semestre encerrado que o estudante não sincronizou (mesmo se não abriu o app no fim do semestre) e aplica o intervalo periódico como garantia extra."),
    el("div", { class:"toolbar" },
      el("button", { class:"primary", type:"button", onclick:async () => {
        if (!form.reportValidity()) return;
        try {
          await call("/sharing-policy", {
            method:"PUT",
            body:JSON.stringify({
              semester_percent: Number(percentInput.value),
              interval_days: Number(daysInput.value),
            }),
          });
          notice("Política de compartilhamento salva.");
          void refresh();
        } catch (error) { notice(error.message, true); }
      } }, "Salvar política"),
      el("button", { type:"button", onclick:async () => {
        if (!await confirmation("Disparar compartilhamento global agora?", "Todos os estudantes com compartilhamento ativado reenviarão as estatísticas pendentes na próxima abertura do app. Turmas já salvas são descartadas sem custo extra e sem identificar o aluno.")) return;
        try {
          await call("/sharing-policy/trigger", { method:"POST" });
          notice("Disparo global agendado para a próxima abertura dos estudantes com compartilhamento ativo.");
          void refresh();
        } catch (error) { notice(error.message, true); }
      } }, "Disparar compartilhamento global agora")));
  return form;
}
