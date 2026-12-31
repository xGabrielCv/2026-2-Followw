import type { QueryClient } from '@tanstack/react-query';

import { simulatedGrades } from '#/lib/academic-simulation';
import { exportBackup } from '#/lib/backup';
import { accountStore, localStorageRepository, STORAGE_KEYS } from '#/lib/local-storage';
import { meQueryOptions } from '#/queries/me';
import { settingsStore } from '#/queries/settings';

/**
 * Cópia legível dos dados do aluno, montada no próprio aparelho: o servidor não guarda nada da
 * conta, então não há o que pedir a ele. Ficam de fora senha, sessão, chaves de publicação e de
 * chamado, carteirinha, foto, bio e o que é de outras pessoas (colegas e postagens da turma).
 */
const PERSONAL_PATHS = new Set([
    '/classrooms',
    '/classrooms/frequencies',
    '/classrooms/{classroom_id}/frequency',
    '/me/institutional-evaluation',
    '/me/ru-statement'
]);

function profileOf(client: QueryClient, registration: string) {
    const user = client.getQueryData(meQueryOptions.queryKey);
    if (user?.registration !== registration) return null;
    const { photo: _photo, bio: _bio, ...profile } = user as typeof user & { bio?: string | null };
    return profile;
}

/** O que foi consultado no SIGAA e continua guardado neste navegador. */
function cachedAcademicData(client: QueryClient) {
    return client
        .getQueryCache()
        .getAll()
        .filter(({ queryKey, state }) => {
            return PERSONAL_PATHS.has(String(queryKey[1])) && state.data !== undefined;
        })
        .map(({ queryKey, state }) => ({
            consulta: String(queryKey[1]),
            parametros: queryKey[2] ?? null,
            atualizado_em: new Date(state.dataUpdatedAt).toISOString(),
            dados: state.data
        }));
}

export function buildDeviceExport(client: QueryClient, registration: string, now = new Date()) {
    const backup = exportBackup(registration, now);
    // campos escolhidos um a um: um campo novo só entra no arquivo se alguém decidir isso
    const { transcriptSubjects, curriculumMatrixId } = settingsStore(registration).getSnapshot();
    return {
        app: 'followw',
        tipo: 'copia-dos-seus-dados',
        gerado_em: now.toISOString(),
        no_servidor:
            'O Followw não guarda no servidor dados da sua conta: nem perfil, notas, frequência ou turmas. Tudo abaixo veio deste aparelho.',
        fora_desta_copia:
            'Senha, sessão, chaves de publicações e de chamados, carteirinha, foto, bio e dados de outras pessoas. Também ficam as preferências do planejador do fluxo, o rascunho do simulador do PAS e a marca das postagens lidas. Publicações da comunidade não entram, para o arquivo não ligar seu nome a elas.',
        perfil: profileOf(client, registration),
        configuracoes: { ...backup.settings, transcriptSubjects, curriculumMatrixId },
        tema: localStorageRepository.get(STORAGE_KEYS.THEME),
        calendario: backup.events,
        marcacoes_de_presenca: backup.marks,
        grades: backup.plans,
        notas_por_turma: backup.scores ?? {},
        simulacao_de_notas: simulatedGrades.getSnapshot(),
        mural_favoritos: localStorageRepository.get(STORAGE_KEYS.MURAL_FAVORITES) ?? [],
        checklist_de_formatura: accountStore<string[]>(
            `graduation-checklist:${registration}`,
            []
        ).getSnapshot(),
        emblemas: backup.wrappedBadges ?? {},
        academico: cachedAcademicData(client)
    };
}

export function deviceExportFilename(now = new Date()) {
    // sem a matrícula no nome do arquivo
    const day = now.toLocaleDateString('en-CA', { timeZone: 'America/Sao_Paulo' });
    return `followw-meus-dados-${day}.json`;
}
