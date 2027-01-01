# Diferenças em relação ao original

O Followw UnB nasceu no projeto de Métodos de Desenvolvimento de Software da UnB
([repositório original](https://github.com/unb-mds/2026-2-Followw)) e incorpora dados abertos e ideias do
[Tamburetei UnB](https://github.com/unb-mds/2026-02-TambureteiUnB). Este repositório é um **fork com vida própria**.
Todo o crédito pelas bases vai às equipes originais.

## O que foi mantido

- **O propósito:** reunir o SIGAA e a vida na UnB num app rápido, usável no celular e sem depender de cadastro.
- **O foco em privacidade:** os dados acadêmicos do estudante ficam no aparelho dele.
- **As fontes públicas:** catálogo de matérias, turmas, cursos, cardápio do RU e calendário.
- **O código aberto**, com a licença MIT.

## O que este fork decidiu fazer diferente

| Tema | No fork |
| --- | --- |
| **Dados no servidor** | Nenhum dado acadêmico individual é guardado. A sessão e o cofre ficam cifrados no navegador |
| **Comunidade** | Sem nome nem matrícula de quem escreve, e cifrada em repouso: avaliações, dúvidas, guias, materiais, grupos, achados e perdidos |
| **Dados pessoais em textos** | Filtro automático de CPF, matrícula, e-mail e telefone em todos os campos, com aviso e chamado de suporte ligado ao envio barrado |
| **Revisão de envios** | Fila de aprovação com tempo configurável, por tipo de conteúdo |
| **Avaliações de professores** | Mais critérios, escolhas fechadas e resumos por critério, sempre sem identificar o autor |
| **Materiais das matérias** | Verificação e reconstrução dos arquivos, remoção de metadados e leitura do texto interno para barrar dados pessoais |
| **Suporte** | Chamados sem login, ligados ao aparelho, com código de recuperação |
| **Simuladores** | Simulador de grades com otimizador e PDF, de IRA e MP, de faltas/trancamento, de integralização, de notas do PAS e comparador de cursos e turnos, além da calculadora de notas de cada turma |
| **Agenda** | Provas e entregas do SIGAA junto dos seus lembretes, e o calendário em `.ics` para levar a outro aplicativo |
| **Wrapped** | Retrospectiva do período calculada no aparelho, com janela configurável e cartas extras opcionais |
| **Mural UnB** | Atalhos organizados para os serviços oficiais da Universidade, com favoritos locais e verificação diária de links |
| **Interface** | Visual próprio, pensado primeiro para o celular, com tema claro, escuro ou o do sistema e acessibilidade por teclado e leitor de tela |
| **Moderação e avisos** | Equipe de moderação própria e avisos públicos de manutenção dentro do app |
| **Aviso de novidades** | Pop-up "O que há de novo" com o texto da última versão publicada |

## Acompanhando o original

As mudanças do projeto original são analisadas e aproveitadas quando fazem sentido para esta arquitetura. O que não
se encaixa (por exemplo, telas que o fork não tem) é descartado de propósito, e a história continua ligada ao
original.
