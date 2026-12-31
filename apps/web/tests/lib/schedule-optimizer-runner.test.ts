import { afterEach, beforeEach, expect, jest, test } from 'bun:test';

import type { OptimizerJob } from '#/lib/schedule-optimizer.worker';

import { DEFAULT_PREFERENCES } from '#/lib/schedule-optimizer';
import { OptimizerUnavailable, runOptimizer } from '#/lib/schedule-optimizer-runner';

const job: OptimizerJob = { subjects: [], preferences: DEFAULT_PREFERENCES };
const answer = { suggestions: [], impossible: [], truncated: false };

class FakeWorker extends EventTarget {
    static last: FakeWorker;
    ended = false;
    received: unknown[] = [];
    constructor() {
        super();
        FakeWorker.last = this;
    }
    postMessage(data: unknown) {
        this.received.push(data);
    }
    terminate() {
        this.ended = true;
    }
    say(data: unknown) {
        this.dispatchEvent(new MessageEvent('message', { data }));
    }
}

const original = globalThis.Worker;
beforeEach(() => {
    globalThis.Worker = FakeWorker as unknown as typeof Worker;
    jest.useFakeTimers();
});
afterEach(() => {
    globalThis.Worker = original;
    jest.useRealTimers();
});

const start = () => {
    const done = runOptimizer(job, new AbortController().signal);
    const outcome = done.then(
        () => 'pronto',
        (error: Error) => (error instanceof OptimizerUnavailable ? 'não chegou' : 'demorou')
    );
    return { outcome, worker: FakeWorker.last };
};

test('o tempo de baixar o programa em rede lenta não conta como tempo de cálculo', async () => {
    const { outcome, worker } = start();
    jest.advanceTimersByTime(12_000);
    expect(worker.ended).toBe(false);
    worker.say({ ready: true });
    worker.say({ result: answer });
    expect(await outcome).toBe('pronto');
    expect(worker.ended).toBe(true);
});

test('a conta que não termina é interrompida', async () => {
    const { outcome, worker } = start();
    worker.say({ ready: true });
    jest.advanceTimersByTime(3_000);
    expect(await outcome).toBe('demorou');
    expect(worker.ended).toBe(true);
});

test('sem internet, o erro é de conexão e não de excesso de opções', async () => {
    const failed = start();
    failed.worker.dispatchEvent(new Event('error'));
    expect(await failed.outcome).toBe('não chegou');

    const stuck = start();
    jest.advanceTimersByTime(30_000);
    expect(await stuck.outcome).toBe('não chegou');
    expect(stuck.worker.ended).toBe(true);
});
