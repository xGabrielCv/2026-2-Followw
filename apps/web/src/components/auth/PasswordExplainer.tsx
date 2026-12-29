import { Button } from '#/components/ui/button';
import {
    Dialog,
    DialogClose,
    DialogContent,
    DialogHeader,
    DialogTitle,
    DialogTrigger
} from '#/components/ui/dialog';

/** O texto é o mesmo na tela de login e na política de privacidade. */
export function PasswordReasons() {
    return (
        <>
            <p>
                O SIGAA e o login único da UnB não oferecem uma forma oficial de um aplicativo de
                estudantes entrar em seu nome. Por isso, consultar suas turmas e documentos exige
                sua matrícula e senha.
            </p>
            <p>
                A senha <strong>não é gravada</strong> no banco de dados nem nos registros do
                Followw. Ela fica num cookie cifrado neste navegador, que o código da página não lê,
                por até 8 horas. A cada consulta o servidor a abre só na memória, para falar com o
                SIGAA.
            </p>
            <p>
                Quem opera o servidor conseguiria alterar o código para capturá-la, como em qualquer
                serviço que receba senha. O código é aberto para que qualquer pessoa confira.
            </p>
        </>
    );
}

export function PasswordExplainer() {
    return (
        <Dialog>
            <DialogTrigger
                render={<Button variant="link" className="mt-2 h-auto p-0 text-xs font-semibold" />}
            >
                Por que pedimos a senha do SIGAA?
            </DialogTrigger>
            <DialogContent className="max-h-dvh overflow-y-auto">
                <DialogHeader>
                    <DialogTitle>Por que pedimos a senha do SIGAA?</DialogTitle>
                </DialogHeader>
                <div className="flex flex-col gap-3 text-sm leading-6 text-muted-foreground">
                    <PasswordReasons />
                </div>
                <DialogClose render={<Button className="mt-2" />}>Entendi</DialogClose>
            </DialogContent>
        </Dialog>
    );
}
