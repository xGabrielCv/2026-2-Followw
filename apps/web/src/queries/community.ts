import { infiniteQueryOptions, useMutation, useQueryClient } from '@tanstack/react-query';

import type { components, paths } from '#/queries/schema.gen';

import { isHeld } from '#/lib/held-submission';
import { api } from '#/queries/api';
import { apiClient } from '#/queries/client';
import { ApiError } from '#/queries/errors';

export type SubjectMaterials = components['schemas']['SubjectMaterials'];
export type MaterialItem = components['schemas']['MaterialItem'];
export type MaterialKind = MaterialItem['kind'];
export type SubjectWithMaterials = components['schemas']['SubjectWithMaterials'];
export type RequestItem = components['schemas']['RequestItem'];
export type SubjectRequests = components['schemas']['SubjectRequests'];
export type RequestInput = components['schemas']['RequestInput'];
export type PostItem = components['schemas']['PostItem'];
export type PostDetails = components['schemas']['PostDetails'];
export type PostKind = PostItem['kind'];
export type ReplyItem = components['schemas']['ReplyItem'];
export type TutorialItem = components['schemas']['TutorialItem'];
export type TutorialDetails = components['schemas']['TutorialDetails'];
export type TutorialCategory = TutorialItem['category'];
export type ReportInput = components['schemas']['ReportInput'];
export type ReportTarget = ReportInput['target_type'];
export type ReportReason = ReportInput['reason'];

/** A mensagem que a API mandou (`detail`), para mostrar ao aluno o limite que bateu. */
export const apiMessage = (error: unknown, fallback: string) =>
    error instanceof ApiError && typeof error.detail === 'string' ? error.detail : fallback;

export type ForumListQuery = Omit<
    NonNullable<paths['/forum']['get']['parameters']['query']>,
    'page'
>;

/** Mesma chave e função para o loader da rota (SSR) e para a lista, então a primeira página já vem pronta. */
export const forumListQueryOptions = (query: ForumListQuery) =>
    infiniteQueryOptions({
        queryKey: ['get', '/forum', { params: { query } }] as const,
        initialPageParam: 1,
        queryFn: async ({ pageParam, signal }) => {
            const { data, error } = await apiClient.GET('/forum', {
                signal,
                params: { query: { ...query, page: pageParam } }
            });
            if (error || !data) throw error ?? new Error('Resposta vazia');
            return data;
        },
        getNextPageParam: (last) =>
            last.page * last.page_size < last.total ? last.page + 1 : undefined
    });

// ------------------------------------------------------------------ materiais

export const subjectMaterialsQueryOptions = (code: string) =>
    api.queryOptions(
        'get',
        '/materials/{code}',
        { params: { path: { code } } },
        { staleTime: 0, refetchOnMount: 'always', refetchOnWindowFocus: true }
    );

export const subjectRequestsQueryOptions = (code: string) =>
    api.queryOptions(
        'get',
        '/materials/{code}/requests',
        { params: { path: { code } } },
        { staleTime: 0, refetchOnMount: 'always' }
    );

export const allRequestsQueryOptions = (status: 'open' | 'fulfilled', q?: string) =>
    api.queryOptions(
        'get',
        '/materials/requests',
        { params: { query: { status, q } } },
        { staleTime: 0, refetchOnMount: 'always' }
    );

const invalidateRequests = (queryClient: ReturnType<typeof useQueryClient>) =>
    Promise.all([
        queryClient.invalidateQueries({ queryKey: ['get', '/materials/{code}/requests'] }),
        queryClient.invalidateQueries({ queryKey: ['get', '/materials/requests'] })
    ]);

export function useCreateRequest(code: string) {
    const queryClient = useQueryClient();
    return useMutation({
        mutationFn: async (body: RequestInput) => {
            const { data } = await apiClient.POST('/materials/{code}/requests', {
                params: { path: { code } },
                body
            });
            return data;
        },
        onSettled: () => invalidateRequests(queryClient)
    });
}

export function useCloseRequest(code: string) {
    const queryClient = useQueryClient();
    return useMutation({
        mutationFn: async (id: string) => {
            await apiClient.DELETE('/materials/{code}/requests/{request_id}', {
                params: { path: { code, request_id: id } }
            });
        },
        onSettled: () => invalidateRequests(queryClient)
    });
}

export const materialSubjectsQueryOptions = (q?: string) =>
    api.queryOptions('get', '/materials', { params: { query: { q } } });

export interface MaterialForm {
    file: File;
    title: string;
    kind: MaterialKind;
    semester: string;
    classroom_number?: string | null;
    // pedido de material que este envio atende
    request_id?: string | null;
}

