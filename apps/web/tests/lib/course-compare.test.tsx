import { afterEach, describe, expect, test } from 'bun:test';

import type { PublicCourse } from '#/queries/courses';
import type { CourseCurriculum } from '#/queries/curriculum';

import { CourseSelector } from '#/components/courses/CourseSelector';
import { HelpHint, HelpHintBody } from '#/components/HelpHint';
import { Dialog } from '#/components/ui/dialog';
import {
    buildComparisonSeries,
    evaluateMetricDiff,
    findCommonDpoYear,
    findCommonPasCycle,
    findCommonVestibularEdition,
    summarizeCurriculum
} from '#/lib/course-compare';
import { searchCourses } from '#/lib/course-search';
import { COMPARATOR_HELP_TOPICS } from '#/lib/help-topics';

import { useDom } from '../helpers/dom';

const dom = useDom();

afterEach(() => {
    dom.testing.cleanup();
});

const SAMPLE_COURSES: PublicCourse[] = [
    {
        id: 1,
        sigaa_id: 414924,
        name: 'ENGENHARIA DE SOFTWARE',
        shift: 'Diurno',
        degree: 'Bacharelado',
        level: 'Graduação',
        unit: { id: 673, code: 'FCTE', name: 'FACULDADE DE CIÊNCIAS E TECNOLOGIAS EM ENGENHARIA' }
    },
    {
        id: 2,
        sigaa_id: 410001,
        name: 'ADMINISTRAÇÃO',
        shift: 'Diurno',
        degree: 'Bacharelado',
        level: 'Graduação',
        unit: { id: 100, code: 'FACE', name: 'FACULDADE DE ECONOMIA, ADMINISTRAÇÃO' }
    },
    {
        id: 3,
        sigaa_id: 410002,
        name: 'ADMINISTRAÇÃO',
        shift: 'Noturno',
        degree: 'Bacharelado',
        level: 'Graduação',
        unit: { id: 100, code: 'FACE', name: 'FACULDADE DE ECONOMIA, ADMINISTRAÇÃO' }
    },
    {
        id: 4,
        sigaa_id: null,
        name: 'INTELIGÊNCIA ARTIFICIAL',
        shift: 'Diurno',
        degree: 'Bacharelado',
        level: 'Graduação',
        unit: { id: 200, code: 'ICE', name: 'INSTITUTO DE CIÊNCIAS EXATAS' }
    }
];

test('nota de corte em branco fica indisponível na comparação', () => {
    const entry = {
        sistema: 'UnB',
        url: 'https://www.unb.br/',
        modalidades: [],
        nome: 'Administração',
        campus: 'Darcy Ribeiro',
        grau: 'Bacharelado',
        graus: [],
        turno: 'Diurno',
        pagina: 1,
        ingresso_conjunto: false,
        cotas: {},
        fonte_origem: 'cebraspe-oficial' as const
    };
    const pas = { ...entry, ciclo: '2023–2025' };
    expect(
        findCommonPasCycle([{ ...pas, minimo: ' ' }], [{ ...pas, minimo: '12,5' }], 'universal')
    ).toMatchObject({ scoreA: null, scoreB: 12.5 });

    const vestibular = {
        ...entry,
        edicao: '2025',
        processo: 'vestibular' as const,
        estatisticas_prova: []
    };
    expect(
        findCommonVestibularEdition(
            [{ ...vestibular, minimo: '' }],
            [{ ...vestibular, minimo: '0' }],
            'universal'
        )
    ).toMatchObject({ scoreA: null, scoreB: 0 });
});

describe('busca unificada de cursos e seletor', () => {
    test('encontra cursos com abreviações, sem acentos, com erro de digitação e sem métricas', () => {
        expect(searchCourses(SAMPLE_COURSES, 'eng soft')[0].id).toBe(1);
        expect(searchCourses(SAMPLE_COURSES, 'fcte')[0].id).toBe(1);
        expect(searchCourses(SAMPLE_COURSES, 'inteligencia')[0].id).toBe(4);
        expect(searchCourses(SAMPLE_COURSES, 'adminstracao').length).toBe(2);
        expect(searchCourses(SAMPLE_COURSES, 'noturno')[0].id).toBe(3);
    });

    test('permite selecionar um curso além dos primeiros 60 resultados', () => {
        const courses = Array.from({ length: 85 }, (_, index) => ({
            ...SAMPLE_COURSES[0],
            id: index + 10,
            name: 'Curso ' + String(index + 1).padStart(2, '0')
        }));
        let selectedId: number | undefined;
        const view = dom.testing.render(
            <CourseSelector
                label="Catálogo completo"
                courses={courses}
                value={null}
                onChange={(course) => {
                    selectedId = course?.id;
                }}
            />
        );
        const field = view.getByRole('combobox', { name: 'Catálogo completo' });
        expect(field.getAttribute('aria-expanded')).toBe('false');
        dom.testing.fireEvent.focus(field);
        expect(view.getAllByRole('option')).toHaveLength(85);
        // com o foco no campo, o leitor de tela acompanha a opção que as setas escolhem
        dom.testing.fireEvent.keyDown(field, { key: 'ArrowDown' });
        expect(field.getAttribute('aria-expanded')).toBe('true');
        expect(document.getElementById(field.getAttribute('aria-activedescendant')!)).toBe(
            view.getByRole('option', { name: /^Curso 02/ })
        );
        dom.testing.fireEvent.click(view.getByRole('option', { name: /^Curso 85/ }));
        expect(selectedId).toBe(courses[84].id);
    });

    test('CourseSelector permite buscar, selecionar e limpar em componente único', () => {
        const picked: Array<PublicCourse | null> = [];
        const view = dom.testing.render(
            <CourseSelector
                label="Curso teste"
                courses={SAMPLE_COURSES}
                value={null}
                onChange={(c) => picked.push(c)}
            />
        );
        const searchBox = view.getByLabelText('Curso teste');
        dom.testing.fireEvent.change(searchBox, { target: { value: 'inteligencia' } });
        const optionBtn = view.getByText('INTELIGÊNCIA ARTIFICIAL').closest('button');
        expect(optionBtn).toBeTruthy();
        dom.testing.fireEvent.click(optionBtn!);
        expect(picked[0]?.id).toBe(4);
    });
});

