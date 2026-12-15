import type { PostItem } from '#/queries/community';

export type PostKind = PostItem['kind'];
export type PostTopic = NonNullable<PostItem['topic']>;

export const POST_KIND_LABELS: Record<PostKind, string> = {
    duvida: 'Dúvida',
    post: 'Post',
    dica: 'Dica de matéria',
    experiencia: 'Experiência',
    recurso: 'Indicação de material'
};

/** Tipos que falam de uma matéria cursada e aceitam dificuldade e semestre. */
export const SUBJECT_KINDS: readonly PostKind[] = ['dica', 'experiencia'];

export const POST_KIND_HINTS: Record<PostKind, { title: string; body: string }> = {
    duvida: {
        title: 'Ex.: Como funciona o trancamento?',
        body: 'Explique o que você já tentou ou leu.'
    },
    post: {
        title: 'Ex.: Grupo de estudos de Cálculo',
        body: 'Escreva o recado para os outros alunos.'
    },
    dica: {
        title: 'Ex.: Como se preparar para as provas de Cálculo 1',
        body: 'Conte o que ajudou: como estudar, o que priorizar, o que evitar.'
    },
    experiencia: {
        title: 'Ex.: Como foi cursar Estruturas de Dados 1',
        body: 'Conte como foi a carga de trabalho, as avaliações e o que você faria diferente.'
    },
    recurso: {
        title: 'Ex.: Videoaulas boas para Álgebra Linear',
        body: 'Indique livros, videoaulas, resumos ou ferramentas, com o motivo.'
    }
};

export const TOPIC_LABELS: Record<PostTopic, string> = {
    provas: 'Provas',
    listas: 'Listas e trabalhos',
    didatica: 'Didática e aulas',
    estudo: 'Como estudar',
    material: 'Livros e materiais',
    preparacao: 'Pré-requisitos',
    carga: 'Carga de trabalho',
    outros: 'Outros'
};
export const TOPICS: PostTopic[] = [
    'provas',
    'listas',
    'didatica',
    'estudo',
    'material',
    'preparacao',
    'carga',
    'outros'
];

export const DIFFICULTY_LABELS = ['', 'Muito leve', 'Leve', 'Média', 'Pesada', 'Muito pesada'];

/** Semestres recentes para marcar quando a matéria foi cursada. */
export function recentSemesters(today: string, count = 8): string[] {
    let year = Number(today.slice(0, 4));
    let half = Number(today.slice(5, 7)) <= 7 ? 1 : 2;
    const list: string[] = [];
    for (let index = 0; index < count; index++) {
        list.push(`${year}.${half}`);
        if (half === 1) {
            year--;
            half = 2;
        } else half = 1;
    }
    return list;
}
