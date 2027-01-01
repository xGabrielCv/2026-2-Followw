# Uso de dados e controle

Em **Perfil → Dados e privacidade → Uso de dados**, o app mostra, em linguagem simples, o que existe no seu aparelho e
dá a você o controle.

## O que você encontra lá

- **Categorias de dados:** o que fica guardado no aparelho (preferências, calendário, grades, simulações, cópia dos
  dados acadêmicos) e o que é só da sessão.
- **Tempo de guarda:** escolha entre 7, 30, 90 ou 400 dias. O padrão é 30. O prazo conta da última vez que
  cada informação foi salva ou alterada: um calendário ou uma grade sem alteração nesse tempo é apagado, mesmo com uso
  diário. Exporte um backup do que quiser guardar por mais tempo.
- **Limpeza:** apague os dados do aparelho a qualquer momento. Turmas, menções e frequência voltam quando você entra
  de novo; calendário, marcações, notas anotadas, grades e configurações, não.
- **Exportar meus dados:** com a conta aberta, baixe uma cópia legível (JSON) do que o Followw tem sobre você neste
  aparelho. Veja [abaixo](#exportar-os-seus-dados).
- **Backup:** exporte e importe suas marcações, notas anotadas e planos para levar de um aparelho a outro.
- **Compartilhamento de índices:** ligue ou desligue a liberação dos percentuais das suas turmas encerradas nas
  estatísticas públicas.
- **Métricas opcionais:** autorize ou não, a qualquer hora (começam desligadas).

!!! note "O servidor não tem uma lista de usuários"
    A tela de uso de dados descreve o que está **no seu navegador**. O Followw não guarda um cadastro seu para consultar.

## O que acontece com cada tipo de dado

| Tipo | Onde fica | Por quanto tempo | Como apagar |
| --- | --- | --- | --- |
| Sessão do SIGAA (matrícula e senha) | Cookie cifrado no navegador | Até 8 horas | Sair da conta |
| Dados acadêmicos (turmas, notas, frequência) e carteirinha do RU | Cofre cifrado do aparelho | O prazo que você escolheu | Uso de dados |
| Preferências, grades, simulações e notas anotadas | Cofre cifrado do aparelho | O prazo que você escolheu | Uso de dados |
| Vínculo escolhido, para quem tem mais de um | Cookie cifrado no navegador | Até sair da conta | Sair da conta |
| Documentos (carteirinha, histórico, atestado e relatório de notas) | Não ficam guardados: passam pela memória do servidor até chegar a você | Só durante o pedido | Nada a apagar |
| Chaves das suas publicações | Aparelho | Até você limpar o navegador | Limpar o navegador (ou pedir remoção por chamado) |
| Publicações da comunidade | Servidor, cifradas | Até serem apagadas ou removidas | Com a chave da publicação |
| Denúncias e chamados | Servidor, cifrados: a denúncia só para a moderação; o chamado, também para quem tem a chave | Sem prazo fixo | Pedir por chamado |
| Turmas acompanhadas no Monitor de vagas | Servidor, uma a uma, sem ligação entre elas ou com você | Até o fim da matrícula extraordinária | No próprio monitor |
| Percentuais das turmas encerradas | Servidor, sem ligação com você | Enquanto a turma existir no catálogo | Desligar o compartilhamento tira a sua liberação das estatísticas públicas; o percentual da turma continua |

## Exportar os seus dados

O arquivo traz o perfil, configurações, histórico importado, matriz escolhida, calendário, presenças, grades, notas
anotadas, simulações, checklist de formatura, emblemas e o que foi consultado no SIGAA e continua neste aparelho. Ele
é **montado no próprio navegador**: o servidor não guarda dados da sua conta e nada é enviado a ele.

Ficam de fora senha, sessão, chaves de publicações e de chamados, carteirinha, foto, bio e dados de outras pessoas,
além das preferências do planejador do fluxo, do rascunho do simulador do PAS e da marca das postagens lidas. O
arquivo tem dados pessoais em texto aberto: guarde-o com cuidado. Ele é para você ler; para levar planos e marcações a
outro aparelho, use o **Backup**. A opção pode não estar disponível em todos os momentos.

## Antes de limpar o navegador

Limpar os dados do navegador apaga também as **chaves das suas publicações**. Sem elas, você não consegue mais editar ou
apagar o que publicou, e o backup não as leva, por segurança: quem tivesse o arquivo poderia agir no seu lugar. Edite ou
apague antes o que não quiser deixar no ar. Depois disso, só por [chamado de suporte](comunidade/suporte.md).

Para planos, marcações e configurações, faça o **Backup** em **Perfil → Dados e privacidade** antes de limpar.
