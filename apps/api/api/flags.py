"""Partes do sistema que o administrador liga e desliga pelo painel, e os links das ferramentas."""

import json
from typing import Literal

from fastapi import Depends, HTTPException
from sqlalchemy import select
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.ext.asyncio import AsyncSession

from api.db.main import Database, DatabaseDep
from api.db.models import SystemFlag, SystemText

FlagKey = Literal["materials", "forum", "reviews", "groups", "tutorials", "reports"]

# Escritas da comunidade (ligadas por padrão): desligar para conter spam ou manutenção.
FLAGS: dict[str, str] = {
    "materials": "Envio de materiais",
    "forum": "Novas dúvidas, posts e respostas",
    "reviews": "Novas avaliações de docentes",
    "groups": "Edição dos grupos das turmas",
    "tutorials": "Envio de guias",
    "reports": "Denúncias e pedidos de exclusão",
    "telemetry": "Contagem de uso com consentimento",
    "current_plan": "Adicionar turmas do semestre atual no simulador (fora da matrícula)",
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
    "unb_repositorio": (
        "Repositório da pós-graduação",
        "https://dpg.unb.br/repositorio-institucional-da-unb/",
    ),
    "unb_rede": ("Wi-Fi e serviços digitais", "https://sti.unb.br/servicos/"),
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
    "unb_tcc": (
        "TCC e depósito na biblioteca",
        "https://bce.unb.br/bibliotecas-digitais/bdm/",
    ),
    "unb_diplomas": (
        "Colação de grau e diplomas",
        "https://saa.unb.br/diplomas-e-certificados/",
    ),
    "unb_monitoria": ("Monitoria", "https://deg.unb.br/monitoria/"),
    "unb_proic": ("Iniciação científica", "https://proic.unb.br/"),
    "unb_pet": ("Programa de Educação Tutorial", "https://deg.unb.br/pet/"),
    "unb_extensao": ("Extensão e bolsas", "https://dex.unb.br/fazerextensao/"),
    "unb_semana_universitaria": (
        "Semana Universitária",
        "https://dex.unb.br/semanauniversitariaunb/",
    ),
    "unb_cultura": ("Difusão cultural (DDC)", "https://ddc.unb.br/"),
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
        ),
    ),
    "unb_matricula": (
        "Etapas e critérios na SAA",
        (("unb_matricula_sigaa", "Acessar SIGAA UnB", "https://sig.unb.br/sigaa"),),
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
    "unb_vestibular": (
        "Publicações do Vestibular (Cebraspe)",
        (
            (
                "unb_vestibular_pas",
                "Portal do PAS UnB (Cebraspe)",
                "https://cebraspe.org.br/pas-unb/",
            ),
        ),
    ),
}


# Cartões do menu Mais: (rótulo, visível por padrão).
MENU: dict[str, tuple[str, bool]] = {
    "simulador": ("Simulador de grades", True),
    "fluxo": ("Fluxo acadêmico", True),
    "estatisticas": ("Estatísticas comparadas", True),
    "simulador_ira": ("Simular IRA e MP", True),
    "notas_pas": ("Notas de corte e indicadores", True),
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
    "monitor": ("Monitor de vagas (Telegram)", True),
}

MENU_GROUPS = {
    "Planejamento": (
        "simulador",
        "fluxo",
        "estatisticas",
        "simulador_ira",
        "notas_pas",
    ),
    "Comunidade": (
        "grupos",
        "avaliacoes",
        "materiais",
        "comunidade",
        "achados",
        "guias",
        "estagios",
        "mural_unb",
    ),
    "Mural UnB": (
        "unb_calouros",
        "unb_calendario",
        "unb_canais",
        *(key for key in UNB_LINKS if key not in {"unb_calouros", "unb_calendario"}),
    ),
    "Ferramentas": ("automatricula", "monitor"),
    "Ajuda": ("suporte", "contribua"),
}
_MENU_ORDER_KEY = "menu_order"


async def menu_order(session: AsyncSession) -> dict[str, list[str]]:
    row = await session.get(SystemText, _MENU_ORDER_KEY)
    try:
        saved = json.loads(row.value) if row else {}
    except ValueError:
        saved = {}
    if not isinstance(saved, dict):
        saved = {}
    groups = {}
    for group, defaults in MENU_GROUPS.items():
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
    if defaults is None or len(keys) != len(defaults) or set(keys) != set(defaults):
        raise HTTPException(422, "Envie cada cartão da seção uma vez.")
    statement = insert(SystemText).values(key=_MENU_ORDER_KEY, value="{}")
    await session.execute(
        statement.on_conflict_do_nothing(index_elements=[SystemText.key])
    )
    row = await session.get(SystemText, _MENU_ORDER_KEY, with_for_update=True)
    assert row is not None
    groups = await menu_order(session)
    groups[group] = keys
    row.value = json.dumps(groups, ensure_ascii=False)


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


_DEFAULT_OFF = {"telemetry", "current_plan"}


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
    return resolved_menu, resolved_flags


async def flags(session: AsyncSession) -> dict[str, bool]:
    return (await menu_and_flags(session))[1]


async def menu(session: AsyncSession) -> dict[str, bool]:
    return (await menu_and_flags(session))[0]


async def texts(session: AsyncSession) -> dict[str, str]:
    saved = dict(
        (await session.execute(select(SystemText.key, SystemText.value))).all()
    )
    return {key: saved.get(key, default) for key, (_, default) in TEXTS.items()}


def require_enabled(key: FlagKey):
    async def check(db: DatabaseDep) -> None:
        if not (await _read(db))[key]:
            raise HTTPException(
                503, f"Desligado pela moderação por enquanto: {FLAGS[key].lower()}."
            )

    return Depends(check)


async def _read(db: Database) -> dict[str, bool]:
    return await db.read(flags)
