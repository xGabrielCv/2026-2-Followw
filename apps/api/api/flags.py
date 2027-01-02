"""Partes do sistema que o administrador liga e desliga pelo painel, e os links das ferramentas."""

import json
from typing import Literal

from fastapi import Depends, HTTPException
from sqlalchemy import select
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.ext.asyncio import AsyncSession

from api.db.main import Database, DatabaseDep
from api.db.models import SystemFlag, SystemText
from api.db.texts import read_text

FlagKey = Literal[
    "materials",
    "material_requests",
    "forum",
    "reviews",
    "groups",
    "tutorials",
    "reports",
    "lost_items",
    "doc_student_card",
    "doc_transcript",
    "doc_enrollment",
    "doc_grades",
    "data_export",
    "password_explainer",
    "classroom_scores",
    "calendar_file",
    "background_sync",
]

# Escritas da comunidade (ligadas por padrão): desligar para conter spam ou manutenção.
# ligar um desliga o outro
EXCLUSIVE_FLAGS = {"wrapped": "recap", "recap": "wrapped"}

FLAGS: dict[str, str] = {
    "materials": "Envio de materiais",
    "material_requests": "Pedidos de material (aba Pedidos, novos pedidos e atendimento)",
    "forum": "Novas dúvidas, posts e respostas",
    "reviews": "Novas avaliações de docentes",
    "groups": "Edição dos grupos das turmas",
    "tutorials": "Envio de guias",
    "reports": "Denúncias e pedidos de exclusão",
    "lost_items": "Novos avisos de achados e perdidos",
    "doc_student_card": "Baixar a carteirinha estudantil",
    "doc_transcript": "Baixar o histórico acadêmico",
    "doc_enrollment": "Emitir o atestado de matrícula",
    "doc_grades": "Emitir o relatório de notas",
    "data_export": "Botão Exportar meus dados (Uso de dados)",
    "classroom_scores": "Calculadora de notas na página da turma (conta no aparelho)",
    "calendar_file": "Calendário: baixar arquivo para outra agenda (.ics)",
    "background_sync": "Carregamento em segundo plano (turmas, frequência e postagens antes de abrir)",
    "password_explainer": "Explicação 'Por que pedimos a senha do SIGAA?' no login",
    "done_notice": "Confirmação na tela depois de publicar, editar ou apagar na Comunidade",
    "telemetry": "Contagem de uso com consentimento",
    "current_plan": "Adicionar turmas do semestre atual no simulador (fora da matrícula)",
    "absence_hours": "Simulador de faltas abre contando por hora-aula (o padrão é por dia)",
    "compact_cards": "Cartões do menu Mais, do Mural UnB e do planejamento compactos (descrição em até 2 linhas)",
    "graduation_notice": "Pop-up obrigatório de aviso ao abrir o Planejamento de formatura",
    "dpo_preliminar": "Exibir edição preliminar do Anuário DPO no destaque e permitir escolha no app",
    "campus_radar": "Radar DPO por campus em Estatísticas comparadas",
    "retention_ranking": "Ranking público de retenção e aprovação em Estatísticas",
    "specific_eq_alerts": "Alertas de validade em equivalências específicas de matriz",
    "free_credit_sim": "Estimador geral de créditos livres, extensão e complementares",
    "pas_simulator": "Simulador local de nota de corte do PAS",
    "course_compare": "Comparador lado a lado de cursos e turnos",
    "mural_favorites": "Favoritos locais no Mural UnB (fixar até 4 cartões)",
    "wrapped": "Wrapped: retrospectiva do período (desligado, some tudo)",
    "wrapped_home_card": "Wrapped: cartão na Início",
    "wrapped_preload": "Wrapped: preparar dados no navegador em segundo plano",
    "wrapped_classmates": "Cartas do Wrapped com colegas de turma",
    "wrapped_compare_pace": "Wrapped: comparar o ritmo com o fluxo padrão do curso",
    "wrapped_compare_classrooms": "Wrapped: comparar a aprovação com os alunos das mesmas turmas",
    "wrapped_compare_approval": "Wrapped: comparar a aprovação com o Anuário do curso (DPO)",
    "wrapped_audit": "Wrapped: tela de conferência dos números (só no aparelho)",
    "wrapped_card_busy_day": "Wrapped (carta extra): dia da semana mais cheio de aulas",
    "wrapped_card_busy_month": "Wrapped (carta extra): mês mais cheio de aulas",
    "wrapped_card_streak": "Wrapped (carta extra): maior sequência de dias sem falta",
    "wrapped_card_timeline": "Wrapped (carta extra): linha do tempo dos semestres",
    "wrapped_card_campus_days": "Wrapped (carta extra): dias em que foi à aula",
    "wrapped_card_hours": "Wrapped (carta extra): horas em sala de aula",
    "demand_ranking": "Ranking de concorrência e vagas sem preencher em Estatísticas comparadas",
    "semester_quick_actions": "Mural UnB destaca os serviços da época do semestre (calendário acadêmico)",
    "unb_contacts": "Diretório de contatos oficiais por unidade no Mural UnB",
    "link_check": "Verificação automática diária dos links do Mural UnB e das ferramentas",
    "semester_lock": "Opção de trancamento geral do semestre no simulador de trancamento",
    "multiple_links": "Login de quem tem mais de um vínculo na UnB (pergunta qual usar)",
    "test_account": "Conta de teste com dois vínculos (nunca funciona em produção)",
    "recap": "Recap mensal (desligado, some tudo)",
}

