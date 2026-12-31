# Política de privacidade

Esta é a versão explicada da política que o app mostra na tela de entrada (**Privacidade e termos**). Em caso de diferença,
vale o texto dentro do app, que é sempre o mais recente.

## Quem acessa o quê

| Área | Precisa de login? | O que acontece com os dados |
| --- | --- | --- |
| Cardápio, busca, cursos, fluxo, calendário | Não | Só informações públicas da UnB, sem nada sobre você |
| Suas turmas, notas, frequência, perfil | Sim, com o SIGAA | Buscados na hora e guardados **só no seu aparelho** |
| Comunidade (ler) | Não | Conteúdo público e anônimo |
| Comunidade (publicar, avaliar, enviar arquivos) | Sim | Conteúdo público, **sem nome nem matrícula** |
| Denúncias e chamados de suporte | Não | Ficam com a moderação e com quem tem a chave do chamado |

## Sua conta e sua sessão

A conta é a do SIGAA. O Followw usa o acesso da própria UnB para entrar e mantém a sessão em um cookie protegido, por até
8 horas. **Senha, matrícula, notas, frequência e histórico acadêmico não ficam no banco de dados nem nos registros do
Followw.** O servidor consulta o SIGAA para responder ao seu pedido e esquece.

## Por que pedimos a senha do SIGAA

O SIGAA e o login único da UnB não oferecem uma forma oficial de um aplicativo de estudantes entrar em seu nome. Por
isso, consultar suas turmas e documentos exige matrícula e senha. A senha não é gravada no banco nem nos registros: fica
num cookie cifrado no seu navegador, que o código da página não lê, por até 8 horas, e o servidor a abre só na memória
para falar com o SIGAA. Quem opera o servidor conseguiria alterar o código para capturá-la, como em qualquer serviço que
receba senha; o código é aberto para que qualquer pessoa confira.

## O que fica no seu aparelho

Preferências, calendário, grades, simulações e a cópia dos seus dados acadêmicos ficam **cifrados no navegador**, por 30
dias por padrão. Você pode escolher 7, 30, 90 ou 400 dias, ou apagar tudo, em **Perfil → Uso de dados**. Esse prazo não
prolonga o seu login.

!!! warning "Limites da proteção local"
    A cifra do aparelho não protege contra código malicioso no site nem contra alguém que use seu aparelho desbloqueado. O
    arquivo de backup que você exporta pode conter dados acadêmicos legíveis: guarde-o bem e não o compartilhe.

## Compartilhar índices (opcional)

Quando alguém consulta uma turma **já encerrada**, o Followw pode guardar os percentuais de aprovação dela, sem menção
individual e sem registro de quem consultou. Esses números só entram nas estatísticas públicas se alguém da turma
**liberar**. É opcional e você pode desligar quando quiser: a sua liberação é retirada, e o percentual da turma continua
guardado.

## O que você publica

Avaliações, guias, materiais, grupos, dúvidas e avisos são **públicos**. Para publicar, o app usa uma autorização
temporária de uso único, separada da sua sessão acadêmica. Cada publicação nasce com uma **chave aleatória que fica no seu
navegador**: o servidor guarda só uma verificação dela, sem ligação com nome ou matrícula. É essa chave que permite editar
ou apagar o que você publicou.

Os textos e arquivos ficam cifrados no armazenamento, mas o sistema e a moderação conseguem lê-los para funcionar. Por
isso:

- **não envie** nomes, contatos, documentos, rostos ou credenciais, seus ou de outras pessoas;
- nos textos, o app barra CPF, matrícula, e-mail e telefone; nos arquivos, ele só reconhece parte dos casos de CPF e
  matrícula escritos em texto e **não lê imagens nem páginas escaneadas**: confira antes de enviar;
- a limpeza de metadados dos arquivos **não remove** o que estiver visível no próprio conteúdo.

Isso reduz o risco, mas **não garante anonimato absoluto**: o que você escreve pode, por si só, revelar quem é você.

## Dados técnicos e métricas

Para diagnosticar falhas, o Followw guarda dados técnicos filtrados, como a rota acessada, o resultado e a duração. Métricas
opcionais vêm **desligadas por padrão**; quando você as autoriza, usam apenas contagens agregadas, sem identificar você e
sem gravar a sessão. A operação também recebe dados transitórios de conexão, necessários para responder e para impedir
abuso.

## Seus direitos na prática

- **Ver e apagar** o que está no seu aparelho: Perfil → Uso de dados.
- **Exportar** uma cópia dos seus dados: Perfil → Uso de dados → [Exportar meus dados](uso-de-dados.md).
- **Editar ou apagar** o que você publicou: use a chave guardada no aparelho onde publicou.
- **Perdeu a chave?** Use a denúncia ou abra um chamado em Suporte e ajuda para pedir revisão ou remoção, descrevendo a
  situação **sem dados pessoais**.
