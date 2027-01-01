import { Link } from '@tanstack/react-router';
import { Flag, LifeBuoy, ChevronRight } from 'lucide-react';
import { useState } from 'react';

import type { ReportReason, ReportTarget } from '#/queries/community';

import { PausedNotice } from '#/components/community/PausedNotice';
import { TabFilter } from '#/components/TabFilter';
import { Button } from '#/components/ui/button';
import {
    Dialog,
    DialogContent,
    DialogDescription,
    DialogFooter,
    DialogHeader,
    DialogTitle
} from '#/components/ui/dialog';
import { Label } from '#/components/ui/label';
import { Textarea } from '#/components/ui/textarea';
import { cn } from '#/lib/shadcn';
import { useFeaturePaused } from '#/queries/app-config';
import { useReport } from '#/queries/community';

export const REASONS: ReportReason[] = [
    'ofensivo',
    'dados_pessoais',
    'falso',
    'spam',
    'direitos_autorais',
    'outro'
];
/** Pedidos de material têm um motivo só deles e não envolvem direitos autorais nem falsidade. */
export const REQUEST_REASONS: ReportReason[] = [
    'pedido_indevido',
    'ofensivo',
    'dados_pessoais',
    'spam',
    'outro'
];
export const REASON_LABELS: Record<ReportReason, string> = {
    ofensivo: 'Ofensivo',
    dados_pessoais: 'Expõe alguém',
    falso: 'Falso',
    spam: 'Spam',
    direitos_autorais: 'Direitos autorais',
    outro: 'Outro',
    pedido_indevido: 'Pedido indevido'
};

interface ReportButtonProps {
    target: ReportTarget;
    id: string;
    // o que está sendo denunciado, sempre com "este" ou "esta": o rótulo vira "desta avaliação"
    what: string;
    className?: string;
}

const categories = {
    notice: 'lost_item_problem',
    group: 'group_problem',
    post: 'group_problem',
    reply: 'group_problem',
    tutorial: 'help',
    review: 'review_question',
    material: 'material_problem',
    material_request: 'material_problem'
} as const;

/** Alvos em que o botão traz o texto "Denunciar", porque o ícone sozinho passava despercebido. */
const LABELLED_TARGETS = new Set<ReportTarget>(['notice', 'material_request']);

export function CommunitySupport({ target, id }: Pick<ReportButtonProps, 'target' | 'id'>) {
    const notice = target === 'notice';
    return (
        <Link
            to="/suporte"
            search={{ category: categories[target], reference: target + ':' + id }}
            className="flex min-w-0 items-center gap-3 rounded-xl border bg-primary/5 p-3 text-left text-sm transition-colors hover:bg-primary/10 focus-visible:ring-2 focus-visible:ring-ring"
        >
            <LifeBuoy className="size-5 shrink-0 text-primary" aria-hidden="true" />
            <span className="flex min-w-0 flex-1 flex-col gap-1">
                <strong>
                    {notice ? 'Perdi a chave do aviso' : 'Pedir ajuda ou revisão pelo suporte'}
                </strong>
                <span className="text-xs text-muted-foreground">
                    {notice
                        ? 'Solicitar correção ou exclusão manual'
                        : 'Abrir chamado vinculado a este conteúdo'}
                </span>
            </span>
            <ChevronRight className="size-4 shrink-0 text-primary" aria-hidden="true" />
        </Link>
    );
}