export function useUploadMaterial(code: string) {
    const queryClient = useQueryClient();
    return useMutation({
        mutationFn: async (form: MaterialForm) => {
            const body = new FormData();
            body.set('file', form.file);
            body.set('title', form.title);
            body.set('kind', form.kind);
            body.set('semester', form.semester);
            if (form.classroom_number) body.set('classroom_number', form.classroom_number);
            if (form.request_id) body.set('request_id', form.request_id);
            const { data } = await apiClient.POST('/materials/{code}', {
                params: { path: { code } },
                // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- multipart vai como FormData
                body: body as never,
                bodySerializer: (value) => (value instanceof FormData ? value : body)
            });
            return data;
        },
        onSettled: () =>
            Promise.all([
                queryClient.invalidateQueries({ queryKey: ['get', '/materials/{code}'] }),
                queryClient.invalidateQueries({ queryKey: ['get', '/materials/{code}/requests'] }),
                queryClient.invalidateQueries({ queryKey: ['get', '/materials/requests'] })
            ])
    });
}

export interface MaterialUpdateForm {
    id: string;
    title: string;
    kind: MaterialKind;
    semester: string;
    classroom_number?: string | null;
}

export function useUpdateMaterial(code: string) {
    const queryClient = useQueryClient();
    return useMutation({
        mutationFn: async ({ id, ...body }: MaterialUpdateForm) => {
            const { data } = await apiClient.PATCH('/materials/{code}/{material_id}', {
                params: { path: { code, material_id: id } },
                body
            });
            return data;
        },
        onSettled: () => queryClient.invalidateQueries({ queryKey: ['get', '/materials/{code}'] })
    });
}

export function useDeleteMaterial(code: string) {
    const queryClient = useQueryClient();
    return useMutation({
        mutationFn: async (id: string) => {
            await apiClient.DELETE('/materials/{code}/{material_id}', {
                params: { path: { code, material_id: id } }
            });
        },
        onSettled: () => queryClient.invalidateQueries({ queryKey: ['get', '/materials/{code}'] })
    });
}

/** O arquivo como blob, para abrir ou salvar sem expor a sessão num link. */
export async function downloadMaterial(
    code: string,
    id: string,
    signal?: AbortSignal
): Promise<Blob> {
    const { data } = await apiClient.GET('/materials/{code}/{material_id}', {
        params: { path: { code, material_id: id } },
        parseAs: 'blob',
        signal
    });
    if (!(data instanceof Blob)) throw new Error('Não foi possível baixar o arquivo');
    return data;
}

// ------------------------------------------------------------------ comunidade

export interface ForumSearch {
    kind?: PostKind;
    campus?: 'darcy' | 'gama' | 'ceilandia' | 'planaltina';
    course?: number;
    subject?: string;
    q?: string;
    order?: 'recent' | 'active' | 'unanswered';
}

export const forumPostQueryOptions = (id: string) =>
    api.queryOptions('get', '/forum/{post_id}', { params: { path: { post_id: id } } });

export function useCreatePost() {
    const queryClient = useQueryClient();
    return api.useMutation('post', '/forum', {
        onSuccess: () => queryClient.invalidateQueries({ queryKey: ['get', '/forum'] })
    });
}

export function useReply(id: string) {
    const queryClient = useQueryClient();
    return api.useMutation('post', '/forum/{post_id}/replies', {
        onSuccess: (data) => {
            // resposta em análise não entra na conversa
            if (isHeld(data)) return;
            queryClient.setQueryData(forumPostQueryOptions(id).queryKey, data);
            void queryClient.invalidateQueries({ queryKey: ['get', '/forum'] });
        }
    });
}

export function useDeletePost() {
    const queryClient = useQueryClient();
    return api.useMutation('delete', '/forum/{post_id}', {
        onSuccess: () => queryClient.invalidateQueries({ queryKey: ['get', '/forum'] })
    });
}

export function useResolvePost(id: string) {
    const queryClient = useQueryClient();
    return api.useMutation('patch', '/forum/{post_id}/resolved', {
        onSuccess: (data) => {
            queryClient.setQueryData(forumPostQueryOptions(id).queryKey, data);
            void queryClient.invalidateQueries({ queryKey: ['get', '/forum'] });
        }
    });
}

export function useDeleteReply(id: string) {
    const queryClient = useQueryClient();
    return api.useMutation('delete', '/forum/{post_id}/replies/{reply_id}', {
        onSuccess: () =>
            queryClient.invalidateQueries({ queryKey: forumPostQueryOptions(id).queryKey })
    });
}

// ------------------------------------------------------------------ guias

export const tutorialsQueryOptions = (
    category?: TutorialCategory,
    q?: string,
    level?: 'calouro' | 'veterano' | 'formando'
) => api.queryOptions('get', '/tutorials', { params: { query: { category, q, level } } });

export const tutorialQueryOptions = (id: string) =>
    api.queryOptions('get', '/tutorials/{tutorial_id}', {
        params: { path: { tutorial_id: id } }
    });

export const useSubmitTutorial = () => api.useMutation('post', '/tutorials');

// ------------------------------------------------------------------ denúncias

export const useReport = () => api.useMutation('post', '/reports');
