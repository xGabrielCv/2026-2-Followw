import type { MonitorState, Platform } from '#/lib/seat-monitor';

const GUIDES: Record<Platform, { title: string; steps: string[]; blocked: string }> = {
    android: {
        title: 'Android (Chrome, Edge, Samsung Internet, Firefox)',
        steps: [
            'Toque em "Ativar notificações" nesta tela.',
            'Quando o navegador perguntar, toque em "Permitir".',
            'Toque em "Enviar um teste" e confira se o aviso apareceu.',
            'Recomendado: no menu ⋮ do navegador, use "Instalar app" ou "Adicionar à tela inicial".',
            'Se o aviso atrasar, em Ajustes > Apps > (navegador) > Bateria, escolha "Sem restrições".'
        ],
        blocked:
            'Toque no cadeado ao lado do endereço > Permissões > Notificações > Permitir. Confira também Ajustes > Apps > (navegador) > Notificações.'
    },
    ios: {
        title: 'iPhone e iPad (iOS 16.4 ou mais novo)',
        steps: [
            'No iPhone o aviso só funciona com o Followw instalado na tela de início.',
            'Abra o Followw no Safari e toque em Compartilhar.',
            'Toque em "Adicionar à Tela de Início" e confirme.',
            'Abra o Followw pelo ícone novo e volte a Mais > Monitor de vagas.',
            'Toque em "Ativar notificações" e depois em "Permitir". Envie um teste.'
        ],
        blocked:
            'Abra Ajustes > Notificações > Followw e ligue "Permitir Notificações". Confira também o modo Foco.'
    },
    desktop: {
        title: 'Computador (Chrome, Edge, Firefox, Safari)',
        steps: [
            'Clique em "Ativar notificações" nesta tela.',
            'Quando o navegador perguntar, clique em "Permitir".',
            'Clique em "Enviar um teste" e confira se o aviso apareceu.',
            'O navegador precisa estar aberto (pode estar minimizado) para o aviso chegar na hora.'
        ],
        blocked:
            'Clique no cadeado ao lado do endereço > Notificações > Permitir. No Windows, confira Configurações > Sistema > Notificações e o "Não incomodar".'
    }
};

export function PlatformGuides({ current }: { current: Platform }) {
    const order: Platform[] = [
        current,
        ...(['android', 'ios', 'desktop'] as const).filter((key) => key !== current)
    ];
    return (
        <div className="flex flex-col gap-2">
            {order.map((key) => (
                <details
                    key={key}
                    open={key === current}
                    className="rounded-lg border border-border bg-card p-3 text-sm"
                >
                    <summary className="cursor-pointer font-medium">
                        {GUIDES[key].title}
                        {key === current && ' (este aparelho)'}
                    </summary>
                    <ol className="mt-2 list-decimal space-y-1 pl-5 text-muted-foreground">
                        {GUIDES[key].steps.map((step) => (
                            <li key={step}>{step}</li>
                        ))}
                    </ol>
                    <p className="mt-2 text-muted-foreground">
                        <strong className="text-foreground">Bloqueou sem querer?</strong>{' '}
                        {GUIDES[key].blocked}
                    </p>
                </details>
            ))}
        </div>
    );
}

export function HowItWorks({ state, current }: { state: MonitorState; current: Platform }) {
    const sections: [string, string][] = [
        [
            'O que ele faz',
            'Avisa quando uma turma lotada que você escolheu passa a ter vaga. Ele não faz matrícula: ao receber o aviso, entre no SIGAA e peça a vaga. O aviso não garante a vaga.'
        ],
        [
            'Quando funciona',
            'Só durante a matrícula extraordinária. Quando ela termina, todos os cadastros, códigos e turmas escolhidas são apagados.'
        ],
        [
            'Com que frequência',
            `O Followw consulta a busca pública de turmas do SIGAA, sem login, a cada ${state.interval_minutes} min. É uma única consulta por departamento, não importa quantas pessoas acompanham a turma.`
        ],
        [
            'Quando o aviso sai',
            'Quando a turma passa de lotada para com vaga, depois de uma segunda leitura para confirmar. Se ela já tiver vaga quando você cadastrar, não há aviso: a tela mostra a situação atual.'
        ],
        [
            'Se o SIGAA falhar',
            'Falha de leitura não vira "sem vaga" nem "com vaga". O monitor espera a próxima leitura.'
        ],
        [
            'O código',
            'Ele é criado neste aparelho e é a única ligação entre você e o seu aviso. Serve para ver, pausar e apagar o cadastro. Guarde em um lugar seguro e não mostre a outras pessoas.'
        ],
        [
            'O que o servidor guarda',
            'As turmas escolhidas, um resumo irreversível do código e o endereço de aviso lacrado. Não guarda nome, matrícula, e-mail, IP nem informação do aparelho, e não tem a chave que abre o lacre.'
        ],
        [
            'Quem entrega o aviso',
            'Um serviço separado, o carteiro, abre o lacre só no momento do envio e não grava nada. O serviço de notificação do seu navegador (Google, Apple, Mozilla ou Microsoft) precisa saber para qual aparelho entregar, como em qualquer notificação; o conteúdo vai cifrado.'
        ],
        [
            'Como desligar',
            'Use a chave ao lado da turma, pause tudo, apague o aviso nesta tela ou toque em "Parar avisos" na própria notificação.'
        ]
    ];
    return (
        <div className="flex flex-col gap-3">
            {sections.map(([title, text]) => (
                <section key={title} className="rounded-lg border border-border bg-card p-3">
                    <h2 className="text-sm font-semibold">{title}</h2>
                    <p className="mt-1 text-sm text-muted-foreground">{text}</p>
                </section>
            ))}
            <h2 className="px-1 text-sm font-semibold">Como ativar as notificações</h2>
            <PlatformGuides current={current} />
        </div>
    );
}
