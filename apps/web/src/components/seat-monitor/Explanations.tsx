import type { LucideIcon } from 'lucide-react';

import {
    BellRing,
    Clock,
    Download,
    EyeOff,
    KeyRound,
    Laptop,
    ShieldCheck,
    Smartphone,
    Trash2
} from 'lucide-react';
import { useState, useSyncExternalStore } from 'react';

import type { MonitorState, Platform } from '#/lib/seat-monitor';

import { Button } from '#/components/ui/button';
import { Card } from '#/components/ui/card';
import {
    getInstallMode,
    promptInstall,
    subscribeInstallSupport
} from '#/integrations/offline/install';
import { allowNotifications, installed, permission, sendTest } from '#/lib/seat-monitor';
import { cn } from '#/lib/shadcn';

export function SectionTitle({
    icon: Icon,
    tone = 'bg-muted text-muted-foreground',
    children
}: {
    icon: LucideIcon;
    tone?: string;
    children: React.ReactNode;
}) {
    return (
        <h2 className="flex items-center gap-2 px-1 text-sm font-semibold">
            <span className={cn('flex size-6 items-center justify-center rounded-md', tone)}>
                <Icon className="size-3.5" aria-hidden="true" />
            </span>
            {children}
        </h2>
    );
}

function Group({
    icon,
    tone,
    title,
    items
}: {
    icon: LucideIcon;
    tone?: string;
    title: string;
    items: [string, string][];
}) {
    return (
        <section className="flex flex-col gap-2">
            <SectionTitle icon={icon} tone={tone}>
                {title}
            </SectionTitle>
            <Card className="gap-0 divide-y divide-border px-4 py-1">
                {items.map(([what, how]) => (
                    <div key={what} className="py-3">
                        <p className="text-sm font-medium">{what}</p>
                        <p className="mt-0.5 text-xs leading-relaxed text-muted-foreground">
                            {how}
                        </p>
                    </div>
                ))}
            </Card>
        </section>
    );
}

interface Guide {
    label: string;
    icon: LucideIcon;
    note: string;
    steps: [string, string][];
    blocked: string;
}

const PLATFORMS: readonly Platform[] = ['android', 'ios', 'desktop'];
const GUIDES: Record<Platform, Guide> = {
    android: {
        label: 'Android',
        icon: Smartphone,
        note: 'Chrome, Edge, Samsung Internet ou Firefox.',
        steps: [
            ['Permita as notificações', 'Use o botão abaixo e toque em "Permitir".'],
            ['Envie um teste', 'O aviso deve aparecer na barra de notificações em segundos.'],
            [
                'Instale o Followw',
                'Menu ⋮ > "Instalar app" (ou "Adicionar à tela inicial"). O app instalado recebe os avisos com mais regularidade.'
            ],
            [
                'Tire a economia de bateria',
                'Ajustes > Apps > Chrome (ou o app Followw) > Bateria > "Sem restrições". Desligue também o modo de economia de bateria nos dias da matrícula.'
            ]
        ],
        blocked:
            'Toque no ícone ao lado do endereço > Permissões > Notificações > Permitir. Confira também Ajustes > Apps > Chrome > Notificações.'
    },
    ios: {
        label: 'iPhone',
        icon: Smartphone,
        note: 'iPhone e iPad com iOS 16.4 ou mais novo.',
        steps: [
            [
                'Instale primeiro',
                'No Safari, toque em Compartilhar e em "Adicionar à Tela de Início". Sem isso o iPhone não entrega avisos de sites.'
            ],
            [
                'Abra pelo ícone novo',
                'Entre em Mais > Monitor de vagas. O app instalado começa vazio: se já tinha um código, use "Já tenho um código".'
            ],
            ['Permita as notificações', 'Use o botão abaixo e toque em "Permitir".'],
            ['Envie um teste', 'Confira se o aviso apareceu na tela.'],
            [
                'Cuidado com o modo Foco e a bateria',
                'Libere o Followw no modo Foco e evite o Modo Pouca Energia nos dias da matrícula.'
            ]
        ],
        blocked: 'Ajustes > Notificações > Followw > "Permitir Notificações".'
    },
    desktop: {
        label: 'Computador',
        icon: Laptop,
        note: 'Chrome, Edge, Firefox ou Safari.',
        steps: [
            ['Permita as notificações', 'Use o botão abaixo e clique em "Permitir".'],
            ['Envie um teste', 'O aviso aparece no canto da tela.'],
            [
                'Deixe o navegador aberto',
                'Pode ficar minimizado. Com ele fechado, o aviso só chega quando abrir de novo.'
            ],
            [
                'Confira o sistema',
                'No Windows: Configurações > Sistema > Notificações, com o navegador ligado e "Não incomodar" desligado. No macOS: Ajustes > Notificações.'
            ]
        ],
        blocked: 'Clique no ícone ao lado do endereço > Notificações > Permitir.'
    }
};

