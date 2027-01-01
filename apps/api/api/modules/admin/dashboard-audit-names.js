// Nomes em português do que a auditoria guarda com código: opções de configuração e tipos de alvo.
// Um teste confere se toda opção gravada por inteiro na auditoria tem nome aqui.
const OPTIONS = {
    enabled: 'ligado', mode: 'modo', title: 'título', message: 'mensagem', semester: 'semestre', hours: 'horas', hour: 'por hora', day: 'por dia',
    // Início do app
    anonymous_page: 'Página inicial sem conta', logged_page: 'Página inicial com conta', ui_scale_auto: 'Tamanho da tela no automático',
    ui_scale_mobile: 'Tamanho da tela no celular', ui_scale_desktop: 'Tamanho da tela no computador', dpo_preliminar_padrao: 'Prévia do Anuário por padrão',
    home_summer_countdown: 'Contagem do verão na Início', home_hidden: 'Escondido na Início', community_campus: 'Campus com que a Comunidade abre', wrapped_period: 'Período do Wrapped', wrapped_opens: 'Wrapped abre em', wrapped_closes: 'Wrapped fecha em',
    // Limites
    lost_storage_gb: 'Espaço dos achados (GB)', lost_archive_days: 'Dias até arquivar achados', lost_expiry_days: 'Dias até apagar achados', lost_photos: 'Fotos por achado',
    lost_total_mb: 'MB por achado', materials_file_mb: 'MB por arquivo de material', materials_per_subject: 'Arquivos por matéria', materials_subject_mb: 'MB por matéria',
    materials_total_gb: 'Espaço dos materiais (GB)', forum_replies: 'Respostas por conversa', upload_attempts_per_day: 'Tentativas de envio por dia',
    tutorials_pending: 'Guias esperando análise', requests_open_days: 'Dias de um pedido aberto', ticket_reopen_days: 'Dias para reabrir chamado',
    network_quota_multiplier: 'Folga da cota por rede', overrides: 'Limites próprios', burst_per_minute: 'Envios por minuto',
    // Notificações do dono
    topics: 'Canais', events: 'Avisos', topic: 'canal', cooldown_minutes: 'minutos entre iguais', quiet_enabled: 'Horário de silêncio', quiet_start: 'Silêncio começa',
    quiet_end: 'Silêncio termina', hourly_cap: 'Avisos por hora', report_time: 'Hora do resumo', confirm_minutes: 'Minutos até confirmar uma falha',
    reminder_hours: 'Horas até lembrar de novo', identical_hours: 'Horas sem repetir aviso igual', daily_cap: 'Avisos por dia', urgent_hourly_cap: 'Urgentes por hora',
    burst_limit: 'Avisos juntos até resumir', pause_keeps_urgent: 'Pausa mantém os urgentes', memory_limit: 'Memória alta (%)', disk_tight: 'Disco enchendo (%)',
    disk_full: 'Disco cheio (%)', backup_days: 'Dias sem backup',
    urgente: 'Urgente', avisos: 'Avisos', relatorios: 'Relatórios',
    site_fora: 'O site saiu do ar', banco_fora: 'O banco de dados parou', disco_cheio: 'O espaço do servidor está quase no fim',
    memoria_alta: 'O servidor está sem memória sobrando', muitos_acessos: 'Muitos acessos suspeitos', disco_enchendo: 'O espaço do servidor está acabando',
    deploy_ok: 'Atualização publicada', deploy_falhou: 'A atualização deu errado', deploy_voltou: 'O site voltou para a versão anterior',
    versao_nova: 'Tem versão nova esperando', backup_ok: 'Backup feito', backup_falhou: 'O backup falhou', backup_atrasado: 'Faz dias que não há backup',
    link_quebrado: 'Um link do app parou de abrir', relatorio_diario: 'Relatório do dia', relatorio_semanal: 'Relatório da semana', teste: 'Mensagem de teste',
    // Recap mensal
    days_before: 'Dias antes do fim do mês', days_after: 'Dias depois do fim do mês', periods: 'Janelas próprias', opens: 'abre', closes: 'fecha', month: 'mês',
    blocked: 'Bloqueios', starts: 'começa', ends: 'termina', skip_months: 'Meses sem recap', follow_calendar: 'Segue o calendário da UnB', include_summer: 'Inclui o verão',
    semester_end: 'Recap no fim do semestre', semester_ends: 'Fins de semestre', history: 'Meses anteriores', history_months: 'Quantos meses anteriores',
    home_card: 'Cartão na Início', card_hours: 'Cartão de horas', card_subjects: 'Cartão de matérias', card_rhythm: 'Cartão de ritmo', card_attendance: 'Cartão de presença',
    card_summary: 'Cartão de resumo', allow_share: 'Permite compartilhar', subjects_limit: 'Matérias mostradas', min_days: 'Mínimo de dias', min_lessons: 'Mínimo de aulas',
    // Deploy
    repo: 'Repositório', branch: 'Ramo', interval_minutes: 'Minutos entre leituras', warn_after_days: 'Dias até avisar do atraso', commits_shown: 'Commits mostrados',
    show_files: 'Mostra os arquivos',
    // Sincronização
    scheduler_enabled: 'Atualização automática', catalog_enabled: 'Catálogo', catalog_times: 'Horários do catálogo', old_curricula_enabled: 'Matrizes antigas',
    old_curricula_interval_days: 'Dias entre leituras das matrizes', equivalences_enabled: 'Equivalências', equivalences_time: 'Hora das equivalências',
    equivalences_cycle_days: 'Dias para reler as equivalências', restaurant_enabled: 'Cardápio do RU', restaurant_time: 'Hora do cardápio', transport_enabled: 'Transporte',
    transport_time: 'Hora do transporte', tamburetei_enabled: 'Tamburetei', tamburetei_time: 'Hora do Tamburetei', dpo_enabled: 'Anuário do DPO', dpo_time: 'Hora do DPO',
    cebraspe_enabled: 'Cebraspe', cebraspe_time: 'Hora do Cebraspe', timeout_seconds: 'Segundos até desistir', backoff_minutes: 'Minutos até tentar de novo',
    max_backoff_hours: 'Espera máxima (horas)', manual_cooldown_seconds: 'Segundos entre pedidos manuais', startup_max_age_hours: 'Horas até reler ao ligar',
    history_limit: 'Linhas do histórico',
    // Vínculos
    allow_switch: 'Permite trocar de vínculo', auto_single: 'Entra direto com um só vínculo', hide_unsupported: 'Esconde vínculos sem suporte', hide_inactive: 'Esconde vínculos inativos',
    remember_days: 'Dias lembrando a escolha',
    // Restaurante universitário
    times: 'Horários', start: 'começa', end: 'termina', breakfast: 'café da manhã', lunch: 'almoço', dinner: 'jantar', group_2: 'Preço no Grupo 2 (centavos)',
    group_4: 'Preço no Grupo 4 (centavos)', low_balance: 'Aviso de saldo baixo', campuses: 'Dias de cada campus', campus: 'campus', weekdays: 'segunda a sexta',
    saturday: 'sábado', sunday: 'domingo', closures: 'Fechamentos',
    // Monitor de vagas
    registrations_open: 'Cadastro aberto', require_login: 'Exige conta', collection_paused: 'Leitura pausada', sending_paused: 'Envio pausado', auto_semester: 'Semestre automático',
    auto_dates: 'Datas automáticas', starts_at: 'Começa em', ends_at: 'Termina em', read_from_hour: 'Lê a partir das', read_until_hour: 'Lê até as', workers: 'Leituras ao mesmo tempo',
    request_gap_ms: 'Pausa entre pedidos (ms)', confirm_seconds: 'Segundos até confirmar a vaga', max_targets: 'Turmas acompanhadas', max_boxes: 'Aparelhos cadastrados',
    silence_minutes: 'Minutos entre avisos da turma', notice_ttl_minutes: 'Validade do aviso (minutos)', max_attempts: 'Tentativas de envio', notice_title: 'Título do aviso',
    notice_body: 'Texto do aviso', closed_message: 'Texto fora do período', popup_title: 'Título do convite', popup_text: 'Texto do convite', announce_auto: 'Convite automático',
    announce_starts_at: 'Convite começa em', announce_ends_at: 'Convite termina em', generation: 'Rodada', test_mode: 'Modo de teste',
    // Avisos de atualização e lembretes
    offer: 'Oferta de turmas', calendar: 'Calendário', group: 'Grupo novo', material: 'Material novo', internship: 'Estágio novo', guide: 'Guia novo',
    remind_review: 'Lembrete de avaliar', remind_group: 'Lembrete de grupo', remind_material: 'Lembrete de material', remind_backup: 'Lembrete de backup',
    remind_share: 'Lembrete de compartilhar', chance: 'chance (%)', integralization_notice: 'Aviso de integralização', introduction: 'introdução',
    semester_end_title: 'título do fim do semestre', semester_end_message: 'texto do fim do semestre', rounding_message: 'texto do arredondamento',
    curriculum_message: 'texto da matriz', reminder_interval_days: 'Dias entre lembretes', novelty_days: 'Dias como novidade', priority: 'Ordem dos avisos',
    // Lembrete do semestre e compartilhamento
    always_on: 'Sempre ligado', target_semester: 'Semestre do lembrete', preset: 'Modelo', mid_semester_enabled: 'Aviso no meio do semestre',
    mid_semester_every_n: 'Aberturas entre avisos', mid_semester_title: 'Título do meio do semestre', mid_semester_message: 'Texto do meio do semestre',
    last_day_enabled: 'Aviso no último dia', last_day_title: 'Título do último dia', last_day_message: 'Texto do último dia', post_semester_enabled: 'Aviso depois do semestre',
    post_semester_title: 'Título depois do semestre', post_semester_message: 'Texto depois do semestre', first_day_enabled: 'Aviso no primeiro dia',
    first_day_title: 'Título do primeiro dia', first_day_message: 'Texto do primeiro dia', semester_percent: 'Porcentagem do semestre', interval_days: 'Dias entre convites',
    // Spam e comunidade
    hub: 'Central', strong_reports: 'Denúncias para prioridade', spam: 'Spam', hold_score: 'pontos para segurar', block_score: 'pontos para barrar', max_links: 'links por texto',
    flag_shorteners: 'marca encurtadores', flag_commercial: 'marca propaganda', flag_repetition: 'marca repetição', flag_caps: 'marca caixa alta',
    blocked_domains: 'sites barrados', blocked_extensions: 'extensões barradas', flag_file_names: 'marca nomes de arquivo', duplicate_limit: 'cópias iguais',
    flood_threshold: 'envios em sequência',
    // Aprovação e dados pessoais
    kinds: 'O que espera aprovação', review_hours: 'Tempo médio de análise', max_pending_per_kind: 'Máximo de envios pendentes', blocked_terms: 'Palavras que pedem aprovação',
    expire_days: 'Descartar envios parados (dias)', personal_data: 'Dados pessoais', exceptions: 'exceções que nunca são bloqueadas',
    // Rede
    allow: 'Endereços sempre liberados', block: 'Endereços bloqueados', blocked_agents: 'Programas recusados', honeypot: 'Armadilhas', custom_paths: 'armadilhas suas (caminhos)', hits: 'tentativas até bloquear',
    window_minutes: 'janela (minutos)', ban_hours: 'bloqueio (horas)', flood: 'Excesso de pedidos', passwords: 'Senha errada repetida', amount: 'quantidade',
    // Outros aparelhos
    allow_admin: 'Painel em outros aparelhos', port: 'Porta', new_link: 'Endereço novo',
};
const VALUES = {
    on: 'ligado', off: 'desligado', test: 'em teste', auto: 'automático', custom: 'próprio', current: 'atual', previous: 'anterior',
    monthly: 'todo mês', dates: 'nas datas escolhidas', always: 'sempre', month: 'pelo mês', after_classes: 'depois das aulas', date: 'numa data',
    mark: 'só marca', hold: 'segura para análise', block: 'barra', incluir: 'incluir a prévia', fechados: 'só anos fechados',
    whatsnew: 'novidades', alert: 'lembrete do semestre', share: 'convite de compartilhar', event: 'aviso de atualização', reminder: 'lembrete',
    noticias: 'Últimas notícias', lembretes: 'Lembretes', ru: 'Cardápio do RU', semestre: 'Semestre', desempenho: 'Desempenho',
    meu: 'o do aluno', todos: 'todos', breakfast: 'café da manhã', lunch: 'almoço', dinner: 'jantar',
    first_day: 'primeiro dia', last_day: 'último dia', mid_semester: 'meio do semestre', post_semester: 'depois do semestre',
};
const TARGETS = {
    admin_account: 'Conta', admin_session: 'Sessão', banner: 'Aviso do topo', cache: 'Memória temporária', config: 'Configuração', demo: 'Demonstração', flag: 'Função', group: 'Grupo',
    material: 'Material', material_request: 'Pedido de material', menu: 'Cartões', notice: 'Achados e perdidos', origin: 'Site', post: 'Publicação', reply: 'Resposta',
    report: 'Denúncia', review: 'Avaliação', schedule: 'Agenda', statistics: 'Estatísticas', system: 'Sistema', text: 'Link', ticket: 'Chamado', tutorial: 'Guia',
};

