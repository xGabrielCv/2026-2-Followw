# Créditos e licença

## Quem fez

O Followw UnB é fruto do trabalho de estudantes da UnB. A lista de pessoas está em
[Contribuidores](contribuidores.md).

## Projetos de origem

- [Followw UnB](https://github.com/unb-mds/2026-2-Followw), projeto original da disciplina de Métodos de
  Desenvolvimento de Software (MDS/UnB), do qual este repositório é um fork.
- [Tamburetei UnB](https://github.com/unb-mds/2026-02-TambureteiUnB), de onde vêm dados abertos e referências, como
  as notas de corte históricas do PAS e as taxas de aprovação por matéria.
- [Anuário Estatístico da UnB](https://repositoriodpo.unb.br/anuarios/), do Decanato de Planejamento, Orçamento e
  Avaliação Institucional (DPO/UnB). Os números por curso (ingressantes, formados, trancados e desligamentos) são
  lidos direto do Anuário, com as contas conferidas. As edições antigas (em PDF, a partir de 2013) foram lidas uma vez
  e guardadas num arquivo de números agregados; as edições novas são procuradas sozinhas quando o DPO publica, e o
  Tamburetei fica só com as taxas de aprovação por matéria.

## Tecnologias

Python e FastAPI no servidor, PostgreSQL como banco, React com TanStack Start no site, e MkDocs Material nesta
documentação.

## Licença

O código é distribuído sob a [licença MIT](https://github.com/xGabrielCv/2026-2-Followw/blob/main/LICENSE).

!!! note "Independência"
    O Followw não tem vínculo oficial com a UnB, o STI, o Cebraspe nem com o SIGAA.