UNB_LINKS = {
    "unb_calouros": (
        "Boas-vindas aos calouros",
        "https://vempraunb.unb.br/boasvindas/",
    ),
    "unb_confirmacao_curso": (
        "Confirmação de curso",
        "https://saa.unb.br/confirmacao-de-curso/",
    ),
    "unb_calendario": (
        "Calendário da graduação",
        "https://saa.unb.br/calendario-academico-graduacao/",
    ),
    "unb_matricula": (
        "Matrícula em disciplinas",
        "https://saa.unb.br/matricula-em-disciplinas/",
    ),
    "unb_turmas_publicas": (
        "Turmas e componentes (SIGAA público)",
        "https://sigaa.unb.br/sigaa/public/turmas/listar.jsf",
    ),
    "unb_sigaa": ("Portal SIGAA UnB", "https://sig.unb.br/sigaa"),
    "unb_noticias": ("UnB Notícias", "https://noticias.unb.br/"),
    "unb_assistencia": (
        "Assistência estudantil",
        "https://portal.unb.br/servicos/assistencia-estudantil",
    ),
    "unb_moradia": (
        "Moradia estudantil",
        "https://dds.dac.unb.br/casa-do-estudante-universitario/",
    ),
    "unb_auxilios": ("Auxílios estudantis", "https://dds.dac.unb.br/programas-3/"),
    "unb_mapas": ("Mapas dos campi", "https://vempraunb.unb.br/localizacao/"),
    "unb_ensalamento": (
        "Ensalamento e salas de uso comum",
        "https://prefeitura.unb.br/ensalamento-e-mapa-de-salas/",
    ),
    "unb_curriculos": (
        "Currículo e integralização",
        "https://sigaa.unb.br/sigaa/public/curso/lista.jsf?aba=p-ensino&nivel=G",
    ),
    "unb_normas": ("Normas da graduação", "https://deg.unb.br/legislacoes-estudante/"),
    "unb_formularios": ("Formulários acadêmicos", "https://saa.unb.br/formularios/"),
    "unb_documentos": (
        "Documentos acadêmicos",
        "https://saa.unb.br/documentos-academicos/",
    ),
    "unb_conferir_documento": (
        "Autenticidade de documentos",
        "https://sei.unb.br/sei/controlador_externo.php?acao=documento_conferir&id_orgao_acesso_externo=0",
    ),
    "unb_sei": (
        "Peticionamento no SEI",
        "https://saa.unb.br/peticionamento-eletronico-sei-unb/",
    ),
    "unb_regras": ("Manual e serviços da UnB", "https://boasvindas.unb.br/servicos/"),
    "unb_identidade": (
        "Identidade estudantil",
        "https://boasvindas.unb.br/identidade-estudantil/",
    ),
    "unb_aprender": ("Aprender 3", "https://aprender3.unb.br/"),
    "unb_ead": ("Educação a distância (CEAD)", "https://cead.unb.br/"),
    "unb_conta_digital": (
        "Conta e e-mail institucional",
        "https://sti.unb.br/estudante/",
    ),
    "unb_atendimento_ti": (
        "Suporte e chamados de TI",
        "https://atendimento.unb.br/",
    ),
    "unb_passe": ("Passe Livre Estudantil", "https://saa.unb.br/passe-estudantil/"),
    "unb_transporte": (
        "Transporte intercampi",
        "https://portal.unb.br/institucional-rodape/transportes",
    ),
    "unb_circular": (
        "Circular Darcy Ribeiro",
        "https://prefeitura.unb.br/intracampus/",
    ),
    "unb_ru_unidades": ("Restaurantes universitários", "https://ru.unb.br/unidades/"),
    "unb_biblioteca": (
        "Biblioteca e espaços de estudo",
        "https://bce.unb.br/saloes-de-estudo/",
    ),
    "unb_acervo": (
        "Empréstimos e acervo da BCE",
        "https://bce.unb.br/emprestimos/emprestimo-de-materiais/",
    ),
    "unb_biblioteca_autosservico": (
        "Autosserviço da biblioteca",
        "https://bce.unb.br/autosservico/",
    ),
    "unb_revistas": (
        "Periódicos científicos da UnB",
        "https://bce.unb.br/bibliotecas-digitais/portal-de-periodicos-da-unb/",
    ),
    "unb_pos_graduacao": (
        "Programas de pós-graduação",
        "https://dpg.unb.br/programas-de-pos-graduacao/",
    ),
    "unb_repositorio": (
        "Repositório da pós-graduação",
        "https://dpg.unb.br/repositorio-institucional-da-unb/",
    ),
    "unb_rede": ("Wi-Fi e serviços digitais", "https://sti.unb.br/servicos/"),
    "unb_etir": ("Segurança da informação (ETIR)", "https://etir.unb.br/"),
    "unb_acessibilidade": (
        "Acessibilidade",
        "https://acessibilidade.unb.br/servicos-de-acessibilidade/",
    ),
    "unb_transporte_acessivel": (
        "Transporte acessível",
        "https://acessibilidade.unb.br/transporte-no-campus/",
    ),
    "unb_saude": (
        "Acolhimento psicossocial",
        "https://dasu.unb.br/coordenacao-de-atencao-psicossocial/",
    ),
    "unb_hub": (
        "Hospital Universitário (HUB)",
        "https://www.gov.br/hubrasil/pt-br/hospitais-universitarios/regiao-centro-oeste/hub-unb",
    ),
    "unb_direitos": ("Direitos humanos e acolhimento", "https://sdh.unb.br/"),
    "unb_seguranca": ("Segurança nos campi", "https://prefeitura.unb.br/seguranca/"),
    "unb_perdidos_oficial": (
        "Achados e perdidos oficial",
        "https://prefeitura.unb.br/2026/04/22/servico-de-achados-e-perdidos-da-universidade-de-brasilia/",
    ),
    "unb_estagio": (
        "Regras de estágio",
        "https://deg.unb.br/legislacoes-estagio-graduacao/",
    ),
    "unb_estagio_documentos": (
        "Documentos de estágio",
        "https://deg.unb.br/pfestagiograduacao/",
    ),
    "unb_aproveitamento": (
        "Aproveitamento de estudos",
        "https://deg.unb.br/aproveitamento-de-estudos/",
    ),
    "unb_trancamento": ("Trancamento de matrícula", "https://deg.unb.br/trancamento/"),
    "unb_mudanca_curso": (
        "Mudança de curso e dupla diplomação",
        "https://saa.unb.br/dupla-diplomacao-e-mudanca-de-curso/",
    ),
    "unb_aluno_especial": (
        "Aluno especial",
        "https://saa.unb.br/aluno-especial-graduacao/",
    ),
    "unb_tcc": (
        "TCC e depósito na biblioteca",
        "https://bce.unb.br/bibliotecas-digitais/bdm/",
    ),
    "unb_enade": ("ENADE na UnB", "https://deg.unb.br/enade/"),
    "unb_diplomas": (
        "Colação de grau e diplomas",
        "https://saa.unb.br/diplomas-e-certificados/",
    ),
    "unb_monitoria": ("Monitoria", "https://deg.unb.br/monitoria/"),
    "unb_proic": ("Iniciação científica", "https://proic.unb.br/"),
    "unb_pet": ("Programa de Educação Tutorial", "https://deg.unb.br/pet/"),
    "unb_extensao": ("Extensão e bolsas", "https://dex.unb.br/fazerextensao/"),
    "unb_inovacao": ("Inovação, CDT e PCTec", "https://cdt.unb.br/"),
    "unb_semana_universitaria": (
        "Semana Universitária",
        "https://dex.unb.br/semanauniversitariaunb/",
    ),
    "unb_cultura": ("Difusão cultural (DDC)", "https://ddc.unb.br/"),
    "unb_midia": ("UnBTV e Editora UnB", "https://unbtv.unb.br/"),
    "unb_idiomas": ("UnB Idiomas", "https://unbidiomas.unb.br/"),
    "unb_intercambio": (
        "Intercâmbio",
        "https://int.unb.br/programa-de-mobilidade-academica-internacional/",
    ),
    "unb_mobilidade_nacional": (
        "Mobilidade acadêmica nacional",
        "https://deg.unb.br/mobilidade/",
    ),
    "unb_eventos": (
        "Apoio para eventos",
        "https://deg.unb.br/apoio_participacao_eventos/",
    ),
    "unb_esporte": ("Esporte e lazer", "https://esporte.unb.br/programas-e-acoes/"),
    "unb_representacao": (
        "Representação estudantil",
        "https://deac.unb.br/coordenacao-de-organizacoes-comunitarias-coc/",
    ),
    "unb_ouvidoria": ("Ouvidoria da UnB", "https://ouvidoria.unb.br/"),
    "unb_formas_ingresso": (
        "Formas de ingresso na UnB",
        "https://saa.unb.br/formas-de-ingresso/",
    ),
    "unb_vestibular": (
        "Vestibular e PAS (Cebraspe)",
        "https://www.cebraspe.org.br/vestibular-unb-publicacoes/",
    ),
    "unb_transparencia": (
        "Portal da Transparência",
        "https://portaldatransparencia.gov.br/orgaos/26271-fundacao-universidade-de-brasilia",
    ),
    "unb_em_numeros": (
        "UnB em números",
        "https://unb.br/institucional-rodape/unb-em-numeros",
    ),
    "unb_dados_abertos": (
        "Portal de Dados Abertos da UnB",
        "https://dados.unb.br/",
    ),
    "unb_repositorio_dpo": (
        "Repositório de Dados do DPO",
        "https://repositoriodpo.unb.br/",
    ),
    "unb_dpo": (
        "Diretoria de Planejamento e Orçamento (DPO)",
        "https://dpo.unb.br/",
    ),
    "unb_anuario": (
        "Anuário Estatístico da UnB",
        "https://anuariounb2026.netlify.app/grad.html",
    ),
    "unb_extensao_fazer": (
        "Como fazer extensão na UnB (DEX)",
        "https://dex.unb.br/fazerextensao/",
    ),
    "unb_extensao_fcte": (
        "Campus Gama (FCTE) — Portal e cursos",
        "https://fcte.unb.br/",
    ),
    "unb_extensao_fce": (
        "Campus Ceilândia (FCE/FCTS) — Extensão",
        "https://fcts.unb.br/extensao/",
    ),
    "unb_complementares_fce": (
        "Atividades complementares (FCE/FCTS)",
        "https://fcts.unb.br/atividades-complementares/",
    ),
    "unb_extensao_sigaa": (
        "Ações de extensão no SIGAA público",
        "https://sigaa.unb.br/sigaa/public/extensao/consulta_extensao.jsf",
    ),
}

