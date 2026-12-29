import { useQuery } from '@tanstack/react-query';
import { ListTree } from 'lucide-react';

import { TileContent, tileClass } from '#/components/curriculum/FlowTile';
import { cn } from '#/lib/shadcn';
import { curriculumQueryOptions } from '#/queries/curriculum';

/** Troca a matriz exibida, só para consulta; a automática continua valendo no resto do app. */
export function MatrixPicker({
    courseId,
    entrySemester,
    totalWorkload,
    latestActive,
    matrixId,
    onChange
}: {
    courseId: number;
    entrySemester: string;
    totalWorkload?: number | null;
    latestActive?: boolean;
    matrixId?: number;
    onChange: (id?: number) => void;
}) {
    const automatic = useQuery(
        curriculumQueryOptions(courseId, entrySemester, undefined, totalWorkload, latestActive)
    ).data;
    const others = automatic?.alternatives ?? [];
    if (!automatic || others.length === 0) return null;
    const chosen = others.find((option) => option.sigaa_id === matrixId);
    const current = chosen ?? automatic;
    return (
        <label className={cn(tileClass('amber'), 'relative cursor-pointer')}>
            <TileContent
                tone="amber"
                icon={ListTree}
                title="Trocar matriz"
                detail={`${current.code} (${current.valid_from})${chosen ? ' · só consulta' : ' · automática'}`}
            />
            {/* a lista nativa cobre o cartão inteiro */}
            <select
                aria-label="Matriz para consulta"
                className="absolute inset-0 size-full cursor-pointer opacity-0"
                value={matrixId ?? ''}
                onChange={(event) => onChange(Number(event.target.value) || undefined)}
            >
                <option value="">
                    Automática · {automatic.code} ({automatic.valid_from})
                </option>
                {others.map((option) => (
                    <option key={option.sigaa_id} value={option.sigaa_id}>
                        {option.code} ({option.valid_from}){option.active === false && ' · Inativa'}
                    </option>
                ))}
            </select>
        </label>
    );
}
