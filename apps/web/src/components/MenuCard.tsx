import { Link, type LinkProps } from '@tanstack/react-router';
import { ChevronRight } from 'lucide-react';

import { cn } from '#/lib/shadcn';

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
    'group flex min-w-0 flex-col gap-3 rounded-2xl bg-card p-4 text-left shadow-card ring-1 ring-foreground/8 transition-colors outline-none hover:ring-primary/40 focus-visible:ring-2 focus-visible:ring-ring';

export function CardBody({
    icon,
    tone,
    title,
    description
}: {
    icon: React.ReactNode;
    tone: string;
    title: string;
    description: string;
}) {
    return (
        <>
            <span className="flex items-center justify-between">
                <span className={cn('flex size-10 items-center justify-center rounded-xl', tone)}>
                    {icon}
                </span>
                <ChevronRight
                    className="size-4 text-muted-foreground transition-transform group-hover:translate-x-0.5 group-hover:text-primary"
                    aria-hidden="true"
                />
            </span>
            <span className="flex flex-col gap-1">
                <span className="text-sm leading-tight font-semibold">{title}</span>
                <span className="text-xs wrap-anywhere text-muted-foreground">{description}</span>
            </span>
        </>
    );
}
