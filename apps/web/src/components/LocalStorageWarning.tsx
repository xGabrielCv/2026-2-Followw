import { useSyncExternalStore } from 'react';

import { Button } from '#/components/ui/button';
import { resetLocalStores } from '#/lib/local-storage';
import { localVault } from '#/lib/local-vault';

type Problem = 'chave' | 'ilegivel' | 'gravacao' | null;

function vault() {
    try {
        return typeof window === 'undefined' ? undefined : localVault(window.localStorage);
    } catch {
        return undefined;
    }
}
const subscribe = (listener: () => void) => vault()?.subscribe(listener) ?? (() => {});
const snapshot = (): Problem => {
    const current = vault();
    if (current?.keyLost) return 'chave';
    if (current?.unreadable) return 'ilegivel';
    return current?.error ? 'gravacao' : null;
};

const TEXT: Record<NonNullable<Problem>, string> = {
    chave: 'O navegador apagou a chave dos seus dados neste aparelho, o que costuma ser falta de espaço. Marcações, grades e a edição das suas publicações antigas se perderam aqui. Tem um backup? Importe em Uso de dados, no Perfil.',
    ilegivel:
        'O que estava guardado neste navegador não abre mais. Recomeçando, o app volta a salvar aqui; se você tem um backup, importe em Uso de dados, no Perfil.',
    gravacao:
        'Não foi possível salvar neste aparelho. As alterações recentes podem estar só na memória. Mantenha esta aba aberta e libere espaço antes de tentar salvar novamente.'
};

const startOver = () =>
    vault()
        ?.startOver()
        .then(resetLocalStores)
        // o aviso continua na tela com o problema que sobrou
        .catch(() => {});

export function LocalStorageWarning() {
    const problem = useSyncExternalStore(subscribe, snapshot, () => null);
    if (!problem) return null;
    return (
        <div
            role="alert"
            className="flex flex-wrap items-center gap-x-3 gap-y-2 rounded-xl bg-destructive/10 p-3 text-sm text-destructive"
        >
            <p className="min-w-0 flex-1 basis-72">{TEXT[problem]}</p>
            {problem === 'chave' && (
                <Button variant="outline" size="sm" onClick={() => vault()?.acknowledgeKeyLoss()}>
                    Entendi
                </Button>
            )}
            {problem === 'ilegivel' && (
                <Button variant="outline" size="sm" onClick={() => void startOver()}>
                    Recomeçar neste navegador
                </Button>
            )}
        </div>
    );
}