# Destinos extras configuráveis para cartões com mais de um site oficial.
UNB_EXTRA_LINKS: dict[str, tuple[str, tuple[tuple[str, str, str], ...]]] = {
    "unb_calouros": (
        "Portal Vem pra UnB",
        (
            (
                "unb_calouros_manual",
                "Manual do Calouro (DEG)",
                "https://deg.unb.br/manual-do-calouro/",
            ),
            (
                "unb_calouros_matricula",
                "Guia de matrícula (Vem pra UnB)",
                "https://vempraunb.unb.br/matricula/",
            ),
            (
                "unb_calouros_estudantes",
                "Manual para estudantes",
                "https://boasvindas.unb.br/manual-estudantes/",
            ),
        ),
    ),
    "unb_calendario": (
        "Calendário da graduação (SAA)",
        (
            (
                "unb_calendario_pos",
                "Calendário da pós-graduação (SAA)",
                "https://saa.unb.br/calendario-academico-pos-graduacao/",
            ),
            (
                "unb_calendario_todos",
                "Todos os calendários da UnB",
                "https://saa.unb.br/calendarios-unb/",
            ),
        ),
    ),
    "unb_matricula": (
        "Etapas e critérios na SAA",
        (
            ("unb_matricula_sigaa", "Acessar SIGAA UnB", "https://sig.unb.br/sigaa"),
            (
                "unb_matricula_faq",
                "Perguntas frequentes (SAA)",
                "https://saa.unb.br/perguntas-frequentes/",
            ),
        ),
    ),
    "unb_identidade": (
        "Portal de boas-vindas",
        (
            (
                "unb_identidade_saa",
                "Identidade estudantil digital (SAA)",
                "https://saa.unb.br/identidade-estudantil-digital/",
            ),
        ),
    ),
    "unb_conta_digital": (
        "Acesso do estudante na STI",
        (
            (
                "unb_conta_sigaa",
                "Sistemas acadêmicos na STI",
                "https://sti.unb.br/sistemas-academicos/",
            ),
            (
                "unb_conta_office",
                "Office 365 para estudantes (SAA)",
                "https://saa.unb.br/office-365/",
            ),
        ),
    ),
    "unb_acervo": (
        "Regras de empréstimo (BCE)",
        (
            (
                "unb_acervo_bases",
                "Bases de dados e e-books (BCE)",
                "https://bce.unb.br/bases-de-dados-de-acesso-restrito/",
            ),
            (
                "unb_acervo_catalogo",
                "Consulta ao catálogo online (BCE)",
                "https://consulta.bce.unb.br/",
            ),
        ),
    ),
    "unb_diplomas": (
        "Orientações na SAA",
        (
            (
                "unb_diplomas_mec",
                "Validação de diploma digital",
                "https://diplomaies.unb.br/",
            ),
        ),
    ),
    "unb_aprender": (
        "Aprender 3",
        (
            (
                "unb_aprender2",
                "Aprender 2 (cursos do CEAD)",
                "https://aprender2.unb.br/",
            ),
        ),
    ),
    "unb_turmas_publicas": (
        "Turmas abertas",
        (
            (
                "unb_turmas_componentes",
                "Componentes curriculares",
                "https://sigaa.unb.br/sigaa/public/componentes/busca_componentes.jsf?aba=p-ensino",
            ),
            (
                "unb_turmas_docentes",
                "Docentes da UnB",
                "https://sigaa.unb.br/sigaa/public/docente/busca_docentes.jsf?aba=p-academico",
            ),
        ),
    ),
    "unb_mapas": (
        "Mapas e localização dos campi",
        (
            (
                "unb_mapas_campi",
                "Conheça os campi",
                "https://unb.br/institucional-rodape/campi",
            ),
        ),
    ),
    "unb_formularios": (
        "Formulários acadêmicos (SAA)",
        (
            (
                "unb_formularios_mais",
                "Outros formulários (SAA)",
                "https://saa.unb.br/formularios-2/",
            ),
            (
                "unb_formularios_desligamento",
                "Desligamento voluntário (SAA)",
                "https://saa.unb.br/desligamento-voluntario/",
            ),
        ),
    ),
    "unb_documentos": (
        "Documentos acadêmicos (SAA)",
        (
            ("unb_documentos_taxas", "Taxas (SAA)", "https://saa.unb.br/taxas/"),
            (
                "unb_documentos_revalidacao",
                "Revalidação de diploma estrangeiro",
                "https://rrde.unb.br/",
            ),
        ),
    ),
    "unb_biblioteca": (
        "Salões de estudo",
        (
            (
                "unb_biblioteca_campi",
                "Bibliotecas dos campi",
                "https://bce.unb.br/bibliotecas-setoriais/",
            ),
            (
                "unb_biblioteca_funcionamento",
                "Funcionamento da BCE",
                "https://bce.unb.br/funcionamento-da-bce/",
            ),
        ),
    ),
    "unb_tcc": (
        "Depósito de TCC (BDM)",
        (
            (
                "unb_tcc_ficha",
                "Ficha catalográfica (BCE)",
                "https://bce.unb.br/elaboracao-de-fichas-catalograficas/",
            ),
            (
                "unb_tcc_turnitin",
                "Verificação de similaridade (Turnitin)",
                "https://bce.unb.br/turnitin/",
            ),
        ),
    ),
    "unb_normas": (
        "Legislação do estudante (DEG)",
        (
            (
                "unb_normas_saa",
                "Normativos da graduação (SAA)",
                "https://saa.unb.br/legislacao-de-graduacao/",
            ),
            (
                "unb_normas_estatuto",
                "Estatuto e Regimento Geral (PDF)",
                "https://unb.br/images/Documentos/Estatuto_e_Regimento_Geral_UnB.pdf",
            ),
        ),
    ),
    "unb_transparencia": (
        "Portal da Transparência (CGU)",
        (
            (
                "unb_transparencia_unb",
                "Prestação de contas da UnB",
                "https://unb.br/institucional/transparencia-e-prestacao-de-contas",
            ),
            (
                "unb_transparencia_servidores",
                "Servidores da UnB na CGU (órgão 26271)",
                "https://portaldatransparencia.gov.br/servidores/consulta?orgaosServidorExercicio=OR26271",
            ),
            (
                "unb_transparencia_dados",
                "Dados abertos da UnB",
                "https://unb.br/acesso-a-informacao/dados-abertos",
            ),
            (
                "unb_transparencia_licitacoes",
                "Licitações e contratos da UnB",
                "https://unb.br/acesso-a-informacao/licitacoes-e-contratos",
            ),
        ),
    ),
    "unb_ru_unidades": (
        "Unidades do RU",
        (
            (
                "unb_ru_precos",
                "Grupos de acesso e valores",
                "https://ru.unb.br/precos-e-grupos/",
            ),
            (
                "unb_ru_acesso",
                "Orientações para usar o RU",
                "https://ru.unb.br/como-acessar/",
            ),
        ),
    ),
    "unb_auxilios": (
        "Programas de auxílio (DDS)",
        (
            (
                "unb_auxilios_editais",
                "Editais (DDS)",
                "https://dds.dac.unb.br/editais/",
            ),
            (
                "unb_auxilios_socioeconomica",
                "Avaliação socioeconômica (DDS)",
                "https://dds.dac.unb.br/avaliacao-socioeconomica/",
            ),
            (
                "unb_auxilios_alimentacao",
                "Auxílio Alimentação (RU)",
                "https://ru.unb.br/programa-auxilio-alimentacao/",
            ),
        ),
    ),
    "unb_trancamento": (
        "Trancamento (DEG)",
        (
            (
                "unb_trancamento_desligamento",
                "Desligamento voluntário (SAA)",
                "https://saa.unb.br/desligamento-voluntario/",
            ),
        ),
    ),
    "unb_rede": (
        "Serviços da STI",
        (
            (
                "unb_rede_eduroam",
                "UnB Wireless e Eduroam",
                "https://sti.unb.br/unb-wireless-e-eduroam/",
            ),
        ),
    ),
    "unb_atendimento_ti": (
        "Abrir chamado (GLPI)",
        (
            (
                "unb_ti_suporte",
                "Suporte técnico (STI)",
                "https://sti.unb.br/suporte-tecnico/",
            ),
            (
                "unb_ti_manutencoes",
                "Agenda de manutenções (STI)",
                "https://sti.unb.br/agenda-manutencoes-sti/",
            ),
        ),
    ),
    "unb_extensao": (
        "Extensão UnB (DEX)",
        (
            (
                "unb_extensao_editais",
                "Editais e seleções (DEX)",
                "https://dex.unb.br/editais/",
            ),
        ),
    ),
    "unb_formas_ingresso": (
        "Formas de ingresso (SAA)",
        (
            (
                "unb_ingresso_cursos",
                "Cursos de graduação da UnB",
                "https://unb.br/graduacao/cursos",
            ),
            (
                "unb_ingresso_novidades",
                "Novidades no ingresso (DEG)",
                "https://deg.unb.br/novidades-ingresso/",
            ),
        ),
    ),
    "unb_saude": (
        "Acolhimento psicossocial (DASU)",
        (
            ("unb_saude_dasu", "Atenção à saúde (DASU)", "https://dasu.unb.br/"),
            (
                "unb_saude_apoio",
                "Apoio psicológico (portal UnB)",
                "https://unb.br/servicos/apoio-psicologico",
            ),
        ),
    ),
    "unb_ead": (
        "Portal do CEAD",
        (
            ("unb_ead_cursos", "Cursos a distância", "https://cead.unb.br/cursos/"),
            (
                "unb_ead_estudar",
                "Como estudar a distância",
                "https://cead.unb.br/primeiros-passos-como-estudar-a-distancia/",
            ),
        ),
    ),
    "unb_aluno_especial": (
        "Aluno especial na graduação",
        (
            (
                "unb_aluno_especial_pos",
                "Aluno especial na pós-graduação",
                "https://saa.unb.br/aluno-especial-pos-graduacao/",
            ),
        ),
    ),
    "unb_pos_graduacao": (
        "Programas de pós-graduação",
        (
            (
                "unb_pos_editais",
                "Editais de seleção (DPG)",
                "https://dpg.unb.br/editais-de-selecao/",
            ),
            (
                "unb_pos_graduacao_bolsas",
                "Bolsas Demanda Social (DPG)",
                "https://dpg.unb.br/bolsas-demanda-social/",
            ),
        ),
    ),
    "unb_midia": (
        "UnBTV (Canal Universitário)",
        (("unb_midia_editora", "Editora UnB", "https://editora.unb.br/"),),
    ),
    "unb_confirmacao_curso": (
        "Confirmação de curso (SAA)",
        (
            (
                "unb_confirmacao_curso_calendarios",
                "Calendários acadêmicos (SAA)",
                "https://saa.unb.br/calendarios-unb/",
            ),
            (
                "unb_confirmacao_curso_faq",
                "Perguntas frequentes (SAA)",
                "https://saa.unb.br/perguntas-frequentes/",
            ),
        ),
    ),
    "unb_sigaa": (
        "Entrar no SIGAA",
        (
            (
                "unb_sigaa_publico",
                "SIGAA público (sem login)",
                "https://sigaa.unb.br/sigaa/public/home.jsf",
            ),
        ),
    ),
    "unb_noticias": (
        "UnB Notícias",
        (
            (
                "unb_noticias_agenda",
                "UnBAgenda (eventos)",
                "https://noticias.unb.br/agenda-de-eventos/",
            ),
            (
                "unb_noticias_secom",
                "Comunicação da UnB (Secom)",
                "https://noticias.unb.br/secom",
            ),
        ),
    ),
    "unb_moradia": (
        "Casa do Estudante (DDS)",
        (
            (
                "unb_moradia_coordenacao",
                "Coordenação de moradia (COGEM)",
                "https://dds.dac.unb.br/coordenacao-de-moradia-estudantil-cogem/",
            ),
            ("unb_moradia_editais", "Editais (DDS)", "https://dds.dac.unb.br/editais/"),
        ),
    ),
    "unb_curriculos": (
        "Currículos no SIGAA público",
        (
            (
                "unb_curriculos_cursos",
                "Cursos de graduação da UnB",
                "https://unb.br/graduacao/cursos",
            ),
        ),
    ),
    "unb_transporte": (
        "Transportes da UnB",
        (
            (
                "unb_transporte_prefeitura",
                "Transporte (Prefeitura da UnB)",
                "https://prefeitura.unb.br/transporte/",
            ),
        ),
    ),
    "unb_biblioteca_autosservico": (
        "Autosserviço da BCE",
        (
            (
                "unb_biblioteca_autosservico_multas",
                "Multas e pendências",
                "https://bce.unb.br/pagamento-de-multa/",
            ),
            (
                "unb_biblioteca_autosservico_nada_consta",
                "Nada consta da biblioteca",
                "https://bce.unb.br/nada-consta/",
            ),
            (
                "unb_biblioteca_autosservico_referencia",
                "Capacitações e referência",
                "https://bce.unb.br/servicos/servicos-de-referencia/",
            ),
        ),
    ),
    "unb_revistas": (
        "Portal de periódicos (BCE)",
        (
            ("unb_revistas_portal", "Revistas da UnB", "https://periodicos.unb.br/"),
            (
                "unb_revistas_acervo",
                "Periódicos no acervo (BCE)",
                "https://bce.unb.br/acervos/periodicos/",
            ),
        ),
    ),
    "unb_repositorio": (
        "Sobre o repositório (DPG)",
        (
            (
                "unb_repositorio_riunb",
                "Repositório Institucional",
                "https://repositorio.unb.br/",
            ),
            (
                "unb_repositorio_bdm",
                "Monografias (BDM)",
                "https://bce.unb.br/bibliotecas-digitais/bdm/",
            ),
        ),
    ),
    "unb_acessibilidade": (
        "Serviços de acessibilidade",
        (
            (
                "unb_acessibilidade_tutoria",
                "Programa de tutoria (PTA)",
                "https://acessibilidade.unb.br/pta/",
            ),
            (
                "unb_acessibilidade_tutor",
                "Solicitar tutor",
                "https://acessibilidade.unb.br/solicitacao-de-tutora/",
            ),
            (
                "unb_acessibilidade_orientacoes",
                "Orientações técnico-educacionais",
                "https://acessibilidade.unb.br/orientacoes-tecnico-educacionais/",
            ),
        ),
    ),
    "unb_direitos": (
        "Secretaria de Direitos Humanos",
        (
            (
                "unb_direitos_assedio",
                "UnB sem assédio",
                "https://sdh.unb.br/unb-sem-assedio/",
            ),
            (
                "unb_direitos_mulheres",
                "Coordenação das Mulheres",
                "https://sdh.unb.br/coordenacao-das-mulheres/",
            ),
            (
                "unb_direitos_negra",
                "Coordenação Negra",
                "https://sdh.unb.br/coordenacao-negra/",
            ),
            (
                "unb_direitos_lgbtqia",
                "Coordenação LGBTQIA+",
                "https://sdh.unb.br/coordenacao-lgbtqia/",
            ),
            (
                "unb_direitos_indigena",
                "Coordenação Indígena",
                "https://sdh.unb.br/coordenacao-indigena/",
            ),
        ),
    ),
    "unb_cultura": (
        "Difusão cultural (DDC)",
        (
            (
                "unb_cultura_casas",
                "Casas Universitárias de Cultura",
                "https://ddc.unb.br/casas/",
            ),
        ),
    ),
    "unb_idiomas": (
        "UnB Idiomas",
        (
            (
                "unb_idiomas_nivelamento",
                "Teste de nivelamento",
                "https://unbidiomas.unb.br/teste-de-nivelamento/",
            ),
            (
                "unb_idiomas_cancelamento",
                "Cancelamento de matrícula",
                "https://unbidiomas.unb.br/cancelamento-de-matricula/",
            ),
        ),
    ),
    "unb_intercambio": (
        "Mobilidade internacional (INT)",
        (
            (
                "unb_intercambio_tutoria",
                "Tutoria para estrangeiros",
                "https://int.unb.br/programa-de-tutoria-de-alunos-internacionais-na-unb/",
            ),
            (
                "unb_intercambio_convenio",
                "Estudante-convênio de graduação",
                "https://int.unb.br/programa-de-estudantes-convenio-de-graduacao-e-de-portugues-como-lingua-estrangeira/",
            ),
        ),
    ),
    "unb_proic": (
        "Portal do ProIC",
        (
            (
                "unb_proic_congresso",
                "Congresso e certificados",
                "https://proic.unb.br/congressos-e-certificados/",
            ),
        ),
    ),
    "unb_ouvidoria": (
        "Ouvidoria da UnB",
        (
            (
                "unb_ouvidoria_falabr",
                "Registrar no Fala.BR",
                "https://falabr.cgu.gov.br/web/home",
            ),
            (
                "unb_ouvidoria_passo",
                "Passo a passo do Fala.BR (PDF)",
                "https://ouvidoria.unb.br/wp-content/uploads/2025/11/Passo_a_passo_para_o_registro_no_FalaBR.pdf",
            ),
        ),
    ),
    "unb_representacao": (
        "Organizações comunitárias (DEAC)",
        (
            (
                "unb_representacao_ca",
                "Registrar Centro Acadêmico",
                "https://deac.unb.br/registre-seu-centro-academico/",
            ),
        ),
    ),
    "unb_estagio": (
        "Legislação de estágio (DEG)",
        (
            (
                "unb_estagio_cartilha",
                "Cartilha de estágios (licenciatura)",
                "https://deg.unb.br/cartilha-de-estagios-licenciatura/",
            ),
            (
                "unb_estagio_licenciaturas",
                "Gestão de estágios das licenciaturas",
                "https://deg.unb.br/gestao-dos-estagios-curriculares-das-licenciaturas-resolucao-ceg-no-002-2026/",
            ),
        ),
    ),
    "unb_esporte": (
        "Programas e ações",
        (
            (
                "unb_esporte_bolsa",
                "Bolsa Atleta",
                "https://esporte.unb.br/bolsa-atleta/",
            ),
        ),
    ),
    "unb_inovacao": (
        "CDT — Inovação e empreendedorismo",
        (
            (
                "unb_inovacao_pctec",
                "Parque Científico e Tecnológico (PCTec)",
                "https://pctec.unb.br/",
            ),
        ),
    ),
    "unb_vestibular": (
        "Vestibular UnB (Cebraspe)",
        (
            (
                "unb_vestibular_pas",
                "PAS UnB — Editais e boletins (Cebraspe)",
                "https://www.cebraspe.org.br/pas-unb/publicacoes/",
            ),
            (
                "unb_vestibular_ingresso",
                "Formas de ingresso (SAA)",
                "https://saa.unb.br/formas-de-ingresso/",
            ),
        ),
    ),
}