/** Escolha do aparelho, passo a passo e os botões que fazem cada coisa. */
export function PlatformGuide({
    current,
    keys
}: {
    current: Platform;
    keys: MonitorState['keys'];
}) {
    const [chosen, setChosen] = useState<Platform>(current);
    const [status, setStatus] = useState<string>(permission);
    const [message, setMessage] = useState('');
    const [busy, setBusy] = useState(false);
    const installMode = useSyncExternalStore(subscribeInstallSupport, getInstallMode, () => null);
    const guide = GUIDES[chosen];

    const act = async (action: () => Promise<void>, done: string) => {
        setBusy(true);
        setMessage('');
        try {
            await action();
            setMessage(done);
        } catch (error) {
            setMessage(error instanceof Error ? error.message : 'Não foi possível.');
        }
        setStatus(permission());
        setBusy(false);
    };

    // no iPhone, sem instalar, o navegador nem oferece a permissão
    const needsInstall = chosen === 'ios' && current === 'ios' && !installed();

    return (
        <div className="flex flex-col gap-3">
            <fieldset className="grid grid-cols-3 gap-2" aria-label="Seu aparelho">
                {PLATFORMS.map((key) => {
                    const { label, icon: Icon } = GUIDES[key];
                    return (
                        <button
                            key={key}
                            type="button"
                            aria-pressed={key === chosen}
                            onClick={() => setChosen(key)}
                            className={cn(
                                'flex flex-col items-center gap-1 rounded-xl px-1 py-2.5 text-xs font-medium ring-1',
                                key === chosen
                                    ? 'bg-primary/10 text-primary ring-primary/40'
                                    : 'bg-muted/40 text-muted-foreground ring-transparent'
                            )}
                        >
                            <Icon className="size-5" aria-hidden="true" />
                            {label}
                        </button>
                    );
                })}
            </fieldset>
            <p className="px-1 text-xs text-muted-foreground">{guide.note}</p>
            <ol className="flex flex-col divide-y divide-border rounded-2xl bg-card px-3 ring-1 ring-foreground/8">
                {guide.steps.map(([title, text], index) => (
                    <li key={title} className="flex gap-3 py-3">
                        <span className="flex size-6 shrink-0 items-center justify-center rounded-full bg-primary/10 text-xs font-semibold text-primary">
                            {index + 1}
                        </span>
                        <span>
                            <span className="block text-sm font-medium">{title}</span>
                            <span className="block text-xs leading-relaxed text-muted-foreground">
                                {text}
                            </span>
                        </span>
                    </li>
                ))}
            </ol>
            <p className="px-1 text-xs text-muted-foreground">
                <strong className="text-foreground">Bloqueou sem querer?</strong> {guide.blocked}
            </p>
            {chosen === current && (
                <div className="flex flex-col gap-2">
                    <Button
                        disabled={busy || needsInstall || status === 'granted'}
                        onClick={() => void act(allowNotifications, 'Notificações permitidas.')}
                    >
                        <BellRing aria-hidden="true" />
                        {status === 'granted'
                            ? 'Notificações permitidas'
                            : needsInstall
                              ? 'Instale o app para permitir'
                              : 'Permitir notificações'}
                    </Button>
                    {keys && (
                        <Button
                            variant="outline"
                            disabled={busy || needsInstall}
                            onClick={() =>
                                void act(
                                    () => sendTest(keys),
                                    'Teste enviado. O aviso deve aparecer em alguns segundos.'
                                )
                            }
                        >
                            Enviar aviso de teste
                        </Button>
                    )}
                    {installMode === 'native' && (
                        <Button variant="outline" onClick={() => void promptInstall()}>
                            <Download aria-hidden="true" />
                            Instalar o Followw
                        </Button>
                    )}
                    <output className="px-1 text-xs text-muted-foreground">{message}</output>
                </div>
            )}
        </div>
    );
}

