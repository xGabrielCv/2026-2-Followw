/** Contatos institucionais públicos (setores, nunca pessoas). Confirmar sempre no site oficial. */
export interface UnbContact {
    unit: string;
    description: string;
    emails: readonly string[];
    phones: readonly string[];
    /** página oficial de onde o contato foi tirado */
    source: string;
}

export const UNB_CONTACTS: readonly UnbContact[] = [
    {
        unit: 'UnB (atendimento geral)',
        description: 'Canal geral da universidade.',
        emails: ['contato@unb.br'],
        phones: ['(61) 3107-0000'],
        source: 'https://saa.unb.br/contato/'
    },
    {
        unit: 'SAA · Secretaria de Administração Acadêmica',
        description: 'Matrícula, registro, históricos e documentos acadêmicos.',
        emails: ['saaatendimento@unb.br'],
        phones: ['(61) 3107-0225'],
        source: 'https://saa.unb.br/contato/'
    },
    {
        unit: 'DAC · Decanato de Assuntos Comunitários',
        description: 'Assistência estudantil e vida comunitária.',
        emails: ['dac@unb.br'],
        phones: ['(61) 3107-2319'],
        source: 'https://noticias.unb.br/images/Telefones_unb/mprazer.pdf'
    },
    {
        unit: 'DDS · Diretoria de Desenvolvimento Social',
        description: 'Auxílios, moradia, alimentação e acolhimento.',
        emails: ['coad.dds@unb.br', 'coae.dds@unb.br', 'cogem.dds@unb.br'],
        phones: ['(61) 3107-2315', '(61) 3107-2316'],
        source: 'https://dds.dac.unb.br/contato/'
    },
    {
        unit: 'BCE · Biblioteca Central',
        description: 'Empréstimos, acervo e espaços de estudo.',
        emails: ['informacoes.bce@unb.br'],
        phones: ['(61) 3107-2665', '(61) 3107-2703'],
        source: 'https://noticias.unb.br/images/Telefones_unb/mprazer.pdf'
    }
];