# Cartões do menu Mais: (rótulo, visível por padrão).
MENU: dict[str, tuple[str, bool]] = {
    "simulador": ("Simulador de grades", True),
    "faltas": ("Simulador de faltas e trancamento", True),
    "formatura": ("Planejamento de formatura", True),
    "fluxo": ("Fluxo acadêmico", True),
    "estatisticas": ("Estatísticas comparadas", True),
    "comparar_cursos": ("Comparar cursos e turnos", True),
    "simulador_ira": ("Simular IRA e MP", True),
    "simulador_pas": ("Simulador de nota do PAS", True),
    "equivalencias": ("Mapa de equivalências", True),
    "formatura_previsao": ("Planejamento de formatura · Previsão de formatura", True),
    "formatura_meta_semestre": ("Planejamento de formatura · Quero formar em…", True),
    "formatura_minha_turma": (
        "Planejamento de formatura · Comparar com a minha turma",
        True,
    ),
    "formatura_trajetoria_curta": (
        "Planejamento de formatura · Trajetória mais curta",
        True,
    ),
    "formatura_proxima_grade": (
        "Planejamento de formatura · Grade ideal do próximo semestre",
        True,
    ),
    "formatura_o_que_falta": (
        "Planejamento de formatura · O que falta para formar",
        True,
    ),
    "formatura_progresso": ("Planejamento de formatura · Meu progresso", True),
    "formatura_meu_ritmo": ("Planejamento de formatura · Meu ritmo", True),
    "formatura_gargalos": (
        "Planejamento de formatura · Matérias que mais atrasam",
        True,
    ),
    "formatura_libera": ("Planejamento de formatura · O que liberam as em curso", True),
    "formatura_reprovar": ("Planejamento de formatura · E se eu reprovar?", True),
    "formatura_assistente": ("Planejamento de formatura · Assistente do fluxo", True),
    "formatura_optativas": (
        "Planejamento de formatura · Optativas e complementares",
        True,
    ),
    "formatura_horas_livres": (
        "Planejamento de formatura · Plano das horas livres",
        True,
    ),
    "formatura_curso_em_numeros": (
        "Planejamento de formatura · Meu curso em números",
        True,
    ),
    "formatura_prazo": ("Planejamento de formatura · Prazo máximo do curso", True),
    "formatura_mapa_do_fluxo": (
        "Planejamento de formatura · Mapa de calor do fluxo",
        True,
    ),
    "formatura_checklist": ("Planejamento de formatura · Checklist de formatura", True),
    "grupos": ("Grupos das turmas", True),
    "avaliacoes": ("Avaliações de professores", True),
    "materiais": ("Material das matérias", True),
    "comunidade": ("Dúvidas e posts", True),
    "achados": ("Achados e perdidos", True),
    "guias": ("Guias da UnB", True),
    "estagios": ("Estágios", True),
    "mural_unb": ("Mural UnB", True),
    "unb_canais": ("Canais oficiais da UnB", True),
    **{key: (label, True) for key, (label, _) in UNB_LINKS.items()},
    "suporte": ("Suporte e ajuda", True),
    "contribua": ("Contribua com o Followw", True),
    # Automatrícula fica oculta por padrão; o Monitor de vagas aparece por padrão (link liberado no admin).
    "automatricula": ("Automatrícula UnB", False),
    "monitor": ("Monitor de vagas (Extraordinária)", True),
}

