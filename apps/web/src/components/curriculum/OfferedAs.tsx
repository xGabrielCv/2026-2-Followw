import type { FlowSubject } from '#/lib/curriculum/types';

/** Numa matriz antiga a matéria pode ter saído de oferta: mostra o código que hoje vale por ela. */
export function OfferedAs({ subject }: { subject: Pick<FlowSubject, 'offered_as'> }) {
    const others = subject.offered_as;
    if (!others?.length) return null;
    return (
        <span className="block text-xs text-primary">
            Turmas hoje em {others.map((other) => other.code).join(' ou ')}
        </span>
    );
}
