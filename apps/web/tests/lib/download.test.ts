import { afterEach, beforeEach, expect, jest, spyOn, test } from 'bun:test';

import { downloadOpenData } from '#/lib/open-data';

import { useDom } from '../helpers/dom';

useDom();
let revoke: ReturnType<typeof spyOn<typeof URL, 'revokeObjectURL'>>;
beforeEach(() => {
    revoke = spyOn(URL, 'revokeObjectURL').mockImplementation(() => undefined);
    jest.useFakeTimers();
});
afterEach(() => {
    revoke.mockRestore();
    jest.useRealTimers();
});

test('o arquivo exportado continua disponível enquanto o Safari pergunta se pode baixar', () => {
    expect(downloadOpenData('faltas', [{ codigo: 'FGA0146' }], 'csv')).toBe(true);
    jest.advanceTimersByTime(20_000);
    expect(revoke).not.toHaveBeenCalled();
    jest.advanceTimersByTime(30_000);
    expect(revoke).toHaveBeenCalledTimes(1);
});
