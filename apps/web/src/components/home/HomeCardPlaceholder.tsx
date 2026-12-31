import { useRecapCardOpen } from '#/lib/recap/use-recap-open';
import { useWrappedOpen } from '#/lib/wrapped/use-wrapped-open';

/** O lugar do cartão do Wrapped ou do recap enquanto as turmas chegam: ele não empurra a Início. */
export function HomeCardSpace() {
    return (
        <div aria-hidden="true" className="@container">
            <div className="h-61 rounded-3xl bg-muted motion-safe:animate-pulse @xl:h-76" />
        </div>
    );
}

export function HomeCardPlaceholder() {
    const wrapped = useWrappedOpen();
    const recap = useRecapCardOpen();
    return wrapped || recap ? <HomeCardSpace /> : null;
}
