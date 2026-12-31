import { expect, test } from 'bun:test';

type Listener = (event: { data: unknown; waitUntil: (task: Promise<unknown>) => void }) => void;

const source = await Bun.file(new URL('../../public/monitor-sw.js', import.meta.url)).text();

/** O navegador real cria um escopo por turma; só o Cache Storage e as travas são comuns. */
function openScope(caches: unknown, locks: unknown) {
    const listeners = new Map<string, Listener>();
    const scope = {
        navigator: { locks },
        location: { origin: 'https://followw.invalid' },
        registration: { showNotification: async () => {} },
        addEventListener: (type: string, listener: Listener) => listeners.set(type, listener),
        skipWaiting: () => {}
    };
    // oxlint-disable-next-line typescript/no-implied-eval -- roda o arquivo publicado, sem copiar o código
    new Function('self', 'caches', source)(scope, caches);
    return async (tag: string) => {
        const tasks: Promise<unknown>[] = [];
        listeners.get('push')?.({
            data: { json: () => ({ title: tag, body: '', tag }) },
            waitUntil: (task) => tasks.push(task)
        });
        await Promise.all(tasks);
    };
}

test('duas vagas ao mesmo tempo, em turmas diferentes, entram as duas no histórico', async () => {
    let saved: string | null = null;
    const pause = () => new Promise((resolve) => setTimeout(resolve, 1));
    const cache = {
        match: async () => {
            await pause();
            return saved === null ? undefined : new Response(saved);
        },
        put: async (_url: string, response: Response) => {
            const text = await response.text();
            await pause();
            saved = text;
        }
    };
    let queue: Promise<unknown> = Promise.resolve();
    const locks = {
        request: (_name: string, task: () => Promise<unknown>) => {
            const run = queue.then(task);
            queue = run.catch(() => {});
            return run;
        }
    };
    const caches = { open: async () => cache };
    const [first, second] = [openScope(caches, locks), openScope(caches, locks)];
    await Promise.all([first('vaga-A'), second('vaga-B'), first('teste')]);

    const history = JSON.parse(saved ?? '[]') as { title: string }[];
    expect(history.map((item) => item.title).toSorted()).toEqual(['vaga-A', 'vaga-B']);
});
