from typing import Annotated
from urllib.parse import urlsplit

from pydantic import (
    AfterValidator,
    BaseModel,
    Field,
    StringConstraints,
    TypeAdapter,
    ValidationError,
    field_validator,
)
from sqlalchemy import func
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.ext.asyncio import AsyncSession

from api.db.models import SystemText
from api.db.texts import read_text

KEY = "unb_official_channels"
HttpsLink = Annotated[
    str, StringConstraints(max_length=300, pattern=r"^https://[^\s<>\x00-\x1f]+$")
]


class OfficialChannel(BaseModel):
    name: Annotated[
        str, StringConstraints(strip_whitespace=True, min_length=1, max_length=90)
    ]
    description: Annotated[
        str, StringConstraints(strip_whitespace=True, max_length=180)
    ] = ""
    url: HttpsLink
    source: HttpsLink

    @field_validator("url", "source")
    @classmethod
    def valid_url(cls, value: str) -> str:
        parts = urlsplit(value)
        if not parts.hostname or parts.username is not None or "\\" in value:
            raise ValueError("Use um link HTTPS sem credenciais.")
        return value

    @field_validator("source")
    @classmethod
    def institutional_source(cls, value: str) -> str:
        host = urlsplit(value).hostname
        if host is None or (host != "unb.br" and not host.endswith(".unb.br")):
            raise ValueError("Informe a página da UnB que divulga o canal.")
        return value


def distinct_urls(channels: list[OfficialChannel]) -> list[OfficialChannel]:
    if len({channel.url for channel in channels}) != len(channels):
        raise ValueError("Use um endereço diferente para cada canal.")
    return channels


