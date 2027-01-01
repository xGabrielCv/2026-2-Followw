import { createFileRoute, Link } from '@tanstack/react-router';
import {
    ArrowLeft,
    Cookie,
    Database,
    ExternalLink,
    FileDown,
    FileText,
    HardDrive,
    KeyRound,
    ShieldCheck,
    Users
} from 'lucide-react';

import { PASSWORD_REASONS } from '#/components/auth/PasswordExplainer';
import { FollowwLogo } from '#/components/FollowwLogo';
import { PolicyCard } from '#/components/PolicyCard';
import { useGoBack } from '#/components/useGoBack';

export const Route = createFileRoute('/privacidade')({
    head: () => ({ meta: [{ title: 'Privacidade e termos | Followw' }] }),
    component: PrivacyPage
});

function PrivacyPage() {
    const goBack = useGoBack();
    return (
        <main className="min-h-dvh bg-background px-4 py-8 text-foreground desk:px-6 desk:py-10">
            <div className="mx-auto flex w-full max-w-2xl flex-col gap-10 forced-mobile:max-w-md">
                <header className="flex flex-col gap-6">
                    <Link
                        to="/login"
                        onClick={goBack}
                        className="flex w-fit items-center gap-2 text-sm text-primary underline-offset-4 hover:underline"
                    >
                        <ArrowLeft className="size-4" aria-hidden="true" />
                        Voltar
                    </Link>
                    <div className="flex items-center gap-3">
                        <FollowwLogo className="size-10" />
                        <h1 className="text-2xl font-bold tracking-tight">Privacidade e termos</h1>
                    </div>
                    <p className="text-sm text-muted-foreground">
                        Atualizado em <time dateTime="2027-01-01">1º de janeiro de 2027</time>
                    </p>
                    <nav
                        aria-label="Nesta página"
                        className="flex flex-wrap gap-x-6 gap-y-3 text-sm"
                    >
                        {/* replace: pular de seção não pode virar um passo do "Voltar" */}
                        <Link
                            to="/privacidade"
                            hash="politica-de-privacidade"
                            replace
                            className="text-primary underline underline-offset-4"
                        >
                            Política de privacidade
                        </Link>
                        <Link
                            to="/privacidade"
                            hash="termos-de-servico"
                            replace
                            className="text-primary underline underline-offset-4"
                        >
                            Termos de serviço
                        </Link>
                    </nav>
                </header>

                <section aria-labelledby="politica-de-privacidade" className="flex flex-col gap-3">
                    <h2 id="politica-de-privacidade" className="scroll-mt-6 text-xl font-bold">
                        Política de privacidade
                    </h2>
                    <PolicyCard icon={KeyRound} title="Login e dados acadêmicos">
                        <p>
                            A conta é a do SIGAA. O Followw usa o CAS da UnB para o acesso e guarda
                            a sessão e as credenciais em cookies cifrados e protegidos no navegador
                            por até 8 horas. Senha, matrícula, notas, frequência e histórico
                            acadêmico não ficam no banco nem nos logs do Followw.
                        </p>
                        <p>
                            A API consulta o SIGAA para responder ao seu pedido e não guarda seus
                            dados acadêmicos. Carteirinha, histórico, atestado e relatório de notas
                            em documento passam pela memória do servidor só até chegar a você.
                        </p>
                        <p>
                            Ao consultar uma turma encerrada, o Followw pode guardar os percentuais
                            de aprovação dela, sem menção individual nem registro de quem consultou.
                            Eles só entram nas estatísticas públicas se alguém da turma liberar em
                            Compartilhar índices, que é opcional. O que é público da turma, como
                            horário, sala e docentes, também pode ser guardado, sem registro de quem
                            consultou.
                        </p>
                    </PolicyCard>
                    <PolicyCard icon={KeyRound} title="Por que pedimos a senha do SIGAA">
                        {PASSWORD_REASONS.map(({ title, text }) => (
                            <p key={title}>{text}</p>
                        ))}
                    </PolicyCard>
                    <PolicyCard icon={HardDrive} title="O que fica neste aparelho">
                        <p>
                            Preferências, calendário, grades, carteirinha do RU e cópia dos dados
                            acadêmicos ficam cifrados no navegador por 30 dias por padrão. Em{' '}
                            <DataUsageLink /> você pode escolher 7, 30, 90 ou 400 dias, ou apagar os
                            dados. Esse prazo não prolonga o login. Se você tem mais de um vínculo,
                            um cookie cifrado lembra o escolhido até você sair da conta.
                        </p>
                        <p>
                            A cifra local não protege contra código malicioso no site nem contra
                            acesso ao aparelho desbloqueado. O arquivo de backup exportado pode
                            conter dados acadêmicos legíveis. Proteja o arquivo e evite
                            compartilhá-lo.
                        </p>
                    </PolicyCard>
                    <PolicyCard icon={Users} title="Comunidade, denúncias e suporte">
                        <p>
                            Publicações, avaliações e arquivos são públicos, sem seu nome nem
                            matrícula. Para publicar usamos uma autorização temporária de uso único,
                            separada da sessão acadêmica. Denúncias e chamados podem ser enviados
                            sem login. A denúncia vai só à moderação, e o chamado, à moderação e a
                            quem possui sua chave.
                        </p>
                        <p>
                            Chaves de publicações e chamados são aleatórias e independentes. O
                            servidor guarda um verificador da chave, sem vínculo cadastral com nome
                            ou matrícula. Uma denúncia ou chamado pode referenciar o conteúdo
                            específico que motivou o pedido.
                        </p>
                        <p>
                            Textos e arquivos ficam cifrados no armazenamento com AES-256-GCM, mas a
                            API e a moderação podem lê-los. A limpeza de metadados não remove dados
                            visíveis no próprio conteúdo. Não envie nomes, contatos, documentos,
                            rostos ou credenciais. A operação recebe dados transitórios de conexão
                            para responder e limitar abuso. Isso não garante anonimato absoluto.
                        </p>
                    </PolicyCard>
                    <PolicyCard icon={Database} title="Registros técnicos e métricas">
                        <p>
                            Usamos dados técnicos filtrados, como rota padronizada, status e
                            duração, para diagnosticar falhas. Métricas opcionais são desligadas por
                            padrão. Quando autorizadas, usam contagens agregadas e chaves aleatórias
                            limitadas no tempo, sem identificação acadêmica nem gravação de sessão.
                        </p>
                    </PolicyCard>
                    <PolicyCard icon={FileDown} title="Como exportar seus dados">
                        <p>
                            Com a conta aberta, Exportar meus dados, em <DataUsageLink />, baixa um
                            arquivo JSON com o perfil, configurações, calendário, presenças, grades,
                            simulações e o que foi consultado no SIGAA e continua neste aparelho. O
                            arquivo é montado no próprio navegador: o servidor não guarda dados da
                            sua conta e nada é enviado a ele. Senha, sessão, chaves de publicações e
                            chamados, carteirinha, foto e bio ficam de fora.
                        </p>
                    </PolicyCard>
                    <PolicyCard icon={Cookie} title="Como controlar e remover dados">
                        <p>
                            Use <DataUsageLink /> para apagar o que está neste aparelho. Para editar
                            ou apagar suas publicações, guarde a chave criada neste aparelho. Se
                            perder a chave, use a denúncia ou abra um chamado em Suporte e ajuda
                            para pedir revisão ou remoção. Descreva a situação sem enviar dados
                            pessoais.
                        </p>
                    </PolicyCard>
                </section>
                <section aria-labelledby="termos-de-servico" className="flex flex-col gap-3">
                    <h2 id="termos-de-servico" className="scroll-mt-6 text-xl font-bold">
                        Termos de serviço
                    </h2>
                    <PolicyCard icon={FileText} title="Finalidade e limites">
                        <p>
                            O Followw é um projeto independente que facilita o acesso aos serviços
                            da UnB. A disponibilidade e a atualização dependem das fontes. Confirme
                            horários, ofertas, prazos e procedimentos acadêmicos nos canais
                            oficiais.
                        </p>
                    </PolicyCard>
                    <PolicyCard icon={Users} title="Como participar da comunidade">
                        <p>
                            Você pode consultar áreas públicas sem login. Para contribuir, entre com
                            o SIGAA. A edição de contribuições próprias usa a chave da publicação.
                            Grupos de turma admitem edição colaborativa. Compartilhe apenas conteúdo
                            que você tenha autorização para publicar.
                        </p>
                        <p>
                            Em Achados e perdidos, siga a orientação da UnB para entregar e
                            recuperar objetos. Os avisos arquivados continuam públicos até a
                            exclusão. Os prazos aparecem no mural. Renovar não adia a exclusão e
                            fotos antigas podem sair antes por limite de espaço.
                        </p>
                    </PolicyCard>
                    <PolicyCard icon={ShieldCheck} title="Uso responsável e moderação">
                        <p>
                            Não sobrecarregue o serviço, burle restrições, acesse contas sem
                            autorização ou use informações para expor, perseguir ou assediar
                            pessoas. A moderação pode restringir o acesso e remover conteúdo
                            abusivo. Use Suporte e ajuda para solicitar revisão.
                        </p>
                    </PolicyCard>
                    <PolicyCard icon={ShieldCheck} title="Monitor de vagas">
                        <p>
                            Funciona sem login. Cada turma acompanhada é guardada separada, sem nada
                            que ligue uma à outra ou a você: um resumo irreversível de uma chave
                            criada no seu aparelho e o endereço de aviso lacrado, que o servidor não
                            consegue abrir. A lista para religar os avisos fica cifrada. O serviço
                            de notificação do navegador (Google, Apple, Mozilla ou Microsoft)
                            entrega o aviso. Tudo é apagado no fim da matrícula extraordinária, ou
                            quando você quiser.
                        </p>
                    </PolicyCard>
                    <PolicyCard icon={ExternalLink} title="Páginas e ferramentas externas">
                        <p>
                            Atalhos, como os do Mural UnB, abrem outros serviços. As regras de uso e
                            privacidade do destino se aplicam. O Followw não importa os dados do
                            Portal da Transparência.
                        </p>
                    </PolicyCard>
                </section>
            </div>
        </main>
    );
}

/** Fica no Perfil, e abre também sem entrar na conta. */
function DataUsageLink() {
    return (
        <Link to="/perfil/dados" className="text-primary underline underline-offset-4">
            Uso de dados
        </Link>
    );
}
