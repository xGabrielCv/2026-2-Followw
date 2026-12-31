import type { Result } from '#/lib/schedule-optimizer';
import type { OptimizerJob, OptimizerReply } from '#/lib/schedule-optimizer.worker';

const LOADING_LIMIT = 30_000;
const COMPUTING_LIMIT = 3_000;

/** O programa que faz a conta não chegou (internet lenta ou ausente): não é excesso de opções. */
export class OptimizerUnavailable extends Error {}

/** Invocado pelos controles do navegador; a busca fica fora da thread da interface. */
export function runOptimizer(job: OptimizerJob, signal: AbortSignal): Promise<Result> {
    return new Promise((resolve, reject) => {
        if (signal.aborted) {
            reject(new DOMException('Busca cancelada', 'AbortError'));
            return;
        }
        const worker = new Worker(new URL('./schedule-optimizer.worker.ts', import.meta.url), {
            type: 'module'
        });
        const finish = () => {
            worker.terminate();
            clearTimeout(timer);
            signal.removeEventListener('abort', cancel);
        };
        const fail = (error: Error) => {
            finish();
            reject(error);
        };
        const cancel = () => fail(new DOMException('Busca cancelada', 'AbortError'));
        let loaded = false;
        // o limite da conta só começa quando o arquivo termina de baixar e o programa responde
        let timer = setTimeout(
            () => fail(new OptimizerUnavailable('O simulador não chegou')),
            LOADING_LIMIT
        );
        signal.addEventListener('abort', cancel, { once: true });
        worker.addEventListener('message', (event: MessageEvent<OptimizerReply>) => {
            if ('ready' in event.data) {
                loaded = true;
                clearTimeout(timer);
                timer = setTimeout(
                    () => fail(new Error('Tempo limite da simulação')),
                    COMPUTING_LIMIT
                );
            } else if ('result' in event.data) {
                finish();
                resolve(event.data.result);
            } else fail(new Error('Não foi possível calcular as grades'));
        });
        worker.addEventListener(
            'error',
            () =>
                fail(
                    loaded
                        ? new Error('Não foi possível calcular as grades')
                        : new OptimizerUnavailable('O simulador não chegou')
                ),
            { once: true }
        );
        try {
            worker.postMessage(job, []);
        } catch {
            fail(new Error('Não foi possível preparar a simulação'));
        }
    });
}