MENU_GROUPS = {
    "Planejamento": (
        "simulador",
        "faltas",
        "formatura",
        "fluxo",
        "estatisticas",
        "equivalencias",
    ),
    "Comunidade": (
        "grupos",
        "avaliacoes",
        "materiais",
        "comunidade",
        "estagios",
        "mural_unb",
        "guias",
        "achados",
    ),
    "Mural UnB": (
        "unb_calouros",
        "unb_calendario",
        "unb_canais",
        *(key for key in UNB_LINKS if key not in {"unb_calouros", "unb_calendario"}),
    ),
    "Planejamento de formatura": (
        "formatura_previsao",
        "formatura_meta_semestre",
        "formatura_minha_turma",
        "formatura_trajetoria_curta",
        "formatura_proxima_grade",
        "formatura_o_que_falta",
        "formatura_progresso",
        "formatura_meu_ritmo",
        "formatura_gargalos",
        "formatura_libera",
        "formatura_reprovar",
        "formatura_assistente",
        "formatura_optativas",
        "formatura_horas_livres",
        "formatura_curso_em_numeros",
        "formatura_prazo",
        "formatura_mapa_do_fluxo",
        "formatura_checklist",
    ),
    "Ferramentas": (
        "monitor",
        "simulador_pas",
        "comparar_cursos",
        "simulador_ira",
        "automatricula",
    ),
    "Ajuda": ("suporte", "contribua"),
}
COMPATIBLE_MENU_TABS = ("Planejamento", "Comunidade", "Ferramentas", "Ajuda")
_MENU_ORDER_KEY = "menu_order"


