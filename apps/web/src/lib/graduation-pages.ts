export const GRADUATION_PAGES = [
    {
        slug: 'previsao',
        title: 'Previsão de formatura',
        description: 'Em que semestre você forma, em cada ritmo.',
        tone: 'bg-primary/10 text-primary'
    },
    {
        slug: 'meta-semestre',
        title: 'Quero formar em…',
        description: 'Matérias por semestre para formar na data.',
        tone: 'bg-success/10 text-success'
    },
    {
        slug: 'minha-turma',
        title: 'Comparar com a minha turma',
        description: 'Seu ritmo frente ao fluxo e ao curso.',
        tone: 'bg-primary/10 text-primary'
    },
    {
        slug: 'trajetoria-curta',
        title: 'Trajetória mais curta',
        description: 'A trajetória ideal e mais rápida.',
        tone: 'bg-info/10 text-info'
    },
    {
        slug: 'proxima-grade',
        title: 'Grade ideal do próximo semestre',
        description: 'A grade ideal para o semestre que vem.',
        tone: 'bg-success/10 text-success'
    },
    {
        slug: 'o-que-falta',
        title: 'O que falta para formar',
        description: 'Horas e matérias pendentes por período.',
        tone: 'bg-warning/10 text-warning'
    },
    {
        slug: 'progresso',
        title: 'Meu progresso',
        description: 'Quanto do fluxo você já concluiu.',
        tone: 'bg-primary/10 text-primary'
    },
    {
        slug: 'meu-ritmo',
        title: 'Meu ritmo',
        description: 'Quando você forma mantendo a sua média atual.',
        tone: 'bg-warning/10 text-warning'
    },
    {
        slug: 'gargalos',
        title: 'Matérias que mais atrasam',
        description: 'As que travam outras e não podem esperar.',
        tone: 'bg-destructive/10 text-destructive'
    },
    {
        slug: 'libera',
        title: 'O que liberam as em curso',
        description: 'O que você destrava ao passar nas atuais.',
        tone: 'bg-info/10 text-info'
    },
    {
        slug: 'reprovar',
        title: 'E se eu reprovar?',
        description: 'Quanto a formatura atrasa se reprovar.',
        tone: 'bg-destructive/10 text-destructive'
    },
    {
        slug: 'assistente',
        title: 'Assistente do fluxo',
        description: 'Pergunte sobre pré-requisitos e o que falta.',
        tone: 'bg-primary/10 text-primary'
    },
    {
        slug: 'optativas',
        title: 'Optativas e complementares',
        description: 'Horas que faltam e optativas para cursar.',
        tone: 'bg-info/10 text-info'
    },
    {
        slug: 'horas-livres',
        title: 'Plano das horas livres',
        description: 'Quanto cursar por semestre para fechar as horas.',
        tone: 'bg-success/10 text-success'
    },
    {
        slug: 'curso-em-numeros',
        title: 'Meu curso em números',
        description: 'Formados, evasão e sucesso ano a ano.',
        tone: 'bg-info/10 text-info'
    },
    {
        slug: 'prazo',
        title: 'Prazo máximo do curso',
        description: 'Quanto sobra até o prazo da matriz, em cada ritmo.',
        tone: 'bg-destructive/10 text-destructive'
    },
    {
        slug: 'mapa-do-fluxo',
        title: 'Mapa de calor do fluxo',
        description: 'Cada período do fluxo, do feito ao que falta.',
        tone: 'bg-warning/10 text-warning'
    },
    {
        slug: 'checklist',
        title: 'Checklist de formatura',
        description: 'Passos finais, marcados neste aparelho.',
        tone: 'bg-success/10 text-success'
    }
] as const;

export type GraduationSlug = (typeof GRADUATION_PAGES)[number]['slug'];

export const findGraduationPage = (slug: string) =>
    GRADUATION_PAGES.find((page) => page.slug === slug);

/** Chave da opção no registro do menu (visibilidade e ordem do painel do admin). */
export const graduationKey = (slug: string) => `formatura_${slug.replaceAll('-', '_')}`;

export const GRADUATION_GROUP = 'Planejamento de formatura';
