export const TICKET_CATEGORIES = [
    'bug',
    'help',
    'suggestion',
    'praise',
    'complaint',
    'review_question',
    'material_problem',
    'group_problem',
    'lost_item_problem',
    'moderation_review',
    'personal_data_error',
    'other'
] as const;
export type TicketCategory = (typeof TICKET_CATEGORIES)[number];

export const TICKET_CATEGORY_LABELS: Record<TicketCategory, string> = {
    bug: 'Problema no app',
    help: 'Preciso de ajuda',
    suggestion: 'Sugestão',
    praise: 'Elogio',
    complaint: 'Reclamação',
    review_question: 'Questionar uma avaliação',
    material_problem: 'Problema em material',
    lost_item_problem: 'Problema com Achados e perdidos',
    group_problem: 'Problema em grupo ou dúvida',
    moderation_review: 'Revisão de moderação',
    personal_data_error: 'Dado pessoal identificado por engano',
    other: 'Outro assunto'
};

export const TICKET_STATUS_LABELS = {
    open: 'Aberto',
    in_review: 'Em análise',
    waiting_student: 'Aguardando você',
    answered: 'Respondido',
    resolved: 'Resolvido',
    closed: 'Encerrado'
} as const;
export type TicketStatus = keyof typeof TICKET_STATUS_LABELS;

/** Chamados que ainda esperam alguma ação do aluno ou do atendimento. */
export const OPEN_STATUSES: readonly TicketStatus[] = [
    'open',
    'in_review',
    'waiting_student',
    'answered'
];
