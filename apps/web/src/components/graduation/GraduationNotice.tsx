import type { ReactNode } from 'react';

import { Link } from '@tanstack/react-router';
import { AlertTriangle, ChevronDown, ExternalLink } from 'lucide-react';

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
    {
        label: 'PPCs e Matrizes (SIGAA Público)',
        href: 'https://sigaa.unb.br/sigaa/public/curso/lista.jsf?aba=p-ensino&nivel=G'
    },
    { label: 'Normas de Graduação (DEG)', href: 'https://deg.unb.br/legislacoes-estudante/' },
    { label: 'SIGAA UnB', href: 'https://sig.unb.br/sigaa/' },
    { label: 'SAA UnB', href: 'https://saa.unb.br/' }
] as const;

let graduationNoticeAcknowledged = false;

export function hasAcknowledgedGraduationNotice(): boolean {
    return graduationNoticeAcknowledged;
}

export function acknowledgeGraduationNotice(): void {
    graduationNoticeAcknowledged = true;
}

export function resetGraduationNoticeVisit(): void {
    graduationNoticeAcknowledged = false;
}

/** Aviso obrigatório ao entrar no Planejamento de formatura (não reabre entre sub-opções). */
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
                            (ativa ou antiga) —{' '}
                            <strong className="text-foreground">
                                por exemplo, exigir percentual mínimo de integralização (como 70%)
                                para cursar TCC ou Estágio Supervisionado
                            </strong>
                            , limites próprios de horas complementares/extensão ou autorizações do
                            colegiado. Esses critérios variam de acordo com cada curso, e o plano
                            pode sugerir cursar TCC, estágio ou formar em um semestre em que seu PPC
                            ainda não permite.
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

const ESTIMATE_LIMITS = (
    <>
        esta projeção não aplica travas próprias do PPC da sua matriz (por exemplo, mínimo de
        integralização como 70% para <strong>TCC</strong> ou <strong>Estágio Supervisionado</strong>
        , nem limites internos de extensão e complementares), pois essas regras{' '}
        <strong>variam conforme cada curso</strong>. Confira o PPC pelos{' '}
        <a href="/mural-unb" className="font-semibold text-primary underline">
            links oficiais no Mural UnB
        </a>
        .
    </>
);

/** O aviso dentro de cada seção: quem chega ali já o leu por inteiro na entrada do planejamento. */
export function SectionEstimateNotice() {
    return (
        <aside aria-label="Aviso de estimativa">
            <details className="group/notice rounded-xl border border-warning/30 bg-warning/10 px-3 py-2 text-xs leading-relaxed text-foreground">
                <summary className="flex cursor-pointer list-none items-center gap-2 rounded-lg outline-none focus-visible:ring-3 focus-visible:ring-ring/50 [&::-webkit-details-marker]:hidden">
                    <AlertTriangle className="size-4 shrink-0 text-warning" aria-hidden="true" />
                    <span className="min-w-0 flex-1">
                        <strong>É uma estimativa.</strong> Veja o que ela não considera.
                    </span>
                    <ChevronDown
                        className="size-4 shrink-0 text-muted-foreground transition-transform group-open/notice:rotate-180"
                        aria-hidden="true"
                    />
                </summary>
                <p className="mt-1 pl-6 first-letter:uppercase">{ESTIMATE_LIMITS}</p>
            </details>
        </aside>
    );
}

/** Aviso completo, na entrada do planejamento e nos simuladores. */
export function GraduationEstimateNotice({
    className,
    children
}: {
    className?: string;
    children?: ReactNode;
}) {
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
                {children ?? (
                    <>
                        <strong>Ferramenta de estimativa:</strong> {ESTIMATE_LIMITS}
                    </>
                )}
            </p>
        </aside>
    );
}
