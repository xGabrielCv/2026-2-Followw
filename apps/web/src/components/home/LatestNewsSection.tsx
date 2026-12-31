import type { Components } from 'react-markdown';

import { useQuery } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { useEffect, useState } from 'react';
import ReactMarkdown from 'react-markdown';

import type { ClassroomNews } from '#/queries/posts';

import { ErrorCard, SIGAA_DOWN_MESSAGE, StaleDataNotice } from '#/components/ErrorState';
import { LoadingText } from '#/components/LoadingText';
import { SectionHeader } from '#/components/SectionHeader';
import { Badge } from '#/components/ui/badge';
import { Button } from '#/components/ui/button';
import { Card, CardContent } from '#/components/ui/card';
import { postDateLabel } from '#/lib/classroom-posts';
import { afterShowing, seenNewsStore } from '#/lib/seen-news';
import { latestNewsQueryOptions } from '#/queries/posts';

const previewComponents: Components = { p: ({ children }) => <span>{children} </span> };

export function LatestNewsSection({ registration }: { registration: string }) {
    return (
        <section aria-label="Últimas notícias">
            <SectionHeader title="Últimas notícias" />
            <div className="flex flex-col gap-2">
                <LatestNews registration={registration} />
            </div>
        </section>
    );
}

function LatestNews({ registration }: { registration: string }) {
    const feed = useQuery(latestNewsQueryOptions);

    if (feed.isPending)
        return (
            <NewsMessage>
                <LoadingText>Carregando notícias...</LoadingText>
            </NewsMessage>
        );
    if (feed.isLoadingError)
        return <ErrorCard message={SIGAA_DOWN_MESSAGE} onRetry={() => void feed.refetch()} />;

    const { items } = feed.data;
    return (
        <>
            {feed.isError ? (
                <StaleDataNotice subject="as notícias e os prazos" />
            ) : (
                feed.data.partial && (
                    <output className="block text-sm text-muted-foreground">
                        Uma ou mais turmas não responderam. Pode faltar alguma notícia ou prazo.
                    </output>
                )
            )}
            {items.length > 0 ? (
                <NewsCarousel registration={registration} news={items} />
            ) : (
                <NewsMessage>
                    {feed.isFetching ? (
                        <LoadingText>Buscando notícias das turmas...</LoadingText>
                    ) : (
                        'Nenhuma notícia por enquanto.'
                    )}
                </NewsMessage>
            )}
        </>
    );
}

function NewsMessage({ children }: { children: React.ReactNode }) {
    return (
        <Card size="sm">
            <CardContent className="text-sm text-muted-foreground">{children}</CardContent>
        </Card>
    );
}

const newsKey = ({ classroom, post }: ClassroomNews) => `${classroom.id}:${post.id}`;

/** As notícias que ainda não tinham passado na tela quando a Início abriu. */
function useUnseenNews(registration: string, news: ClassroomNews[], shown: ClassroomNews) {
    const store = seenNewsStore(registration);
    // a foto do começo: a marca não some no meio da leitura
    const [seen] = useState(() => store.getSnapshot());
    const current = news.map(newsKey);
    const shownKey = newsKey(shown);
    const list = current.join('\n');
    useEffect(() => {
        const before = store.getSnapshot();
        const next = afterShowing(before, list.split('\n'), shownKey);
        if (next !== before) store.set(next);
    }, [store, list, shownKey]);
    return seen.length > 0 && !seen.includes(shownKey);
}

function NewsCarousel({ registration, news }: { registration: string; news: ClassroomNews[] }) {
    const [index, setIndex] = useState(0);
    const [hovered, setHovered] = useState(false);
    const [focused, setFocused] = useState(false);
    const count = news.length;
    const active = index % count;
    const unseen = useUnseenNews(registration, news, news[active]);

    useEffect(() => {
        if (count < 2 || hovered || focused) return undefined;
        const timer = setInterval(() => setIndex((current) => (current + 1) % count), 5000);
        return () => clearInterval(timer);
    }, [count, hovered, focused]);

    return (
        <Card
            as="section"
            size="sm"
            className="relative isolate gap-0 overflow-clip py-0"
            aria-roledescription="carrossel"
            aria-label="Notícias recentes das turmas"
            onMouseEnter={() => setHovered(true)}
            onMouseLeave={() => setHovered(false)}
            onFocusCapture={() => setFocused(true)}
            onBlurCapture={(event) => {
                if (!event.currentTarget.contains(event.relatedTarget)) setFocused(false);
            }}
        >
            <div aria-live={hovered || focused ? 'polite' : 'off'} aria-atomic="true">
                <NewsContent key={newsKey(news[active])} item={news[active]} unseen={unseen} />
            </div>
            {count > 1 && (
                <div className="flex items-center justify-end border-t border-border bg-muted/40 px-4 py-1">
                    <div className="flex items-center gap-1">
                        <Button
                            variant="ghost"
                            size="icon-sm"
                            aria-label="Notícia anterior"
                            onClick={() => setIndex((active + count - 1) % count)}
                        >
                            <ChevronLeft aria-hidden="true" />
                        </Button>
                        <span className="text-xs text-muted-foreground tabular-nums">
                            {active + 1} / {count}
                        </span>
                        <Button
                            variant="ghost"
                            size="icon-sm"
                            aria-label="Próxima notícia"
                            onClick={() => setIndex((active + 1) % count)}
                        >
                            <ChevronRight aria-hidden="true" />
                        </Button>
                    </div>
                </div>
            )}
        </Card>
    );
}

function NewsContent({
    item: { classroom, post },
    unseen
}: {
    item: ClassroomNews;
    unseen: boolean;
}) {
    const date = postDateLabel(post);
    return (
        <div className="relative flex h-32 flex-col gap-2 overflow-hidden px-4 py-3">
            <Link
                to="/turmas/$id"
                params={{ id: classroom.id }}
                search={{ tab: 'posts' }}
                aria-label={`${post.title} — ver postagens de ${classroom.subject.name}`}
                className="absolute inset-0 transition-colors hover:bg-primary/5 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring"
            />
            <div className="pointer-events-none relative flex items-baseline justify-between gap-3 text-xs text-muted-foreground">
                <span className="min-w-0 flex-1 truncate font-medium text-primary">
                    {classroom.subject.name}
                </span>
                {unseen && <Badge className="shrink-0">Nova</Badge>}
                {date && <span className="shrink-0 tabular-nums">{date}</span>}
            </div>
            <h3 className="pointer-events-none relative line-clamp-1 text-sm font-semibold wrap-anywhere">
                {post.title}
            </h3>
            <div className="pointer-events-none relative line-clamp-2 text-sm text-muted-foreground">
                {post.content?.trim() ? (
                    <ReactMarkdown
                        skipHtml
                        allowedElements={['p', 'br']}
                        unwrapDisallowed
                        components={previewComponents}
                    >
                        {post.content}
                    </ReactMarkdown>
                ) : (
                    'Clique para ler mais.'
                )}
            </div>
        </div>
    );
}