Channels = Annotated[
    list[OfficialChannel], Field(max_length=40), AfterValidator(distinct_urls)
]
_CHANNELS = TypeAdapter(Channels)
_DEFAULTS = [
    OfficialChannel(
        name="Reitoria UnB",
        description="WhatsApp · Comunicados institucionais da Universidade.",
        url="https://whatsapp.com/channel/0029Vb6NvowGufIoo5vRZq15",
        source="https://noticias.unb.br/reitoria-lanca-canal-oficial-no-whatsapp/",
    ),
    OfficialChannel(
        name="UnB Oficial · Instagram",
        description="Instagram · Avisos, campanhas e notícias da Universidade.",
        url="https://www.instagram.com/unb_oficial/",
        source="https://unb.br/",
    ),
    OfficialChannel(
        name="UnB Oficial · YouTube",
        description="YouTube · Transmissões e vídeos institucionais da UnB.",
        url="https://www.youtube.com/channel/UCUUU5zBnxg55vaXymuFJDPw",
        source="https://boasvindas.unb.br/",
    ),
    OfficialChannel(
        name="SAA · Administração Acadêmica",
        description="Instagram · Avisos sobre matrícula, prazos e registros acadêmicos.",
        url="https://www.instagram.com/saa.unb/",
        source="https://saa.unb.br/",
    ),
    OfficialChannel(
        name="DEG · Graduação UnB",
        description="Instagram · Comunicados do Decanato de Ensino de Graduação.",
        url="https://www.instagram.com/graduacaounb/",
        source="https://vempraunb.unb.br/boasvindas/",
    ),
    OfficialChannel(
        name="Vem pra UnB · Instagram",
        description="Instagram · Informações de ingresso, cursos e acolhimento.",
        url="https://www.instagram.com/vempraunb.oficial/",
        source="https://vempraunb.unb.br/boasvindas/",
    ),
    OfficialChannel(
        name="Restaurante Universitário (RU) · Instagram",
        description="Instagram · Comunicados e avisos do Restaurante Universitário.",
        url="https://www.instagram.com/ru.unb_oficial/",
        source="https://ru.unb.br/",
    ),
    OfficialChannel(
        name="Biblioteca Central",
        description="WhatsApp · Notícias, eventos e avisos da BCE.",
        url="https://whatsapp.com/channel/0029VbDtiaC3bbVBUTmFaz15",
        source="https://bce.unb.br/?p=37785",
    ),
    OfficialChannel(
        name="Biblioteca Central · Instagram",
        description="Instagram · Serviços, horários e programação da BCE.",
        url="https://www.instagram.com/bceunb/",
        source="https://bce.unb.br/",
    ),
    OfficialChannel(
        name="Biblioteca Central · YouTube",
        description="YouTube · Tutoriais, treinamentos e eventos da BCE.",
        url="https://www.youtube.com/user/BCEUnB",
        source="https://bce.unb.br/",
    ),
    OfficialChannel(
        name="Esporte e Lazer UnB · WhatsApp",
        description="Canal no WhatsApp · Atividades esportivas e agenda da CEL/DAC.",
        url="https://www.whatsapp.com/channel/0029VaaIjp2CnA7oPMxGEd3v",
        source="https://esporte.unb.br/",
    ),
    OfficialChannel(
        name="Cultura UnB (DEAC) · Instagram",
        description="Instagram · Eventos, editais e programação cultural da UnB.",
        url="https://www.instagram.com/culturaunb/",
        source="https://deac.unb.br/",
    ),
    OfficialChannel(
        name="Decanato de Extensão (DEX) · Instagram",
        description="Instagram · Editais, eventos e projetos de extensão da UnB.",
        url="https://www.instagram.com/extensaounb/",
        source="https://dex.unb.br/",
    ),
    OfficialChannel(
        name="ProIC · Iniciação Científica",
        description="Instagram · Chamadas, congressos e bolsas de pesquisa.",
        url="https://www.instagram.com/proicunb/",
        source="https://proic.unb.br/",
    ),
    OfficialChannel(
        name="DPG · Pós-Graduação",
        description="Instagram · Editais e avisos do Decanato de Pós-Graduação.",
        url="https://www.instagram.com/dpgunb/",
        source="https://dpg.unb.br/",
    ),
    OfficialChannel(
        name="UnBTV",
        description="Canal universitário · Programação educativa e cultural da UnB.",
        url="https://unbtv.unb.br/",
        source="https://unbtv.unb.br/institucional-2/",
    ),
    OfficialChannel(
        name="Editora UnB · YouTube",
        description="YouTube · Lançamentos e bate-papos da Editora UnB.",
        url="https://www.youtube.com/@EditoraUnBOficial",
        source="https://editora.unb.br/",
    ),
    OfficialChannel(
        name="FCTE · Campus Gama",
        description="Instagram · Perfil divulgado no site da faculdade.",
        url="https://www.instagram.com/fcte.unb/",
        source="https://fcte.unb.br/",
    ),
    OfficialChannel(
        name="Faculdade de Comunicação (FAC) · Instagram",
        description="Instagram · Avisos e eventos da Faculdade de Comunicação.",
        url="https://www.instagram.com/canalfac/",
        source="https://fac.unb.br/",
    ),
    OfficialChannel(
        name="Faculdade de Ciência da Informação (FCI) · YouTube",
        description="YouTube · Eventos e palestras da FCI/UnB.",
        url="https://www.youtube.com/@FaculdadeFCI",
        source="https://fci.unb.br/",
    ),
    OfficialChannel(
        name="Instituto de Geociências (IG) · Instagram",
        description="Instagram · Divulgação de atividades e avisos do IG/UnB.",
        url="https://www.instagram.com/ig.unb/",
        source="https://ig.unb.br/",
    ),
    OfficialChannel(
        name="Departamento de Matemática (MAT) · Instagram",
        description="Instagram · Comunicados do Departamento de Matemática.",
        url="https://www.instagram.com/dmatunb/",
        source="https://mat.unb.br/",
    ),
    OfficialChannel(
        name="Cálculo 1 UnB · YouTube",
        description="YouTube · Videoaulas divulgadas pelo Departamento de Matemática.",
        url="https://www.youtube.com/user/calculo1unb/videos",
        source="https://mat.unb.br/",
    ),
    OfficialChannel(
        name="PET Matemática UnB · YouTube",
        description="YouTube · Materiais e eventos do PET Matemática da UnB.",
        url="https://www.youtube.com/c/PETMatem%C3%A1ticaUnB",
        source="https://mat.unb.br/",
    ),
    OfficialChannel(
        name="Coordenação de Engenharia de Software",
        description="WhatsApp · Contato oficial da coordenação do curso.",
        url="https://wa.me/556131078915",
        source="https://software.unb.br/apresentacao-2/",
    ),
    OfficialChannel(
        name="Orientação de estágio em Engenharia de Software",
        description="Telegram · Bot divulgado pelo curso para encontrar orientação de estágio.",
        url="https://t.me/estagiosesw_bot",
        source="https://software.unb.br/estagio-nao-obrigatorio/",
    ),
    OfficialChannel(
        name="Ciências Contábeis e Atuariais · WhatsApp",
        description="Comunicados do Departamento de Ciências Contábeis e Atuariais.",
        url="https://chat.whatsapp.com/J5ldgnKkf9W6wHf41sBwWN",
        source="https://www.cca.unb.br/index.php/redes-sociais-cca-2",
    ),
    OfficialChannel(
        name="Ciências Contábeis e Atuariais · Telegram",
        description="Comunicados do Departamento de Ciências Contábeis e Atuariais.",
        url="https://t.me/gestaocca",
        source="https://www.cca.unb.br/index.php/redes-sociais-cca-2",
    ),
]


async def read_channels(session: AsyncSession) -> list[OfficialChannel]:
    raw = await read_text(session, KEY)
    if raw is None:
        return _DEFAULTS
    try:
        return _CHANNELS.validate_json(raw)
    except ValidationError, ValueError:
        return _DEFAULTS


async def save_channels(session: AsyncSession, channels: list[OfficialChannel]) -> None:
    value = _CHANNELS.dump_json(channels).decode()
    await session.execute(
        insert(SystemText)
        .values(key=KEY, value=value)
        .on_conflict_do_update(
            index_elements=[SystemText.key],
            set_={"value": value, "updated_at": func.now()},
        )
    )
