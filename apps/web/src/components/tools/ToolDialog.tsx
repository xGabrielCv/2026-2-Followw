import { CheckCircle2, ExternalLink, Info, ShieldCheck, XCircle } from 'lucide-react';

import { GitHubIcon } from '#/components/GitHubLink';
import { Button, buttonVariants } from '#/components/ui/button';
import {
    Dialog,
    DialogContent,
    DialogDescription,
    DialogFooter,
    DialogHeader,
    DialogTitle
} from '#/components/ui/dialog';

export interface ToolInfo {
    title: string;
    summary: string;
    does: string[];
    doesNot: string[];
    stores: string;
    retention?: string;
    note?: {
        title: string;
        body: string;
    };
    openLabel: string;
    // sem link configurado no admin, o botão de abrir fica desabilitado
    href: string | null;
    // link opcional para o repositório do projeto no GitHub (configurado no admin)
    githubLabel?: string;
    githubHref?: string | null;
}

export const TOOLS: Record<'automatricula' | 'monitor', Omit<ToolInfo, 'href' | 'githubHref'>> = {
    automatricula: {
        title: 'Automatrícula UnB',
        summary:
            'Projeto aberto (SIGAA Sniper) que acompanha as turmas que você escolher na matrícula extraordinária e avisa quando abre vaga, ou tenta a matrícula por você.',
        does: [
            'Roda no seu computador (Windows), com interface web local, janela ou terminal.',
            'Começa só monitorando e com teste sem matricular (DRY RUN) ligado.',
            'Avisa por Telegram, ntfy, e-mail, Windows ou alarme, como você configurar.'
        ],
        doesNot: [
            'Não é do Followw nem da UnB: é um projeto separado, de código aberto.',
            'Não manda sua senha para nenhum servidor além do próprio SIGAA.',
            'Não deve ser usado para burlar filas, regras ou limites do SIGAA.'
        ],
        stores: 'Suas credenciais e o histórico das execuções ficam só no seu computador, com dados pessoais mascarados nos registros. O uso é por sua conta e risco.',
        openLabel: 'Abrir repositório'
    },
    monitor: {
        title: 'Monitor de vagas (Telegram)',
        summary:
            'Bot gratuito no Telegram que avisa você assim que surge uma vaga nas turmas desejadas durante a matrícula extraordinária.',
        does: [
            'Acompanha periodicamente as vagas públicas das turmas que você escolher.',
            'Envia uma notificação no seu Telegram assim que uma vaga fica disponível.'
        ],
        doesNot: [
            'Não pede matrícula nem senha do SIGAA.',
            'Não realiza a matrícula por você: quando o aviso chegar, você mesmo se matricula no SIGAA.',
            'Não é um serviço oficial da UnB; é uma ferramenta independente da comunidade.'
        ],
        stores: 'Para enviar avisos, o bot usa as turmas que você escolher acompanhar e o identificador do seu chat no Telegram.',
        retention:
            'Ao final da matrícula extraordinária, use /apagar_dados no bot para excluir o identificador do seu chat. A exclusão é feita pelo bot.',
        note: {
            title: 'Sem sobrecarga para a UnB',
            body: 'O bot não sobrecarrega os servidores da UnB. Pelo contrário: em vez de dezenas de estudantes atualizando o SIGAA ao mesmo tempo, ele faz uma única consulta compartilhada e avisa todos os interessados de uma vez.'
        },
        openLabel: 'Abrir no Telegram',
        githubLabel: 'Ver projeto no GitHub'
    }
};

/** Explica a ferramenta antes de sair do Followw: o que faz, o que não faz e o que guarda. */
export function ToolDialog({
    tool,
    open,
    onOpenChange
}: {
    tool: ToolInfo;
    open: boolean;
    onOpenChange: (open: boolean) => void;
}) {
    return (
        <Dialog open={open} onOpenChange={onOpenChange}>
            <DialogContent>
                <ToolDialogBody tool={tool} onClose={() => onOpenChange(false)} />
            </DialogContent>
        </Dialog>
    );
}

export function ToolDialogBody({ tool, onClose }: { tool: ToolInfo; onClose: () => void }) {
    return (
        <>
            <DialogHeader>
                <DialogTitle>{tool.title}</DialogTitle>
                <DialogDescription>{tool.summary}</DialogDescription>
            </DialogHeader>
            <div className="flex flex-col gap-3 text-sm">
                <ToolList title="O que faz" items={tool.does} icon="ok" />
                <ToolList title="O que não faz" items={tool.doesNot} icon="no" />
                <div className="flex gap-2 rounded-xl bg-primary/5 p-3">
                    <ShieldCheck className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden />
                    <p>
                        <span className="font-semibold">O que guarda: </span>
                        <span className="text-muted-foreground">{tool.stores}</span>
                        {tool.retention && <strong className="mt-2 block">{tool.retention}</strong>}
                    </p>
                </div>
                {tool.note && (
                    <div className="flex gap-2 rounded-xl bg-info/10 p-3">
                        <Info className="mt-0.5 size-4 shrink-0 text-info" aria-hidden />
                        <p>
                            <span className="font-semibold">{tool.note.title}: </span>
                            <span className="text-muted-foreground">{tool.note.body}</span>
                        </p>
                    </div>
                )}
            </div>
            <DialogFooter
                className={
                    tool.githubLabel
                        ? 'flex-row flex-wrap items-center justify-between gap-2'
                        : undefined
                }
            >
                {tool.githubLabel &&
                    (tool.githubHref && /^https?:\/\//i.test(tool.githubHref) ? (
                        <a
                            href={tool.githubHref}
                            target="_blank"
                            rel="external noopener noreferrer"
                            aria-label={tool.githubLabel}
                            title={tool.githubLabel}
                            className={buttonVariants({ variant: 'outline', size: 'icon' })}
                            onClick={onClose}
                        >
                            <GitHubIcon className="size-4" />
                        </a>
                    ) : (
                        <Button
                            variant="outline"
                            size="icon"
                            disabled
                            aria-label={tool.githubLabel}
                            title={tool.githubLabel}
                        >
                            <GitHubIcon className="size-4" />
                        </Button>
                    ))}
                <div className={tool.githubLabel ? 'ml-auto flex items-center gap-2' : 'contents'}>
                    <Button variant="outline" onClick={onClose}>
                        Voltar
                    </Button>
                    {tool.href && /^https?:\/\//i.test(tool.href) ? (
                        <a
                            href={tool.href}
                            target="_blank"
                            rel="external noopener noreferrer"
                            className={buttonVariants()}
                            onClick={onClose}
                        >
                            {tool.openLabel}
                            <ExternalLink aria-hidden />
                        </a>
                    ) : (
                        <Button disabled>{tool.openLabel}</Button>
                    )}
                </div>
            </DialogFooter>
        </>
    );
}

function ToolList({ title, items, icon }: { title: string; items: string[]; icon: 'ok' | 'no' }) {
    const Icon = icon === 'ok' ? CheckCircle2 : XCircle;
    return (
        <section>
            <h3 className="mb-1 font-semibold">{title}</h3>
            <ul className="flex flex-col gap-1">
                {items.map((item) => (
                    <li key={item} className="flex gap-2 text-muted-foreground">
                        <Icon
                            className={
                                icon === 'ok'
                                    ? 'mt-0.5 size-4 shrink-0 text-primary'
                                    : 'mt-0.5 size-4 shrink-0 text-destructive'
                            }
                            aria-hidden
                        />
                        {item}
                    </li>
                ))}
            </ul>
        </section>
    );
}
