import { CAMPUS_LABELS, CAMPUSES } from '#/lib/campus';

// separado do formulário: a rota valida o filtro da URL com isto, e o que ela importa vai no JS inicial
export const sites = [...CAMPUSES, 'other'] as const;
export const siteLabels = { ...CAMPUS_LABELS, other: 'Outro campus' };
