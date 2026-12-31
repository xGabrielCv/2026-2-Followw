import { describe, expect, test } from 'bun:test';

import { lowestPasCutoff, PAS_QUOTA_CHOICES, pasQuotaSystems } from '#/lib/pas-quotas';

describe('sistemas em que a pessoa concorre no PAS', () => {
    test('a cota soma as menos restritivas a que dá direito e sempre o Universal', () => {
        expect(pasQuotaSystems('universal')).toEqual(['universal']);
        expect(pasQuotaSystems('negros')).toEqual(['negros', 'universal']);
        expect(pasQuotaSystems('trans')).toEqual(['trans', 'universal']);
        expect(pasQuotaSystems('ep_baixa_ppi')).toEqual([
            'ep_baixa_ppi',
            'ep_baixa_nao_ppi',
            'ep_alta_ppi',
            'ep_alta_nao_ppi',
            'universal'
        ]);
        // quem não é PPIQ não disputa vaga PPIQ
        expect(pasQuotaSystems('ep_baixa_nao_ppi')).not.toContain('ep_alta_ppi');
        expect(pasQuotaSystems('ep_alta_nao_ppi_pcd')).toEqual([
            'ep_alta_nao_ppi',
            'ep_alta_nao_ppi_pcd',
            'universal'
        ]);
        const known = new Set(PAS_QUOTA_CHOICES.map(([id]) => id));
        for (const [id] of PAS_QUOTA_CHOICES)
            expect(pasQuotaSystems(id).every((system) => known.has(system))).toBe(true);
    });

    test('usa o menor corte entre eles e diz de qual sistema e ciclo ele veio', () => {
        const summary = {
            pas_latest: 40,
            pas_cycle: '2023-2025',
            pas_cotas_latest: { universal: 40, negros: 12.5 },
            pas_cotas_cycle: { universal: '2023-2025', negros: '2021-2023' }
        };
        expect(lowestPasCutoff(summary, 'negros')).toEqual({
            cutoff: 12.5,
            cycle: '2021-2023',
            quota: 'negros'
        });
        // nenhum selecionado nessa cota: o curso continua alcançável pelo Universal
        expect(lowestPasCutoff(summary, 'ep_baixa_ppi_pcd')).toEqual({
            cutoff: 40,
            cycle: '2023-2025',
            quota: 'universal'
        });
        expect(lowestPasCutoff({ pas_latest: 30, pas_cycle: '2022-2024' }, 'negros')?.cutoff).toBe(
            30
        );
        expect(lowestPasCutoff({}, 'universal')).toBeNull();
        expect(lowestPasCutoff(undefined, 'universal')).toBeNull();
    });
});