async def menu_order(session: AsyncSession) -> dict[str, list[str]]:
    raw = await read_text(session, _MENU_ORDER_KEY)
    try:
        saved = json.loads(raw) if raw else {}
    except ValueError:
        saved = {}
    if not isinstance(saved, dict):
        saved = {}
    groups: dict[str, list[str]] = {}
    eligible = {key for tab in COMPATIBLE_MENU_TABS for key in MENU_GROUPS[tab]}
    placed: set[str] = set()
    tabs = tuple(
        dict.fromkeys(
            (
                *[key for key in saved if key in COMPATIBLE_MENU_TABS],
                *COMPATIBLE_MENU_TABS,
            )
        )
    )
    for tab in tabs:
        configured = saved.get(tab)
        chosen: list[str] = []
        if isinstance(configured, list):
            for key in configured:
                if key in eligible and key not in placed:
                    chosen.append(key)
                    placed.add(key)
        groups[tab] = chosen
    for tab in COMPATIBLE_MENU_TABS:
        for key in MENU_GROUPS[tab]:
            if key not in placed:
                groups[tab].append(key)
                placed.add(key)

    for group, defaults in MENU_GROUPS.items():
        if group in COMPATIBLE_MENU_TABS:
            continue
        configured = saved.get(group)
        order = (
            dict.fromkeys(key for key in configured if key in defaults)
            if isinstance(configured, list)
            else {}
        )
        groups[group] = list(dict.fromkeys((*order, *defaults)))
    return groups


