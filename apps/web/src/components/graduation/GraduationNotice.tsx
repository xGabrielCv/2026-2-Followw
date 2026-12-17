import { Link } from '@tanstack/react-router';
import { AlertTriangle, ExternalLink } from 'lucide-react';

import { Button, buttonVariants } from '#/components/ui/button';
import {
    Dialog,
    DialogContent,
    DialogDescription,
    DialogFooter,
    DialogHeader,
    DialogTitle
} from '#/components/ui/dialog';
import { cn } from '#/lib/shadcn';

const OFFICIAL_LINKS = [
    { label: 'SIGAA UnB', href: 'https://sig.unb.br/sigaa/' },
    { label: 'SAA UnB', href: 'https://saa.unb.br/' }
] as const;

/** Aviso obrigatório sempre exibido ao abrir o Planejamento de formatura. */
export function GraduationMandatoryDialog({
    open,
    onOpenChange,
    onBack
}: {
    open: boolean;
    onOpenChange: (open: boolean) => void;
    onBack: () => void;
}) {
    return (
        <Dialog open={open} onOpenChange={onOpenChange}>
            <DialogContent className="max-h-[85dvh] gap-4 overflow-y-auto sm:max-w-lg">
                <DialogHeader className="pr-8">
                    <div className="mb-1 inline-flex w-fit items-center gap-1.5 rounded-full bg-warning/15 px-2.5 py-1 text-xs font-semibold text-warning">
                        <AlertTriangle className="size-3.5" aria-hidden="true" />
                        Uso apenas como estimativa
                    </div>
                    <DialogTitle>
                        O planejamento de formatura é uma estimativa, não uma regra oficial
                    </DialogTitle>
                    <DialogDescription>
                        Use estas projeções apenas como direcionamento para organizar seus próximos
                        semestres. Elas não garantem matrícula, integralização ou colação de grau.
                    </DialogDescription>
                </DialogHeader>

                <div className="flex flex-col gap-3 text-sm text-muted-foreground">
                    <div className="rounded-xl border border-warning/30 bg-warning/10 p-3 text-foreground">
                        <p className="font-medium">
                            Cada curso, matriz curricular e PPC da UnB tem regras próprias.
                        </p>
                        <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
                            O planejador considera cargas horárias, pré-requisitos e correquisitos
                            cadastrados no catálogo, mas{' '}
                            <strong className="text-foreground">
                                não consegue validar normas específicas de cada PPC ou matriz
                            </strong>{' '}
                            (ativa ou antiga) — como exigir{' '}
                            <strong className="text-foreground">
                                percentual mínimo de integralização (ex.: 70%) para cursar TCC ou
                                Estágio Supervisionado
                            </strong>
                            , limites próprios de horas complementares/extensão ou autorizações do
                            colegiado. Por isso, o plano pode sugerir cursar TCC, estágio ou formar
                            em um semestre em que seu curso ainda não permite.
                        </p>
                    </div>

                    <ul className="list-disc space-y-1.5 pl-4 text-xs leading-relaxed">
                        <li>
                            A previsão pressupõe oferta regular das turmas, ausência de choques de
                            horário e disponibilidade de vagas no SIGAA.
                        </li>
                        <li>
                            Equivalências específicas, aproveitamentos de extensão e créditos de
                            módulo livre dependem da conferência oficial no histórico e na
                            coordenação.
                        </li>
                    </ul>

                    <div className="flex flex-col gap-2 rounded-xl bg-muted/60 p-3">
                        <p className="text-xs font-semibold text-foreground">
                            Confira sempre as regras oficiais do seu curso e PPC:
                        </p>
                        <div className="flex flex-wrap gap-2">
                            <Link
                                to="/mural-unb"
                                className={cn(
                                    buttonVariants({ variant: 'outline', size: 'sm' }),
                                    'h-8 text-xs'
                                )}
                            >
                                Links oficiais no Mural UnB
                            </Link>
                            {OFFICIAL_LINKS.map((item) => (
                                <a
                                    key={item.href}
                                    href={item.href}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className={cn(
                                        buttonVariants({ variant: 'outline', size: 'sm' }),
                                        'h-8 text-xs'
                                    )}
                                >
                                    {item.label}
                                    <ExternalLink className="size-3" aria-hidden="true" />
                                </a>
                            ))}
                        </div>
                    </div>
                </div>

                <DialogFooter>
                    <Button type="button" variant="outline" onClick={onBack}>
                        Voltar
                    </Button>
                    <Button type="button" onClick={() => onOpenChange(false)}>
                        Continuar
                    </Button>
                </DialogFooter>
            </DialogContent>
        </Dialog>
    );
}

/** Aviso compacto exibido em todas as seções e simuladores de planejamento/integralização. */
export function GraduationEstimateNotice({ className }: { className?: string }) {
    return (
        <aside
            aria-label="Aviso de estimativa"
            className={cn(
                'flex items-start gap-2.5 rounded-xl border border-warning/30 bg-warning/10 p-3 text-xs leading-relaxed text-foreground',
                className
            )}
        >
            <AlertTriangle className="mt-0.5 size-4 shrink-0 text-warning" aria-hidden="true" />
            <p className="min-w-0">
                <strong>Ferramenta de estimativa:</strong> esta projeção não aplica travas próprias
                do PPC da sua matriz (como mínimo de integralização de 70% para <strong>TCC</strong>{' '}
                ou <strong>Estágio Supervisionado</strong>, nem limites internos de extensão e
                complementares). Confira o PPC e a coordenação pelos{' '}
                <a href="/mural-unb" className="font-semibold text-primary underline">
                    links oficiais no Mural UnB
                </a>
                .
            </p>
        </aside>
    );
}
