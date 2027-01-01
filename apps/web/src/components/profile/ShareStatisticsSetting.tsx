import { ChartPie } from 'lucide-react';
import { useId, useState } from 'react';

import { SettingBlock, settingLabel } from '#/components/profile/SettingRow';
import { ShareStatisticsDialog } from '#/components/profile/ShareStatisticsDialog';
import { useOnline } from '#/lib/online';
import { cn } from '#/lib/shadcn';
import { useUpdateSettings, useUserSettings } from '#/queries/settings';

/** Libera as estatísticas de aprovação das turmas do aluno nos índices públicos, sem dado pessoal. */
export function ShareStatisticsSetting() {
    const id = useId();
    const { shareStatistics } = useUserSettings();
    const update = useUpdateSettings();
    const online = useOnline();
    const [confirming, setConfirming] = useState(false);
    const shared = shareStatistics;
    const save = (value: boolean) =>
        update.mutate(
            { body: { shareStatistics: value } },
            { onSuccess: () => setConfirming(false) }
        );

    return (
        <SettingBlock
            id={id}
            icon={ChartPie}
            title="Compartilhar índices das minhas turmas"
            description={
                shared
                    ? 'As aprovações e reprovações das suas turmas ajudam outros alunos.'
                    : 'Ajude outros alunos a ver a reprovação de matérias e docentes.'
            }
            trailing={
                <button
                    type="button"
                    aria-pressed={Boolean(shared)}
                    {...settingLabel(id)}
                    disabled={!online || update.isPending}
                    onClick={() => (shared ? save(false) : setConfirming(true))}
                    className={cn(
                        'relative h-6 w-11 shrink-0 rounded-full transition-colors outline-none focus-visible:ring-3 focus-visible:ring-ring/50 disabled:opacity-50',
                        shared ? 'bg-primary' : 'bg-muted-foreground/30'
                    )}
                >
                    <span
                        aria-hidden="true"
                        className={cn(
                            'absolute top-0.5 left-0.5 size-5 rounded-full bg-background shadow transition-transform',
                            shared && 'translate-x-5'
                        )}
                    />
                </button>
            }
        >
            {update.isError && (
                <p role="alert" className="text-xs text-destructive">
                    Não foi possível salvar. Tente novamente.
                </p>
            )}
            <ShareStatisticsDialog
                open={confirming}
                onOpenChange={setConfirming}
                pending={update.isPending}
                onShare={() => save(true)}
            />
        </SettingBlock>
    );
}
