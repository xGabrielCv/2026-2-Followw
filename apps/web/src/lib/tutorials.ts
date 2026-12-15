import type { TutorialCategory } from '#/queries/community';

export const TUTORIAL_CATEGORIES: TutorialCategory[] = [
    'matricula',
    'estagio',
    'documentos',
    'auxilios',
    'sigaa',
    'campus',
    'intercambio',
    'pesquisa',
    'extensao',
    'bolsas',
    'saude',
    'vida',
    'outros'
];

export type TutorialLevel = 'todos' | 'calouro' | 'veterano' | 'formando';
export const TUTORIAL_LEVELS: TutorialLevel[] = ['todos', 'calouro', 'veterano', 'formando'];
export const TUTORIAL_LEVEL_LABELS: Record<TutorialLevel, string> = {
    todos: 'Para todos',
    calouro: 'Calouros',
    veterano: 'Veteranos',
    formando: 'Formandos'
};

export const TUTORIAL_CATEGORY_LABELS: Record<TutorialCategory, string> = {
    matricula: 'Matrícula',
    estagio: 'Estágio',
    documentos: 'Documentos',
    auxilios: 'Auxílios',
    sigaa: 'SIGAA',
    campus: 'Campus',
    intercambio: 'Intercâmbio',
    pesquisa: 'Pesquisa e IC',
    extensao: 'Extensão',
    bolsas: 'Bolsas',
    saude: 'Saúde e apoio',
    vida: 'Vida no campus',
    outros: 'Outros'
};
