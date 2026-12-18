import { Link, type LinkProps } from '@tanstack/react-router';
import { ChevronRight } from 'lucide-react';

import { cn } from '#/lib/shadcn';
import { useAppConfig } from '#/queries/app-config';

/** Grade dos cartões: todos do mesmo tamanho; compacta (padrão) corta a descrição em 2 linhas. */
export function useCardGrid() {
    const { compactCards } = useAppConfig();
    return {
        className: 'grid auto-rows-fr grid-cols-2 gap-3 desk:grid-cols-3',
        'data-compact': compactCards ? 'true' : 'false'
    } as const;
}

export function MenuCard({
    link,
    icon,
    tone,
    title,
    description
}: {
    link: LinkProps;
    icon: React.ReactNode;
    tone: string;
    title: string;
    description: string;
}) {
    return (
        <Link {...link} className={CARD_CLASS}>
            <CardBody icon={icon} tone={tone} title={title} description={description} />
        </Link>
    );
}

export const CARD_CLASS =
    'group flex min-w-0 flex-col gap-3 rounded-2xl bg-card p-4 in-data-[compact=true]:gap-2 in-data-[compact=true]:min-h-36 in-data-[compact=true]:p-3 text-left shadow-card ring-1 ring-foreground/8 transition-colors outline-none hover:ring-primary/40 focus-visible:ring-2 focus-visible:ring-ring';

export function CardBody({
    icon,
    tone,
    title,
    description,
    showChevron = true,
    descriptionId
}: {
    icon: React.ReactNode;
    tone: string;
    title: string;
    description: string;
    showChevron?: boolean;
    descriptionId?: string;
}) {
    return (
        <>
            <span className="flex items-center justify-between">
                <span className={cn('flex size-10 items-center justify-center rounded-xl', tone)}>
                    {icon}
                </span>
                {showChevron && (
                    <ChevronRight
                        className="size-4 text-muted-foreground transition-transform group-hover:translate-x-0.5 group-hover:text-primary"
                        aria-hidden="true"
                    />
                )}
            </span>
            <span className="flex flex-col gap-1">
                <span className="text-sm leading-tight font-semibold wrap-anywhere in-data-[compact=true]:line-clamp-2">
                    {title}
                </span>
                <span
                    id={descriptionId}
                    title={description}
                    className="text-xs wrap-anywhere text-muted-foreground in-data-[compact=true]:line-clamp-2"
                >
                    {description}
                </span>
            </span>
        </>
    );
}
