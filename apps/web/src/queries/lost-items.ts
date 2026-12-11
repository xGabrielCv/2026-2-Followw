import { useMutation, useQueryClient } from '@tanstack/react-query';

import type { components } from '#/queries/schema.gen';

import { api } from '#/queries/api';
import { apiClient } from '#/queries/client';

export type Submission = components['schemas']['Submission'];
export type Notice = components['schemas']['Published'];

export const lostItemsOptions = (query: {
    kind?: Submission['kind'];
    campus?: Submission['campus'];
    archived?: boolean;
    page: number;
}) =>
    api.queryOptions(
        'get',
        '/lost-items',
        { params: { query } },
        { staleTime: 15000, refetchInterval: 30000, refetchOnWindowFocus: 'always' }
    );

export function photoExtension(file: File) {
    if (file.type === 'image/png' && /\.png$/i.test(file.name)) return 'png';
    if (file.type === 'image/jpeg' && /\.jpe?g$/i.test(file.name)) return 'jpg';
    if (file.type === 'image/webp' && /\.webp$/i.test(file.name)) return 'webp';
    return undefined;
}

export function useNoticeActions() {
    const client = useQueryClient();
    const refresh = () => client.invalidateQueries({ queryKey: ['get', '/lost-items'] });
    const publish = useMutation({
        mutationFn: async ({ body, files }: { body: Submission; files: File[] }) => {
            if (!files.length) return (await apiClient.POST('/lost-items', { body })).data;
            const form = new FormData();
            form.set('metadata', JSON.stringify(body));
            for (const file of files) form.append('photos', file, 'objeto.' + photoExtension(file));
            return (
                await apiClient.POST('/lost-items/photos', {
                    body: { metadata: JSON.stringify(body), photos: [] },
                    bodySerializer: () => form
                })
            ).data;
        },
        onSuccess: refresh
    });
    const change = api.useMutation('patch', '/lost-items/{item_id}', { onSuccess: refresh });
    const remove = api.useMutation('delete', '/lost-items/{item_id}', { onSuccess: refresh });
    return { publish, remove, change };
}

export const photoLimitsOptions = api.queryOptions(
    'get',
    '/lost-items/limits',
    {},
    { refetchInterval: 15000, refetchOnWindowFocus: 'always', staleTime: 0 }
);
export async function noticePhoto(id: string, position: number, signal: AbortSignal) {
    const response = await apiClient.GET('/lost-items/{item_id}/photos/{position}', {
        params: { path: { item_id: id, position } },
        parseAs: 'blob',
        signal
    });
    if (!response.data) throw new Error('Imagem indisponível');
    return response.data;
}
