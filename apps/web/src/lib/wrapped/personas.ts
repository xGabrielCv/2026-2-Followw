import type { PersonaKey, PersonaText, Wrapped } from './types';

export const PERSONAS: Record<PersonaKey, PersonaText> = {
    majestade_ss: {
        title: 'Majestade do SS',
        description: '6 pra eles é muito, 10 pra gente é pouco',
        criterion: 'Receba SS em mais de 60% das menções do ano.'
    },
    foguete: {
        title: 'Foguete da Integralização',
        description: 'Você não tem ré',
        criterion: 'Integralize pelo menos 20% no ano.'
    },
    multitarefas: {
        title: 'Multitarefas',
        description: 'Descansa só quando formar',
        criterion: 'Curse mais de 6 matérias diferentes no mesmo semestre.'
    },
    inabalavel: {
        title: 'Presença Inabalável',
        description: 'Se a cadeira tivesse dono, teria seu nome.',
        criterion: 'Tenha 95% ou mais de frequência no ano.'
    },
    sabado: {
        title: 'Lenda do Sábado',
        description: 'Ninguém te chama pra sair na sexta...',
        criterion: 'Tenha pelo menos uma matéria aos sábados.'
    },
    quase_la: {
        title: 'Quase Lá',
        description: 'A formatura já dá pra ver daqui.',
        criterion: 'Chegue a pelo menos 90% de integralização.'
    },
    matinal: {
        title: 'Alma Matinal',
        description: 'O despertador das 7h já te chama pelo nome.',
        criterion:
            'Tenha pelo menos 20 aulas antes das 8h30 com 60% ou mais de presença contabilizada.'
    },
    noturna: {
        title: 'Alma Noturna',
        description: 'Quando o campus esvazia, seu dia ganha um segundo turno.',
        criterion:
            'Tenha pelo menos 20 aulas a partir das 18h com 60% ou mais de presença contabilizada.'
    },
    estrategista: {
        title: 'Mestre das Faltas',
        description: 'Cada falta foi milimetricamente planejada.',
        criterion: 'Termine o ano com 80% de frequência ou menos.'
    },
    maratona: {
        title: 'Maratona Acadêmica',
        description: 'Correndo contra o tempo',
        criterion: 'Some pelo menos 600 horas no ano.'
    },
    social: {
        title: 'Ímã de Gente',
        description: 'Toda turma tem um rosto conhecido, e geralmente é o seu.',
        criterion: 'Divida turma com pelo menos 400 colegas diferentes no ano.'
    },
    constante: {
        title: 'Ritmo Constante',
        description: 'Sem alarde, você foi lá e fez acontecer.',
        criterion: 'Curse matérias no ano sem desbloquear outra personalidade.'
    }
};

export function previewPersona(key: PersonaKey): Wrapped['persona'] {
    return { key, ...PERSONAS[key] };
}

/** Curso e semestre como no perfil: "Engenharia de Software · 5º semestre". */
export function wrappedCourseLabel({ course, period }: Pick<Wrapped, 'course' | 'period'>) {
    const parts = [course, period != null && `${period}º semestre`].filter(Boolean);
    return parts.length ? parts.join(' · ') : null;
}
