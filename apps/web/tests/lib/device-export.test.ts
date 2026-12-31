import { QueryClient } from '@tanstack/react-query';
import { describe, expect, test } from 'bun:test';

import { buildDeviceExport, deviceExportFilename } from '#/lib/device-export';
import { meQueryOptions } from '#/queries/me';
import { settingsStore } from '#/queries/settings';

const agora = new Date('2026-12-29T15:00:00Z');

describe('exportação dos dados do aparelho', () => {
    const client = new QueryClient();
    client.setQueryData(meQueryOptions.queryKey, {
        registration: '251000000',
        name: 'Aluna Sintética',
        photo: 'https://exemplo.invalido/foto.jpg',
        bio: 'texto da bio'
    } as never);
    client.setQueryData(['get', '/classrooms', {}], [{ number: '01', grade: 'SS' }]);
    client.setQueryData(['get', '/classrooms/members', {}], [{ name: 'Colega Sintético' }]);
    client.setQueryData(['get', '/me/ru-token'], { token: 'segredo-da-carteirinha' });

    test('leva o que é do aluno e deixa fora foto, bio, carteirinha e colegas', () => {
        const texto = JSON.stringify(buildDeviceExport(client, '251000000', agora));

        expect(texto).toContain('Aluna Sintética');
        expect(texto).toContain('"grade":"SS"');
        for (const proibido of ['foto.jpg', 'texto da bio', 'segredo-da-carteirinha', 'Colega'])
            expect(texto).not.toContain(proibido);
    });

    test('leva o histórico importado e a matriz, e diz o que mais ficou de fora', () => {
        settingsStore('251000000').set({
            transcriptSubjects: ['FGA0030'],
            curriculumMatrixId: 42,
            profile: { bio: 'texto da bio' }
        });
        const copia = buildDeviceExport(client, '251000000', agora);
        settingsStore('251000000').set({});
        expect(copia.configuracoes).toMatchObject({
            transcriptSubjects: ['FGA0030'],
            curriculumMatrixId: 42
        });
        expect(copia.checklist_de_formatura).toEqual([]);
        expect(JSON.stringify(copia)).not.toContain('texto da bio');
        for (const fora of ['planejador', 'PAS', 'postagens lidas'])
            expect(copia.fora_desta_copia).toContain(fora);
    });

    test('não mistura o perfil de outra conta', () => {
        expect(buildDeviceExport(client, '000000000', agora).perfil).toBeNull();
    });

    test('o nome do arquivo não leva a matrícula', () => {
        expect(deviceExportFilename(agora)).toBe('followw-meus-dados-2026-12-29.json');
    });
});
