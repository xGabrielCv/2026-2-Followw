import { describe, expect, test } from 'bun:test';

import {
    lowestPasCutoff,
    PAS_QUOTA_CHOICES,
    pasQuotaSystems,
    savedPasQuota
} from '#/lib/pas-quotas';

describe('sistemas em que a pessoa concorre no PAS', () => {
    test('as cotas têm o mesmo id que a coleta dos boletins grava', async () => {
        // com outro nome, a cota de PcD aparecia sempre como "sem corte histórico"
        const collector = await Bun.file(
            `${import.meta.dir}/../../../../scripts/sync_cebraspe.py`
        ).text();
        const labels = collector.slice(
            collector.indexOf('QUOTA_LABELS'),
            collector.indexOf('_EP_ORDER')
        );
        const collected = [...labels.matchAll(/^ {4}"([a-z_]+)": \(/gm)].map(([, id]) => id);
        expect(collected).toHaveLength(11);
        expect(PAS_QUOTA_CHOICES.map(([id]) => id).toSorted()).toEqual(collected.toSorted());
    });

    test('o corte de PcD entra na conta de quem concorre por ele', () => {
        const summary = {
            pas_latest: 137,
            pas_cotas_latest: { ep_alta_nao_ppi: 123, ep_alta_pcd_nao_ppi: 27 },
            pas_cotas_cycle: { ep_alta_pcd_nao_ppi: '2023–2025' }
        };
        expect(lowestPasCutoff(summary, 'ep_alta_pcd_nao_ppi')).toEqual({
            cutoff: 27,
            cycle: '2023–2025',
            quota: 'ep_alta_pcd_nao_ppi'
        });
        expect(lowestPasCutoff(summary, 'ep_alta_nao_ppi')?.cutoff).toBe(123);
    });

    test('o rascunho salvo com o nome antigo continua na mesma cota', () => {
        expect(savedPasQuota('ep_baixa_nao_ppi_pcd')).toBe('ep_baixa_pcd_nao_ppi');
        expect(savedPasQuota('ep_alta_ppi_pcd')).toBe('ep_alta_pcd_ppi');
        expect(savedPasQuota('ep_alta_pcd_ppi')).toBe('ep_alta_pcd_ppi');
        expect(savedPasQuota('negros')).toBe('negros');
        for (const unknown of [undefined, null, 'cota-inexistente'])
            expect(savedPasQuota(unknown)).toBe('universal');
    });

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
        expect(pasQuotaSystems('ep_alta_pcd_nao_ppi')).toEqual([
            'ep_alta_nao_ppi',
            'ep_alta_pcd_nao_ppi',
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
        expect(lowestPasCutoff(summary, 'ep_baixa_pcd_ppi')).toEqual({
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
