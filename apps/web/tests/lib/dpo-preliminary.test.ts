import { expect, test } from 'bun:test';

import type { AppConfig } from '#/queries/app-config';

import { preliminaryQueryParam, resolveEffectiveDpoPreliminary } from '#/lib/dpo-preliminary';

const config = (flag: boolean, padrao: 'incluir' | 'fechados') => ({
    flags: { dpo_preliminar: flag } as AppConfig['flags'],
    entry: { dpo_preliminar_padrao: padrao } as AppConfig['entry']
});

test('modo padrão não envia parâmetro e deixa o servidor decidir', () => {
    expect(preliminaryQueryParam('padrao')).toBeUndefined();
    expect(preliminaryQueryParam('incluir')).toBe(true);
    expect(preliminaryQueryParam('fechados')).toBe(false);
});

test('administrador desligando a prévia vale mais que a escolha do usuário', () => {
    expect(resolveEffectiveDpoPreliminary('incluir', config(false, 'incluir'))).toBe(false);
});

test('modo padrão segue o padrão definido pelo administrador', () => {
    expect(resolveEffectiveDpoPreliminary('padrao', config(true, 'fechados'))).toBe(false);
    expect(resolveEffectiveDpoPreliminary('padrao', config(true, 'incluir'))).toBe(true);
});

test('escolha do usuário prevalece sobre o padrão quando o administrador permite', () => {
    expect(resolveEffectiveDpoPreliminary('fechados', config(true, 'incluir'))).toBe(false);
    expect(resolveEffectiveDpoPreliminary('incluir', config(true, 'fechados'))).toBe(true);
});