async def save_menu_order(session: AsyncSession, group: str, keys: list[str]) -> None:
    defaults = MENU_GROUPS.get(group)
    if defaults is None:
        raise HTTPException(422, "Seção desconhecida.")
    # A trava vem antes da leitura: duas seções salvas ao mesmo tempo não se apagam.
    statement = insert(SystemText).values(key=_MENU_ORDER_KEY, value="{}")
    await session.execute(
        statement.on_conflict_do_nothing(index_elements=[SystemText.key])
    )
    row = await session.get(SystemText, _MENU_ORDER_KEY, with_for_update=True)
    assert row is not None
    current_groups = await menu_order(session)
    if group in COMPATIBLE_MENU_TABS:
        expected = current_groups[group]
        if len(keys) != len(expected) or set(keys) != set(expected):
            raise HTTPException(422, "Envie cada cartão da seção uma vez.")
    elif len(keys) != len(defaults) or set(keys) != set(defaults):
        raise HTTPException(422, "Envie cada cartão da seção uma vez.")
    current_groups[group] = keys
    row.value = json.dumps(current_groups, ensure_ascii=False)


async def save_menu_layout(
    session: AsyncSession,
    layout: dict[str, list[str]],
    visible: dict[str, bool] | None = None,
) -> dict[str, list[str]]:
    if set(layout) != set(COMPATIBLE_MENU_TABS):
        raise HTTPException(422, "Envie exatamente as abas compatíveis.")
    eligible = {key for tab in COMPATIBLE_MENU_TABS for key in MENU_GROUPS[tab]}
    combined: list[str] = []
    for tab in COMPATIBLE_MENU_TABS:
        items = layout.get(tab) or []
        if len(items) != len(set(items)):
            raise HTTPException(422, "Não repita cartões na organização do menu.")
        combined.extend(items)
    if len(combined) != len(eligible) or set(combined) != eligible:
        raise HTTPException(
            422, "Mantenha todas as ferramentas distribuídas sem duplicidade."
        )
    if visible is not None:
        unknown = set(visible) - set(MENU)
        if unknown:
            raise HTTPException(422, "Cartão desconhecido na visibilidade.")
        for key, flag_val in visible.items():
            existing = await session.get(SystemFlag, f"menu.{key}")
            if existing is None:
                session.add(SystemFlag(key=f"menu.{key}", enabled=bool(flag_val)))
            else:
                existing.enabled = bool(flag_val)
    statement = insert(SystemText).values(key=_MENU_ORDER_KEY, value="{}")
    await session.execute(
        statement.on_conflict_do_nothing(index_elements=[SystemText.key])
    )
    row = await session.get(SystemText, _MENU_ORDER_KEY, with_for_update=True)
    assert row is not None
    current_groups = await menu_order(session)
    ordered = {
        **layout,
        **{key: value for key, value in current_groups.items() if key not in layout},
    }
    row.value = json.dumps(ordered, ensure_ascii=False)
    return ordered


