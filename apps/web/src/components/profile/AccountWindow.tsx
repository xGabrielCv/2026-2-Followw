import { Link } from '@tanstack/react-router';
import { ChevronRight, GitFork, ShieldCheck } from 'lucide-react';
import { Fragment, useId } from 'react';

import { BackupSetting } from '#/components/profile/BackupSetting';
import { DocumentPreview, DocumentRow, useDocuments } from '#/components/profile/DocumentDownloads';
import { DpoPreliminarySetting } from '#/components/profile/DpoPreliminarySetting';
import { LayoutModeSetting } from '#/components/profile/LayoutModeSetting';
import { LinkSetting } from '#/components/profile/LinkSetting';
import { RecapSetting } from '#/components/profile/RecapSetting';
import { ScaleSetting } from '#/components/profile/ScaleSetting';
import {
    SETTING_ROW,
    SettingText,
    SettingTone,
    settingLabel
} from '#/components/profile/SettingRow';
import { ShareStatisticsSetting } from '#/components/profile/ShareStatisticsSetting';
import { StatisticsSourceSetting } from '#/components/profile/StatisticsSourceSetting';
import { ThemeSetting } from '#/components/profile/ThemeSetting';
import { WrappedSetting } from '#/components/profile/WrappedSetting';
import { Button } from '#/components/ui/button';
import {
    Dialog,
    DialogContent,
    DialogDescription,
    DialogHeader,
    DialogTitle
} from '#/components/ui/dialog';
import { ACCOUNT_TONES, type AccountGroup, type AccountItem } from '#/lib/account-menu';

/** Uma frase só onde ela diz algo que as opções não dizem. */
const INTRO: Record<string, string> = {
    documents: 'O SIGAA emite cada documento na hora em que você pede.',
    recaps: 'Calculadas neste aparelho com as suas turmas. Nada é guardado no servidor.'
};

/** A janela de um grupo da Conta: as mudanças valem na hora e "Concluir" só fecha. */
export function AccountWindow({
    group,
    open,
    onClose,
    ...data
}: {
    group: AccountGroup;
    open: boolean;
    onClose: () => void;
} & AccountData) {
    return (
        <Dialog open={open} onOpenChange={(next) => !next && onClose()}>
            <DialogContent className="gap-3 p-3 sm:max-w-md">
                <DialogHeader className="pr-8">
                    <DialogTitle>{group.label}</DialogTitle>
                    {INTRO[group.key] && (
                        <DialogDescription className="text-xs">
                            {INTRO[group.key]}
                        </DialogDescription>
                    )}
                </DialogHeader>
                <SettingTone value={ACCOUNT_TONES[group.color]}>
                    <Options group={group} {...data} />
                </SettingTone>
                <Button className="min-h-11 w-full" onClick={onClose}>
                    Concluir
                </Button>
            </DialogContent>
        </Dialog>
    );
}

interface AccountData {
    courseId?: number;
    registration?: string;
}

function Options({ group, courseId, registration }: { group: AccountGroup } & AccountData) {
    const documents = useDocuments();
    const views: Record<AccountItem, React.ReactNode> = {
        flow: courseId != null && <FlowLink courseId={courseId} />,
        grades: <DocumentRow document="grades" documents={documents} />,
        switch_link: <LinkSetting />,
        student_card: <DocumentRow document="student-card" documents={documents} />,
        transcript: <DocumentRow document="transcript" documents={documents} />,
        enrollment: <DocumentRow document="enrollment-certificate" documents={documents} />,
        wrapped: <WrappedSetting />,
        recap: <RecapSetting />,
        share_statistics: <ShareStatisticsSetting />,
        statistics_source: <StatisticsSourceSetting />,
        dpo_preview: <DpoPreliminarySetting />,
        theme: <ThemeSetting />,
        layout: <LayoutModeSetting />,
        scale: <ScaleSetting />,
        data_usage: <DataUsageLink />,
        backup: registration && <BackupSetting registration={registration} />
    };
    return (
        <div className="-mx-3 flex flex-col divide-y divide-border border-y border-border px-3">
            {group.items?.map(({ key }) => (
                // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- `useAccountGroups` só deixa as conhecidas
                <Fragment key={key}>{views[key as AccountItem]}</Fragment>
            ))}
            <DocumentPreview documents={documents} />
        </div>
    );
}

function FlowLink({ courseId }: { courseId: number }) {
    const id = useId();
    return (
        <div className="-mx-3">
            <Link
                to="/cursos/$id"
                params={{ id: courseId }}
                className={SETTING_ROW}
                {...settingLabel(id)}
            >
                <SettingText
                    id={id}
                    icon={GitFork}
                    title="Visualizar fluxo acadêmico"
                    description="As matérias do curso, semestre a semestre"
                    trailing={
                        <ChevronRight aria-hidden="true" className="size-4 text-muted-foreground" />
                    }
                />
            </Link>
        </div>
    );
}

function DataUsageLink() {
    const id = useId();
    return (
        <div className="-mx-3">
            <Link to="/perfil/dados" className={SETTING_ROW} {...settingLabel(id)}>
                <SettingText
                    id={id}
                    icon={ShieldCheck}
                    title="Uso de dados"
                    description="O que fica no aparelho e o que vai para a nuvem"
                    trailing={
                        <ChevronRight aria-hidden="true" className="size-4 text-muted-foreground" />
                    }
                />
            </Link>
        </div>
    );
}
