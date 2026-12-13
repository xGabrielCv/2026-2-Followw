import { ChevronLeft, ChevronRight } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';

import { Button } from '#/components/ui/button';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '#/components/ui/dialog';
import { noticePhoto } from '#/queries/lost-items';

export function LostItemPhotos({
    id,
    count,
    name,
    preview = false
}: {
    id: string;
    count: number;
    name: string;
    preview?: boolean;
}) {
    const [expanded, setExpanded] = useState(false);
    const [position, setPosition] = useState(1);
    const [url, setUrl] = useState('');
    const [failed, setFailed] = useState(false);
    const frame = useRef<HTMLDivElement>(null);
    useEffect(() => {
        const node = frame.current;
        if (!node) return undefined;
        const controller = new AbortController();
        let source = '';
        const observer = new IntersectionObserver(
            (entries) => {
                if (!entries.some((e) => e.isIntersecting)) return;
                observer.disconnect();
                void noticePhoto(id, position, controller.signal)
                    .then((blob) => {
                        if (controller.signal.aborted) return undefined;
                        source = URL.createObjectURL(blob);
                        return setUrl(source);
                    })
                    .catch(() => {
                        if (!controller.signal.aborted) setFailed(true);
                    });
            },
            { rootMargin: '300px' }
        );
        observer.observe(node);
        return () => {
            observer.disconnect();
            controller.abort();
            if (source) URL.revokeObjectURL(source);
        };
    }, [id, position]);
    const origin = useRef<{ x: number; y: number } | null>(null);
    const dragged = useRef(false);
    function go(n: number) {
        const target = ((n - 1 + count) % count) + 1;
        if (target === position) return;
        setFailed(false);
        setUrl('');
        setPosition(target);
    }
    const swipe = {
        onTouchStart: (event: React.TouchEvent) => {
            dragged.current = false;
            const point = event.touches[0];
            origin.current =
                point && event.touches.length === 1 ? { x: point.clientX, y: point.clientY } : null;
        },
        onTouchEnd: (event: React.TouchEvent) => {
            const first = origin.current;
            origin.current = null;
            const end = event.changedTouches[0];
            if (!first || !end || count < 2) return;
            const dx = end.clientX - first.x;
            if (Math.abs(dx) < 40 || Math.abs(dx) < Math.abs(end.clientY - first.y) * 1.5) return;
            dragged.current = true;
            go(position + (dx < 0 ? 1 : -1));
        },
        onKeyDown: (event: React.KeyboardEvent) => {
            if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
                event.preventDefault();
                go(position + (event.key === 'ArrowRight' ? 1 : -1));
            }
        }
    };
    const controls = count > 1 && (
        <div className="flex flex-wrap items-center justify-center gap-1">
            <Button
                size="icon"
                variant="outline"
                aria-label="Foto anterior"
                onClick={() => go(position - 1)}
            >
                <ChevronLeft />
            </Button>
            {Array.from({ length: count }, (_, i) => i + 1).map((n) => (
                <Button
                    size="icon"
                    key={n}
                    variant={n === position ? 'secondary' : 'ghost'}
                    aria-pressed={n === position}
                    aria-label={'Foto ' + n}
                    onClick={() => go(n)}
                >
                    {n}
                </Button>
            ))}
            <Button
                size="icon"
                variant="outline"
                aria-label="Próxima foto"
                onClick={() => go(position + 1)}
            >
                <ChevronRight />
            </Button>
        </div>
    );
    const image = url ? (
        <img className="size-full object-contain" src={url} alt={name + ' · foto ' + position} />
    ) : failed ? (
        'Imagem indisponível'
    ) : (
        'Carregando foto…'
    );
    if (preview)
        return (
            <div ref={frame} className="relative h-36 overflow-hidden rounded-xl bg-muted text-sm">
                {image}
                <span className="absolute right-2 bottom-2 rounded-full bg-background px-2 py-1 text-xs">
                    {count} {count === 1 ? 'foto' : 'fotos'}
                </span>
            </div>
        );
    return (
        <div ref={frame} className="flex flex-col gap-2">
            <button
                type="button"
                {...swipe}
                className="relative h-44 touch-pan-y overflow-hidden rounded-xl bg-muted text-sm"
                aria-label="Ampliar foto"
                disabled={!url}
                onClick={(e) => {
                    if (!dragged.current || e.detail === 0) setExpanded(true);
                    dragged.current = false;
                }}
            >
                {image}
                <span className="absolute right-2 bottom-2 rounded-full bg-background px-2 py-1 text-xs">
                    {position} / {count}
                </span>
            </button>
            {controls}
            <Dialog open={expanded} onOpenChange={setExpanded}>
                <DialogContent onKeyDown={swipe.onKeyDown}>
                    <DialogHeader>
                        <DialogTitle>
                            {name} · {position} de {count}
                        </DialogTitle>
                    </DialogHeader>
                    <div
                        onTouchStart={swipe.onTouchStart}
                        onTouchEnd={swipe.onTouchEnd}
                        className="h-52 max-h-[55dvh] touch-pan-y sm:h-96"
                    >
                        {image}
                    </div>
                    {controls}
                </DialogContent>
            </Dialog>
        </div>
    );
}