async def reset_menu_order(session: AsyncSession) -> None:
    """Volta todas as seções para a ordem padrão do código (a ordem de `MENU_GROUPS`)."""
    row = await session.get(SystemText, _MENU_ORDER_KEY, with_for_update=True)
    if row is not None:
        await session.delete(row)


TEXTS: dict[str, tuple[str, str]] = {
    "automatricula_url": (
        "Link do Automatrícula UnB",
        "https://github.com/xGabrielCv/Auto-Matricula-SIGAA-UnB",
    ),
    "monitor_url": ("Link do bot de monitor de vagas no Telegram", ""),
    "monitor_github_url": ("Link do GitHub do Monitor de vagas (Telegram)", ""),
    **{key: (f"Mural UnB · {label}", url) for key, (label, url) in UNB_LINKS.items()},
    **{
        alt_key: (
            f"Mural UnB · {UNB_LINKS[card_key][0]} — {alt_label}",
            alt_url,
        )
        for card_key, (_, extras) in UNB_EXTRA_LINKS.items()
        for alt_key, alt_label, alt_url in extras
    },
}


# as cartas extras do Wrapped nascem desligadas: o padrão são só as cartas do projeto original
_DEFAULT_OFF = {
    "multiple_links",
    "test_account",
    "recap",
    "telemetry",
    "current_plan",
    "absence_hours",
    "wrapped_card_busy_day",
    "wrapped_card_busy_month",
    "wrapped_card_streak",
    "wrapped_card_timeline",
    "wrapped_card_campus_days",
    "wrapped_card_hours",
}


async def menu_and_flags(
    session: AsyncSession,
) -> tuple[dict[str, bool], dict[str, bool]]:
    saved = dict(
        (await session.execute(select(SystemFlag.key, SystemFlag.enabled))).all()
    )
    resolved_menu = {
        key: saved.get(f"menu.{key}", default) for key, (_, default) in MENU.items()
    }
    resolved_flags = {key: saved.get(key, key not in _DEFAULT_OFF) for key in FLAGS}
    # nunca os dois juntos, mesmo que o banco tenha sido editado à mão
    if resolved_flags["wrapped"]:
        resolved_flags["recap"] = False
    return resolved_menu, resolved_flags


async def flags(session: AsyncSession) -> dict[str, bool]:
    return (await menu_and_flags(session))[1]


async def menu(session: AsyncSession) -> dict[str, bool]:
    return (await menu_and_flags(session))[0]


async def texts(session: AsyncSession) -> dict[str, str]:
    keys = tuple(TEXTS)
    cache = session.info.get("preloaded_system_texts")
    if cache is not None and all(key in cache for key in keys):
        return {
            key: cache[key] if cache[key] is not None else default
            for key, (_, default) in TEXTS.items()
        }
    saved = dict(
        (
            await session.execute(
                select(SystemText.key, SystemText.value).where(SystemText.key.in_(keys))
            )
        ).all()
    )
    return {key: saved.get(key, default) for key, (_, default) in TEXTS.items()}


def require_enabled(key: FlagKey):
    async def check(db: DatabaseDep) -> None:
        if not (await _read(db))[key]:
            raise HTTPException(
                503, f"Desligado pela moderação por enquanto: {FLAGS[key].lower()}."
            )

    return Depends(check)


def flag_value(key: FlagKey):
    """O valor do interruptor como dependência, para rotas que só mudam de comportamento."""

    async def read(db: DatabaseDep) -> bool:
        return (await _read(db))[key]

    return Depends(read)


async def _read(db: Database) -> dict[str, bool]:
    return await db.read(flags)
