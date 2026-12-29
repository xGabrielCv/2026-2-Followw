import { useQuery } from '@tanstack/react-query';
import { useHydrated } from '@tanstack/react-router';
import { Download, RefreshCw } from 'lucide-react';
import { useMemo, useState } from 'react';

import { EstimatedCourseProgress } from '#/components/curriculum/CourseSummary';
import { DesktopDiagram, MobileDiagram } from '#/components/curriculum/Diagram';
import { TileContent, tileClass, tileRow } from '#/components/curriculum/FlowTile';
import { ManualCompletionContext } from '#/components/curriculum/ManualCompletion';
import { MatrixPicker } from '#/components/curriculum/MatrixPicker';
import { LoadingText } from '#/components/LoadingText';
import { QueryState } from '#/components/QueryState';
import { academicState, initialMobilePeriod, normalizeCurriculum } from '#/lib/curriculum/model';
import { saveFile } from '#/lib/download';
import { useOnline } from '#/lib/online';
import { titleCase } from '#/lib/profile';
import { cn } from '#/lib/shadcn';
import { allClassroomsQueryOptions } from '#/queries/classrooms';
import { curriculumQueryOptions } from '#/queries/curriculum';
import { useImportTranscriptSubjects } from '#/queries/documents';
import { ApiError } from '#/queries/errors';
import { useCompletedSubjects, useUserSettings } from '#/queries/settings';

