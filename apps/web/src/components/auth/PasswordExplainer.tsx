import { Link } from '@tanstack/react-router';
import { Code, KeyRound, ShieldCheck } from 'lucide-react';

import { REPOSITORY_URL } from '#/components/GitHubLink';
import { PolicyCard } from '#/components/PolicyCard';
import { Button } from '#/components/ui/button';
import {
    Dialog,
    DialogClose,
    DialogContent,
    DialogDescription,
    DialogHeader,
    DialogTitle,
    DialogTrigger
} from '#/components/ui/dialog';
import { cn } from '#/lib/shadcn';

/** Um texto só para a tela de entrada, a política no app e a documentação. */
export const PASSWORD_REASONS = [
    {
        icon: KeyRound,
        title: 'Por que ela é necessária',
        text: 'O SIGAA e o login único da UnB não oferecem uma forma oficial de um aplicativo de estudantes entrar em seu nome. Por isso, consultar suas turmas e documentos exige sua matrícula e senha.'
    },
    {
        icon: ShieldCheck,
        title: 'Como ela é protegida',
        text: 'A senha não é gravada no banco de dados nem nos registros do Followw. Ela fica num cookie cifrado no seu navegador, que o código da página não lê, por até 8 horas. A cada consulta, o servidor a abre só na memória, para falar com o SIGAA. Sair da conta apaga o cookie.'
    },
    {
        icon: Code,
        title: 'Como conferir',
        text: 'O código do Followw é aberto: qualquer pessoa pode ver como a senha é usada.'
    }
] as const;

const LINK = 'text-primary underline underline-offset-4';

export function PasswordExplainer() {
    return (
        <Dialog>
            <DialogTrigger
                render={<Button variant="link" className="mt-2 h-auto p-0 text-xs font-semibold" />}
            >
                Por que pedimos a senha do SIGAA?
            </DialogTrigger>
            <DialogContent className="gap-3 sm:max-w-md">
                <DialogHeader className="pr-8">
                    <DialogTitle>Por que pedimos a senha do SIGAA</DialogTitle>
                    <DialogDescription>
                        O mesmo texto está na{' '}
                        <Link to="/privacidade" hash="politica-de-privacidade" className={LINK}>
                            política de privacidade
                        </Link>
                        .
                    </DialogDescription>
                </DialogHeader>
                {PASSWORD_REASONS.map(({ icon, title, text }) => (
                    <PolicyCard key={title} icon={icon} title={title}>
                        <p>{text}</p>
                        {icon === Code && (
                            <a
                                href={REPOSITORY_URL}
                                target="_blank"
                                rel="external noopener noreferrer"
                                className={cn(LINK, 'self-start')}
                            >
                                Ver o código no GitHub
                            </a>
                        )}
                    </PolicyCard>
                ))}
                <DialogClose render={<Button className="min-h-11 w-full" />}>Entendi</DialogClose>
            </DialogContent>
        </Dialog>
    );
}