export function ReportButton({ target, id, what, className }: ReportButtonProps) {
    const [open, setOpen] = useState(false);
    return (
        <>
            <button
                type="button"
                onClick={() => setOpen(true)}
                className={cn(
                    'inline-flex shrink-0 items-center gap-1 rounded-md px-1.5 py-1 text-xs text-muted-foreground hover:bg-muted hover:text-destructive',
                    className
                )}
                aria-label={`Denunciar ou pedir exclusão d${what}`}
                title="Denunciar ou pedir exclusão"
            >
                <Flag className="size-3.5" aria-hidden="true" />
                {LABELLED_TARGETS.has(target) && 'Denunciar'}
            </button>
            <Dialog open={open} onOpenChange={setOpen}>
                <DialogContent>
                    <DialogHeader>
                        <DialogTitle className="pr-6">Denunciar ou pedir exclusão</DialogTitle>
                        <DialogDescription>
                            A moderação do Followw vai analisar {what}. Sua denúncia é anônima.
                        </DialogDescription>
                    </DialogHeader>
                    {open && (
                        <ReportForm
                            support={<CommunitySupport target={target} id={id} />}
                            target={target}
                            id={id}
                            onDone={() => setOpen(false)}
                        />
                    )}
                </DialogContent>
            </Dialog>
        </>
    );
}

export function ReportForm({
    target,
    id,
    onDone,
    support
}: {
    support?: React.ReactNode;
    target: ReportTarget;
    id: string;
    onDone: () => void;
}) {
    const options = target === 'material_request' ? REQUEST_REASONS : REASONS;
    const [reason, setReason] = useState<ReportReason>(options[0] ?? 'ofensivo');
    const [message, setMessage] = useState('');
    const report = useReport();
    const paused = useFeaturePaused('reports');

    if (report.isSuccess)
        return (
            <div className="flex flex-col gap-3">
                <p className="rounded-xl bg-primary/10 p-3 text-sm">
                    Pedido enviado. A moderação vai analisar e, se for o caso, apagar o conteúdo.
                </p>
                <DialogFooter>
                    <Button onClick={onDone}>Fechar</Button>
                </DialogFooter>
            </div>
        );
    // a pausa que chega no meio não apaga o que a pessoa escreveu: só o envio sai
    if (paused && !message)
        return (
            <div className="flex flex-col gap-3">
                <PausedNotice feature="reports" />
                {support}
            </div>
        );

    return (
        <form
            className="flex flex-col gap-3"
            onSubmit={(event) => {
                event.preventDefault();
                if (report.isPending || paused) return;
                report.mutate({
                    body: {
                        target_type: target,
                        target_id: id,
                        reason,
                        message: message.trim() || null
                    }
                });
            }}
        >
            <div className="flex flex-col gap-1">
                <span className="text-sm font-medium">Motivo</span>
                <TabFilter
                    label="Motivo"
                    value={reason}
                    options={options}
                    labels={REASON_LABELS}
                    onChange={setReason}
                    className="flex-wrap"
                />
            </div>
            {target === 'material_request' && (
                <p className="text-sm text-muted-foreground">
                    &quot;Pedido indevido&quot; vale para pedido repetido, de outra matéria ou que
                    pede o que não pode ser enviado. A moderação pode apagar o pedido.
                </p>
            )}
            {target === 'notice' ? (
                <p className="text-sm text-muted-foreground">
                    A equipe poderá conferir o aviso e as fotos.
                </p>
            ) : (
                <div className="flex flex-col gap-2">
                    <Label htmlFor="report-message">Explique (opcional)</Label>
                    <Textarea
                        id="report-message"
                        value={message}
                        maxLength={500}
                        placeholder="Descreva o problema sem incluir dados pessoais."
                        onChange={(event) => setMessage(event.target.value)}
                    />
                </div>
            )}
            {report.isError && (
                <p role="alert" className="text-xs text-destructive">
                    Não foi possível enviar. Tente novamente.
                </p>
            )}
            {paused && <PausedNotice feature="reports" />}
            {support}
            <DialogFooter>
                <Button type="button" variant="ghost" onClick={onDone}>
                    Cancelar
                </Button>
                <Button type="submit" variant="destructive" disabled={report.isPending || paused}>
                    {report.isPending ? 'Enviando...' : 'Enviar pedido'}
                </Button>
            </DialogFooter>
        </form>
    );
}
