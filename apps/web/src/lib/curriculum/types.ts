import type { CurriculumSubject } from '#/queries/curriculum';

export type AcademicState = 'completed' | 'enrolled' | 'overdue' | 'pending' | 'unknown';
export type FlowSubject = CurriculumSubject & { name: string; period: number };
/** O estado de cada matéria do fluxo, com os códigos do histórico que estão fora dele. */
export type StateOf = ((subject: FlowSubject) => AcademicState) & {
    approved?: ReadonlySet<string>;
    taken?: ReadonlySet<string>;
    /** Horas de optativas que ainda faltam pelo SIGAA, fora as que estão em curso. */
    optional?: number;
};
export interface FlowEdge {
    id: string;
    kind: 'prerequisite' | 'corequisite';
    source: string;
    target: string;
    group: number;
    alternative: boolean;
}
export interface CurriculumModel {
    periods: number[];
    subjects: FlowSubject[];
    byCode: Map<string, FlowSubject>;
    edges: FlowEdge[];
    // matérias que têm a chave como pré-requisito
    unlocks: Map<string, FlowSubject[]>;
    /** Requisito que não está no fluxo -> os grupos que valem por ele no cadastro. */
    outside: ReadonlyMap<string, readonly (readonly string[])[]>;
}

export interface Point {
    x: number;
    y: number;
}
export interface FlowNode {
    subject: FlowSubject;
    x: number;
    y: number;
    width: number;
    height: number;
    row: number;
    column: number;
}
export interface RoutedEdge {
    edge: FlowEdge;
    points: Point[];
    // índice da paleta, compartilhado por quem chega ao mesmo destino
    color: number;
}
export interface FlowGeometry {
    width: number;
    height: number;
    nodes: FlowNode[];
    edges: RoutedEdge[];
    // centro horizontal de cada semestre
    columns: { period: number; x: number }[];
}
