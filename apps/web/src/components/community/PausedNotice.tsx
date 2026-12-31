import type { PausableFeature } from '#/queries/app-config';

const WHAT: Record<PausableFeature, string> = {
    forum: 'Novas publicações e respostas estão pausadas',
    groups: 'O cadastro de grupos está pausado',
    lost_items: 'Novos avisos estão pausados',
    materials: 'O envio de materiais está pausado',
    reports: 'As denúncias estão pausadas',
    reviews: 'Novas avaliações estão pausadas',
    tutorials: 'O envio de guias está pausado'
};

/** Toma o lugar do botão de publicar, para ninguém escrever tudo e só então ser recusado. */
export function PausedNotice({ feature }: { feature: PausableFeature }) {
    return (
        <p className="rounded-xl bg-muted px-3 py-2 text-sm text-muted-foreground">
            {WHAT[feature]} pela moderação por enquanto.
        </p>
    );
}
