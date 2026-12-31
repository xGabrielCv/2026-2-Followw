/** Sistemas de concorrência do PAS, pelo id usado nas notas de corte. */
export const PAS_QUOTA_CHOICES: ReadonlyArray<readonly [string, string]> = [
    ['universal', 'Sistema Universal'],
    ['negros', 'Cotas para Negros'],
    ['trans', 'Cotas para Pessoas Trans'],
    ['ep_baixa_ppi', 'Escolas Públicas · Renda ≤ SM · PPIQ'],
    ['ep_baixa_pcd_ppi', 'EP · Renda ≤ SM · PPIQ + PcD'],
    ['ep_baixa_nao_ppi', 'Escolas Públicas · Renda ≤ SM · Não PPIQ'],
    ['ep_baixa_pcd_nao_ppi', 'EP · Renda ≤ SM · Não PPIQ + PcD'],
    ['ep_alta_ppi', 'Escolas Públicas · Renda > SM · PPIQ'],
    ['ep_alta_pcd_ppi', 'EP · Renda > SM · PPIQ + PcD'],
    ['ep_alta_nao_ppi', 'Escolas Públicas · Renda > SM · Não PPIQ'],
    ['ep_alta_pcd_nao_ppi', 'EP · Renda > SM · Não PPIQ + PcD']
];

export const pasQuotaLabel = (id: string): string =>
    PAS_QUOTA_CHOICES.find(([key]) => key === id)?.[1] ?? id;

// Quem se inscreve numa cota também concorre nas menos restritivas a que tem direito.
const PUBLIC_SCHOOL: Record<string, readonly string[]> = {
    ep_baixa_ppi: ['ep_baixa_ppi', 'ep_baixa_nao_ppi', 'ep_alta_ppi', 'ep_alta_nao_ppi'],
    ep_baixa_nao_ppi: ['ep_baixa_nao_ppi', 'ep_alta_nao_ppi'],
    ep_alta_ppi: ['ep_alta_ppi', 'ep_alta_nao_ppi'],
    ep_alta_nao_ppi: ['ep_alta_nao_ppi']
};

/** Os sistemas em que a pessoa inscrita em `quota` concorre, incluindo sempre o Universal. */
export function pasQuotaSystems(quota: string): string[] {
    if (quota === 'universal') return ['universal'];
    const pcd = quota.includes('_pcd_');
    const groups = PUBLIC_SCHOOL[quota.replace('_pcd_', '_')] ?? [quota];
    const forPcd = groups.map((group) => group.replace(/^(ep_[a-z]+)_/, '$1_pcd_'));
    return [...groups, ...(pcd ? forPcd : []), 'universal'];
}

/** A cota de um rascunho salvo: as de PcD já tiveram outro id, e uma desconhecida vira Universal. */
export function savedPasQuota(saved: unknown): string {
    const id = String(saved).replace(/^(ep_[a-z]+)_(.+)_pcd$/, '$1_pcd_$2');
    return PAS_QUOTA_CHOICES.some(([key]) => key === id) ? id : 'universal';
}

export interface PasQuotaCutoff {
    cutoff: number;
    cycle: string | null;
    quota: string;
}

interface QuotaCutoffs {
    pas_latest?: number | null;
    pas_cycle?: string | null;
    pas_cotas_latest?: Record<string, number>;
    pas_cotas_cycle?: Record<string, string>;
}

/** O menor corte entre os sistemas em que a pessoa concorre, com o ciclo de onde ele veio. */
export function lowestPasCutoff(
    summary: QuotaCutoffs | undefined,
    quota: string
): PasQuotaCutoff | null {
    if (!summary) return null;
    let best: PasQuotaCutoff | null = null;
    for (const system of pasQuotaSystems(quota)) {
        const own = summary.pas_cotas_latest?.[system];
        const cutoff = own ?? (system === 'universal' ? summary.pas_latest : null);
        if (cutoff == null || (best && cutoff >= best.cutoff)) continue;
        const cycle =
            summary.pas_cotas_cycle?.[system] ??
            (system === 'universal' ? summary.pas_cycle : null);
        best = { cutoff, cycle: cycle ?? null, quota: system };
    }
    return best;
}