export const TARGET_OPTIONS = Object.entries(TARGETS).sort(([, a], [, b]) => a.localeCompare(b, 'pt-BR'));
export const targetName = (code) => TARGETS[code] || code;
const translate = (value) => {
    if (Array.isArray(value)) return value.map(translate);
    if (value && typeof value === 'object') return Object.entries(value).map(([key, item]) => `${OPTIONS[key] || key} ${[optionValue([key], item)].flat().join(', ') || '—'}`).join(', ');
    return (typeof value === 'string' && VALUES[value]) || value;
};
/** Os códigos que as opções guardam viram texto; o que a pessoa digitou (títulos, sites) fica como está. */
export const optionValue = (path, value) => (/title|message|body|text|domains|repo|branch/.test(path.at(-1)) ? value : translate(value));
export const optionName = (path) => path.map((part) => OPTIONS[part] || part).join(' › ');
/** Campos que o servidor recusou, com o nome da tela e a explicação, quando ele manda uma. */
export const refusedFields = (detail) => [...new Set(detail.map(({ loc, msg }) => {
    const name = loc.slice(1).filter((part) => OPTIONS[part]).map((part) => OPTIONS[part]).join(' › ');
    const reason = msg && msg !== 'Entrada inválida.' ? msg.replace(/\.$/, '') : '';
    if (!name) return reason;
    return `${name[0].toUpperCase()}${name.slice(1)}${reason ? ` (${reason})` : ''}`;
}).filter(Boolean))];
