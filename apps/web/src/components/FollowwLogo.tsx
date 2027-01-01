import { cn } from '#/lib/shadcn';

interface FollowwLogoProps {
    className?: string;
    size?: number;
}

export const FollowwLogo: React.FC<FollowwLogoProps> = ({
    size,
    className = size === undefined ? 'size-16' : undefined
}) => (
    <img
        src="/favicon.svg"
        alt="Logo Followw"
        // quadrada: a proporção guarda o lugar mesmo quando a classe decide o tamanho
        width={size ?? 64}
        height={size ?? 64}
        className={cn('object-contain', className)}
    />
);
