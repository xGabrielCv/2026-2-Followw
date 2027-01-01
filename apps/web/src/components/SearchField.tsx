import { Search } from 'lucide-react';

import { Input } from '#/components/ui/input';
import { cn } from '#/lib/shadcn';

interface SearchFieldProps extends Omit<React.ComponentProps<typeof Input>, 'type'> {
    // com lista de sugestões, o campo é de texto: o de busca não pode se anunciar como lista
    type?: 'search' | 'text';
    // no lugar da lupa, quando a mesma tela tem mais de uma busca
    icon?: React.ReactNode;
}

/** Caixa de busca das páginas: a lupa dentro do campo, no mesmo tamanho em todas. */
export function SearchField({ icon, className, ...props }: SearchFieldProps) {
    return (
        <div className="relative w-full min-w-0">
            <span
                className="pointer-events-none absolute top-1/2 left-3.5 -translate-y-1/2 text-muted-foreground [&_svg]:size-5"
                aria-hidden="true"
            >
                {icon ?? <Search />}
            </span>
            <Input
                type="search"
                className={cn('h-11 bg-card pl-10 text-sm', className)}
                {...props}
            />
        </div>
    );
}
