import { useQuery } from '@tanstack/react-query';
import { useNavigate } from '@tanstack/react-router';
import { LogOut } from 'lucide-react';
import { useId } from 'react';

import { SETTING_ROW, SettingText, settingLabel } from '#/components/profile/SettingRow';
import {
    AlertDialog,
    AlertDialogAction,
    AlertDialogCancel,
    AlertDialogContent,
    AlertDialogDescription,
    AlertDialogFooter,
    AlertDialogHeader,
    AlertDialogTitle,
    AlertDialogTrigger
} from '#/components/ui/alert-dialog';
import { useOnline } from '#/lib/online';
import { cn } from '#/lib/shadcn';
import { appConfigQueryOptions } from '#/queries/app-config';
import { useLogout } from '#/queries/auth';

export function LogoutButton() {
    const id = useId();
    const navigate = useNavigate();
    const { data: config } = useQuery(appConfigQueryOptions);
    const logout = useLogout(
        () => void navigate({ to: config?.entry?.anonymous_page ?? '/mais', replace: true })
    );
    const online = useOnline();

    return (
        <AlertDialog>
            <AlertDialogTrigger
                disabled={!online}
                className={cn(
                    SETTING_ROW,
                    'text-destructive hover:bg-destructive/10 hover:text-destructive'
                )}
                {...settingLabel(id)}
            >
                <SettingText
                    id={id}
                    icon={LogOut}
                    title="Desconectar"
                    description={
                        online
                            ? 'Encerra a sessão neste navegador'
                            : 'Conecte-se à internet para encerrar a sessão'
                    }
                    tone="bg-destructive/10 text-destructive"
                />
            </AlertDialogTrigger>
            <AlertDialogContent size="sm">
                <AlertDialogHeader>
                    <AlertDialogTitle>Desconectar?</AlertDialogTitle>
                    <AlertDialogDescription>
                        Sua sessão e o cache acadêmico serão apagados. Configurações, calendário e
                        grades continuam protegidos neste navegador até vencer o prazo de
                        Armazenamento, e as chaves de autoria, até você apagá-las.
                    </AlertDialogDescription>
                </AlertDialogHeader>
                <AlertDialogFooter>
                    <AlertDialogCancel>Cancelar</AlertDialogCancel>
                    <AlertDialogAction
                        variant="destructive"
                        disabled={logout.isPending}
                        onClick={() => logout.mutate({})}
                    >
                        {logout.isPending ? 'Saindo...' : 'Sair'}
                    </AlertDialogAction>
                </AlertDialogFooter>
            </AlertDialogContent>
        </AlertDialog>
    );
}
