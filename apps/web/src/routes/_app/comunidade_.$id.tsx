import { useQuery, useSuspenseQuery } from '@tanstack/react-query';
import { createFileRoute, useHydrated } from '@tanstack/react-router';

import { Conversation } from '#/components/community/Conversation';
import { ErrorCard, ErrorState, StaleDataNotice } from '#/components/ErrorState';
import { BackHeader } from '#/components/HeaderBar';
import { LoadingText } from '#/components/LoadingText';
import { forumPostQueryOptions } from '#/queries/community';
import { meQueryOptions } from '#/queries/me';

export const Route = createFileRoute('/_app/comunidade_/$id')({
    head: () => ({ meta: [{ title: 'Conversa | Followw' }] }),
    staticData: {
        header: () => <BackHeader to="/comunidade" title="Conversa" />
    },
    errorComponent: ErrorState,
    component: PostPage
});

function PostPage() {
    const { id } = Route.useParams();
    const { data: user } = useSuspenseQuery(meQueryOptions);
    const post = useQuery(forumPostQueryOptions(id));
    // o cache pode chegar antes de a página hidratar; o SSR não o tem
    const hydrated = useHydrated();
    if (!hydrated || post.isPending) return <LoadingText>Carregando conversa...</LoadingText>;
    if (post.isLoadingError)
        return (
            <ErrorCard
                message="Conversa não encontrada ou indisponível."
                onRetry={() => post.refetch()}
            />
        );
    return (
        <>
            {post.isError && <StaleDataNotice subject="esta conversa" className="mb-3" />}
            <Conversation post={post.data} canEdit={Boolean(user)} />
        </>
    );
}