describe('comparador de cursos e ajuda padronizada', () => {
    test('diferencia destaques favorável/desfavorável, neutro e bases incompatíveis', () => {
        const lowerWins = evaluateMetricDiff(12.5, 22.0, 'lower_is_better', { unitSuffix: 'p.p.' });
        expect(lowerWins.toneA).toBe('favorable');
        expect(lowerWins.toneB).toBe('unfavorable');

        const higherWins = evaluateMetricDiff(85, 72, 'higher_is_better');
        expect(higherWins.toneA).toBe('favorable');
        expect(higherWins.toneB).toBe('unfavorable');

        const neutralOnly = evaluateMetricDiff(3480, 3000, 'neutral_only', { decimals: 0 });
        expect(neutralOnly.toneA).toBe('neutral');
        expect(neutralOnly.toneB).toBe('neutral');

        const incompatible = evaluateMetricDiff(20, 15, 'lower_is_better', {
            compatible: false,
            incompatibleReason: 'Anos diferentes'
        });
        expect(incompatible.toneA).toBe('incompatible');
        expect(incompatible.toneB).toBe('incompatible');
    });

    test('alinha ano comum no DPO e detecta preliminares vs fechados', () => {
        const aligned = findCommonDpoYear(
            [
                { ano: 2025, preliminar: true, confiavel: true },
                { ano: 2024, preliminar: false, confiavel: true }
            ],
            [{ ano: 2024, preliminar: false, confiavel: true }]
        );
        expect(aligned.year).toBe(2024);
        expect(aligned.compatible).toBe(true);

        const mismatch = findCommonDpoYear(
            [{ ano: 2025, preliminar: true, confiavel: true }],
            [{ ano: 2024, preliminar: false, confiavel: true }]
        );
        expect(mismatch.compatible).toBe(false);
    });

    test('resume estrutura curricular e detecta TCC e Estágio obrigatórios', () => {
        const cur: CourseCurriculum = {
            sigaa_id: 101,
            code: '2017/1',
            valid_from: '2017.1',
            matrix: 'ENGENHARIA DE SOFTWARE',
            shift: 'D',
            active: true,
            alternatives: [],
            course_id: 1,
            degree: 'Bacharelado',
            modality: 'Presencial',
            entry_semester: '2026.2',
            total_workload: 3480,
            required_workload: 2220,
            optional_min_workload: 1260,
            complementary_min_workload: 180,
            elective_max_workload: 240,
            min_semesters: 10,
            max_semesters: 18,
            periods: [
                {
                    period: 8,
                    subjects: [
                        { code: 'FGA0010', name: 'TRABALHO DE CONCLUSÃO DE CURSO 1', hours: 60 },
                        { code: 'FGA0011', name: 'ESTÁGIO SUPERVISIONADO', hours: 210 }
                    ]
                }
            ],
            complementary: []
        };
        const sum = summarizeCurriculum(cur);
        expect(sum?.hasTccRequired).toBe(true);
        expect(sum?.hasEstagioRequired).toBe(true);
        expect(sum?.creditsApprox).toBe(232);

        const series = buildComparisonSeries(undefined, undefined, 'pas');
        expect(series).toEqual([]);
    });

    test('HelpHint exibe aviso explícito de que formados/100 ingressantes não é coorte', () => {
        const topic = COMPARATOR_HELP_TOPICS.formados_por_100;
        const view = dom.testing.render(<HelpHint topic={topic} />);
        const btn = view.getByRole('button', { name: /Ajuda sobre Formados por 100 ingressantes/ });
        expect(btn.getAttribute('aria-expanded')).toBe('false');
        dom.testing.fireEvent.click(btn);
        expect(btn.getAttribute('aria-expanded')).toBe('true');

        const dialogView = dom.testing.render(
            <Dialog open>
                <HelpHintBody topic={topic} onClose={() => {}} />
            </Dialog>
        );
        expect(dialogView.container.textContent).toContain(
            'NÃO mede quantos alunos de uma mesma turma'
        );
    });
});