export function CurriculumView({
    courseId,
    matrixId,
    onMatrixChange,
    entrySemester,
    totalWorkload,
    currentPeriod,
    selected,
    ownCourse,
    loggedIn,
    desktop,
    estimate = false
}: {
    courseId: number;
    matrixId?: number;
    onMatrixChange?: (id?: number) => void;
    entrySemester: string;
    totalWorkload?: number | null;
    currentPeriod: number | null;
    selected?: string;
    ownCourse: boolean;
    loggedIn: boolean;
    // nulo até medir a tela, para o SSR não escolher um diagrama
    desktop: boolean | null;
    /** mostra a integralização estimada logo abaixo dos atalhos */
    estimate?: boolean;
}) {
    const matrix = useQuery(
        curriculumQueryOptions(courseId, entrySemester, matrixId, totalWorkload, !ownCourse)
    );
    const history = useQuery({ ...allClassroomsQueryOptions, enabled: loggedIn });
    const completion = useCompletedSubjects();
    const { transcriptSubjects } = useUserSettings();
    const imported = useImportTranscriptSubjects();
    const online = useOnline();
    const hydrated = useHydrated();
    const own = ownCourse && loggedIn ? completion : null;
    const manualCodes = own?.codes;
    // outra matriz é só consulta: mostra o aproveitamento, sem marcar nem atualizar nada
    const manual = matrixId ? null : own;
    const state = useMemo(
        () => (loggedIn ? academicState(history.data, currentPeriod, manualCodes) : undefined),
        [history.data, currentPeriod, loggedIn, manualCodes]
    );
    const model = useMemo(
        () => (matrix.data ? normalizeCurriculum(matrix.data) : null),
        [matrix.data]
    );
    // o histórico e as marcações só existem no aparelho: antes de hidratar, o SSR não os tem
    const showTransferHint = Boolean(
        hydrated &&
        model &&
        manual &&
        transcriptSubjects === undefined &&
        state &&
        model.subjects.some((item) => state(item) === 'overdue')
    );
    const initialPeriod = model
        ? initialMobilePeriod(model.periods, ownCourse, currentPeriod)
        : null;
    const [downloading, setDownloading] = useState(false);
    const [downloadFailed, setDownloadFailed] = useState(false);

    async function download() {
        if (!model || !matrix.data) return;
        setDownloading(true);
        setDownloadFailed(false);
        try {
            const { createCurriculumPng } = await import('#/lib/curriculum/export');
            const blob = await createCurriculumPng({
                model,
                name: titleCase(matrix.data.matrix.split('/')[0] ?? ''),
                matrix: `Matriz ${matrix.data.code} · ${matrix.data.valid_from}`,
                state
            });
            saveFile(blob, `fluxograma-${courseId}-${matrix.data.valid_from}.png`);
        } catch {
            setDownloadFailed(true);
        } finally {
            setDownloading(false);
        }
    }
    return (
        <ManualCompletionContext value={manual && { ...manual, codes: manual.manualCodes }}>
            <div className="flex min-h-0 flex-1 flex-col">
                <div className="flex max-h-64 shrink-0 flex-col gap-2 overflow-y-auto px-4 pb-3 text-sm empty:hidden desk:px-6">
                    {hydrated && (
                        <div className={cn(tileRow, 'shrink-0 empty:hidden')}>
                            {onMatrixChange && (
                                <MatrixPicker
                                    courseId={courseId}
                                    entrySemester={entrySemester}
                                    totalWorkload={totalWorkload}
                                    latestActive={!ownCourse}
                                    matrixId={matrixId}
                                    onChange={onMatrixChange}
                                />
                            )}
                            {model && model.subjects.length > 0 && (
                                <button
                                    type="button"
                                    className={tileClass('pink')}
                                    disabled={downloading}
                                    onClick={() => void download()}
                                >
                                    <TileContent
                                        tone="pink"
                                        icon={Download}
                                        title={
                                            downloading ? 'Gerando imagem...' : 'Baixar fluxograma'
                                        }
                                        detail="Imagem PNG da matriz exibida"
                                    />
                                </button>
                            )}
                            {model && manual && (
                                <button
                                    type="button"
                                    className={tileClass('cyan')}
                                    disabled={!online || imported.isPending}
                                    onClick={() => imported.mutate()}
                                >
                                    <TileContent
                                        tone="cyan"
                                        icon={RefreshCw}
                                        title={
                                            imported.isPending
                                                ? 'Consultando histórico...'
                                                : 'Atualizar aproveitamentos'
                                        }
                                        detail="Lê de novo o histórico do SIGAA"
                                    />
                                </button>
                            )}
                        </div>
                    )}
                    {estimate && matrix.data && (
                        <EstimatedCourseProgress curriculum={matrix.data} />
                    )}
                    {downloadFailed && <p role="alert">Não foi possível baixar o fluxograma.</p>}
                    {imported.isSuccess && manual && (
                        <output className="text-muted-foreground">
                            {imported.data === 1
                                ? '1 componente localizado.'
                                : `${imported.data} componentes localizados.`}
                        </output>
                    )}
                    {imported.isError && manual && (
                        <p role="alert">Não foi possível atualizar os aproveitamentos.</p>
                    )}
                    {showTransferHint && (
                        <p className="text-xs text-muted-foreground">
                            Cursou ou aproveitou matérias de outro vínculo? Use «Atualizar
                            aproveitamentos» para incluí-las no fluxo.
                        </p>
                    )}
                    <QueryState
                        query={matrix}
                        loading="Carregando matriz..."
                        error={
                            matrix.error instanceof ApiError && matrix.error.isNotFound
                                ? 'Nenhuma matriz disponível para este curso e semestre de ingresso.'
                                : 'Não foi possível carregar a matriz curricular.'
                        }
                        stale="Não foi possível atualizar a matriz. Exibindo os dados salvos."
                    />
                    {hydrated && model && loggedIn && (
                        <QueryState
                            query={history}
                            loading="Carregando histórico; estados acadêmicos ainda indisponíveis..."
                            error="Histórico indisponível. Os estados acadêmicos não puderam ser determinados."
                            stale="Não foi possível atualizar o histórico. Exibindo os estados salvos."
                        />
                    )}
                    {model && ownCourse && currentPeriod === null && (
                        <output>Período atual indisponível; atrasos não foram calculados.</output>
                    )}
                    {model && selected && !model.byCode.has(selected) && (
                        <output>
                            A matéria {selected} não pertence aos períodos exibidos desta matriz.
                        </output>
                    )}
                    {model && model.subjects.length === 0 && (
                        <p>Nenhuma disciplina nos períodos regulares desta matriz.</p>
                    )}
                </div>
                {model &&
                    model.subjects.length > 0 &&
                    initialPeriod !== null &&
                    (desktop === null ? (
                        <LoadingText className="p-4">Preparando fluxo...</LoadingText>
                    ) : desktop ? (
                        <DesktopDiagram model={model} selected={selected} state={state} />
                    ) : (
                        <MobileDiagram
                            key={`${courseId}:${entrySemester}:${selected}:${initialPeriod}`}
                            model={model}
                            selected={selected}
                            state={state}
                            initialPeriod={initialPeriod}
                        />
                    ))}
            </div>
        </ManualCompletionContext>
    );
}
