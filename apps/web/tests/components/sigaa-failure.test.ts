import { expect, test } from 'bun:test';

import { sigaaFailure, SIGAA_DOWN_MESSAGE } from '#/components/ErrorState';
import { ApiError } from '#/queries/errors';
import { statementRefusal } from '#/queries/restaurant-account';

test('no processamento das matrículas, a tela diz o motivo em vez de culpar uma queda', () => {
    const processando = new ApiError(409, 'O SIGAA está processando as matrículas.');
    expect(sigaaFailure(processando)).toBe('O SIGAA está processando as matrículas.');
    expect(statementRefusal(processando)).toBe('O SIGAA está processando as matrículas.');
    for (const outra of [new ApiError(502, 'SIGAA is unavailable'), new Error('rede'), null]) {
        expect(sigaaFailure(outra)).toBe(SIGAA_DOWN_MESSAGE);
        expect(statementRefusal(outra)).toBeNull();
    }
});