export function HowItWorks({ state }: { state: MonitorState }) {
    const every = state.interval_minutes === 1 ? '1 minuto' : `${state.interval_minutes} minutos`;
    return (
        <div className="flex flex-col gap-5">
            <Card className="gap-2 bg-primary/5 p-4 ring-primary/20">
                <h2 className="text-base font-semibold">Um vigia das turmas lotadas</h2>
                <p className="text-sm text-muted-foreground">
                    Na matrícula extraordinária, quando abre uma vaga na turma que você quer, o
                    Followw manda uma notificação. <strong>Ele não faz a matrícula</strong>: você
                    entra no SIGAA e pede a vaga.
                </p>
            </Card>
            <Group
                icon={Clock}
                tone="bg-primary/10 text-primary"
                title="Como as vagas são conferidas"
                items={[
                    [
                        `A cada ${every}`,
                        'O Followw consulta a página pública de turmas do SIGAA, sem login.'
                    ],
                    [
                        'Só as turmas acompanhadas',
                        'Turma que ninguém escolheu não é consultada. Se várias pessoas querem a mesma, é uma consulta só e todas recebem juntas.'
                    ],
                    [
                        'Quando o aviso sai',
                        'Quando a turma passa de lotada para com vaga, depois de uma segunda leitura. Turma com mais alunos que vagas (71 de 70) continua contando como lotada.'
                    ],
                    [
                        'Se a turma já tiver vaga',
                        'Não há aviso: a tela mostra a situação atual para você pedir direto.'
                    ],
                    [
                        'Se o SIGAA falhar',
                        'Falha de leitura não vira "sem vaga" nem "com vaga". O monitor espera a próxima.'
                    ]
                ]}
            />
            <Group
                icon={EyeOff}
                tone="bg-info/10 text-info"
                title="Por que ninguém sabe quem é você"
                items={[
                    [
                        'Sem login e sem cadastro',
                        'Nada de nome, matrícula, e-mail ou conta do SIGAA.'
                    ],
                    [
                        'Uma caixa separada por turma',
                        'Cada turma tem sua própria chave e seu próprio endereço de aviso. No banco não existe nada que diga que duas turmas são da mesma pessoa, nem para quem administra o sistema.'
                    ],
                    [
                        'Sem data de cadastro e com a ordem embaralhada',
                        'As linhas são regravadas em ordem sorteada, para não dar para juntar pelo momento em que foram criadas.'
                    ],
                    [
                        'Endereço lacrado',
                        'O Followw guarda o endereço de aviso trancado e não tem a chave. Só o carteiro, um serviço separado que não grava nada, abre na hora de enviar.'
                    ],
                    [
                        'Nenhum histórico no banco',
                        'Os cadastros e os cofres ficam fora do diário do banco e dos backups. Se o servidor cair de repente, eles se apagam e o seu aparelho recadastra quando você abrir o monitor.'
                    ],
                    [
                        'Sua lista é cifrada',
                        'Para religar com o código, a lista de turmas fica num cofre que só o seu aparelho consegue abrir.'
                    ]
                ]}
            />
            <Group
                icon={ShieldCheck}
                tone="bg-warning/10 text-warning"
                title="O que isso não cobre"
                items={[
                    [
                        'Serviço de notificação',
                        'Google, Apple, Mozilla ou Microsoft precisam saber para qual aparelho entregar, como em qualquer notificação. O texto vai cifrado.'
                    ],
                    [
                        'A rede enquanto você usa',
                        'Como qualquer site, o servidor recebe seu endereço de rede no momento do pedido. O monitor não grava, mas quem alterasse o sistema em funcionamento poderia observar. O código é aberto para isso ser conferido.'
                    ]
                ]}
            />
            <Group
                icon={KeyRound}
                title="O seu código"
                items={[
                    [
                        'Criado neste aparelho',
                        'Com ele você religa os avisos depois de limpar o navegador ou trocar de aparelho.'
                    ],
                    [
                        'Se perder',
                        'Não há recuperação. Cadastre de novo; o cadastro antigo some no fim do período.'
                    ]
                ]}
            />
            <Group
                icon={Trash2}
                title="Como apagar"
                items={[
                    [
                        'Quando você quiser',
                        'Remova uma turma, use "Apagar meus dados" ou toque em "Parar esta turma" na notificação.'
                    ],
                    [
                        'No fim da extraordinária',
                        'Todos os cadastros, cofres e avisos de todo mundo são apagados.'
                    ]
                ]}
            />
        </div>
    );
}
