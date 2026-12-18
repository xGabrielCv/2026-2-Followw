import { cn } from 'cn';
import { ExternalLink, HelpCircle } from 'lucide-react';
import { useState } from 'react';

import type { HelpTopic } from '#/lib/help-topics';

import { Button, buttonVariants } from '#/components/ui/button';
import {
    Dialog,
    DialogContent,
    DialogDescription,
    DialogFooter,
    DialogHeader,
    DialogTitle
} from '#/components/ui/dialog';

export function HelpHintBody({ topic, onClose }: { topic: HelpTopic; onClose: () => void }) {
    return (
        <>
            <DialogHeader>
                <DialogTitle className="pr-6 text-base leading-snug">{topic.title}</DialogTitle>
                <DialogDescription className="text-sm leading-relaxed text-foreground/90">
                    {topic.summary}
                </DialogDescription>
            </DialogHeader>

            <div className="flex flex-col gap-3 text-sm">
                {topic.formula && (
                    <div className="rounded-lg border border-border/70 bg-muted/40 px-3 py-2">
                        <p className="text-[11px] font-semibold tracking-wider text-muted-foreground uppercase">
                            Fórmula
                        </p>
                        <p className="mt-0.5 font-mono text-xs leading-relaxed break-words text-foreground">
                            {topic.formula}
                        </p>
                    </div>
                )}

                {topic.unit && (
                    <div className="flex flex-col gap-0.5">
                        <span className="text-xs font-semibold text-muted-foreground">
                            Unidade / Escala
                        </span>
                        <span className="text-sm text-foreground">{topic.unit}</span>
                    </div>
                )}

                {topic.source && (
                    <div className="flex flex-col gap-0.5">
                        <span className="text-xs font-semibold text-muted-foreground">
                            Período / Fonte
                        </span>
                        <span className="text-sm text-foreground">{topic.source}</span>
                    </div>
                )}

                {topic.limitations && (
                    <div className="rounded-lg border border-warning/30 bg-warning/10 px-3 py-2 text-xs leading-relaxed text-foreground">
                        <span className="font-semibold text-warning">Limitações e cuidados: </span>
                        {topic.limitations}
                    </div>
                )}
            </div>

            <DialogFooter className="gap-2 sm:justify-between">
                {topic.officialUrl && topic.officialUrl.startsWith('https://') ? (
                    <a
                        href={topic.officialUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className={buttonVariants({ variant: 'outline', size: 'sm' })}
                    >
                        {topic.officialLabel ?? 'Referência oficial'}
                        <ExternalLink className="size-3.5" aria-hidden="true" />
                    </a>
                ) : (
                    <span />
                )}
                <Button type="button" size="sm" onClick={onClose}>
                    Entendi
                </Button>
            </DialogFooter>
        </>
    );
}

export function HelpHint({
    topic,
    compact = false,
    className
}: {
    topic: HelpTopic;
    compact?: boolean;
    className?: string;
}) {
    const [open, setOpen] = useState(false);

    return (
        <>
            <button
                type="button"
                onClick={(e) => {
                    e.stopPropagation();
                    setOpen(true);
                }}
                aria-label={`Ajuda sobre ${topic.title}`}
                aria-expanded={open}
                title={`${topic.title}: ${topic.summary}`}
                className={cn(
                    'inline-flex shrink-0 items-center justify-center rounded-full text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:ring-2 focus-visible:ring-primary/50 focus-visible:outline-none',
                    compact ? 'size-8' : 'size-9',
                    className
                )}
            >
                <HelpCircle className={compact ? 'size-3.5' : 'size-4'} aria-hidden="true" />
            </button>

            <Dialog open={open} onOpenChange={setOpen}>
                <DialogContent className="max-h-[85vh] overflow-y-auto sm:max-w-lg">
                    <HelpHintBody topic={topic} onClose={() => setOpen(false)} />
                </DialogContent>
            </Dialog>
        </>
    );
}
