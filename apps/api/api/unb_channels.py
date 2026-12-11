from typing import Annotated
from urllib.parse import urlsplit

from pydantic import (
    AfterValidator,
    BaseModel,
    Field,
    StringConstraints,
    TypeAdapter,
    field_validator,
)
from sqlalchemy import func
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.ext.asyncio import AsyncSession

from api.db.models import SystemText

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
        source="https://noticias.unb.br/informes/8219-reitoria-lanca-canal-oficial-no-whatsapp",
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
        name="Restaurante Universitário (RU) · Instagram",
        description="Instagram · Comunicados e avisos do Restaurante Universitário.",
        url="https://www.instagram.com/ru.unb_oficial/",
        source="https://ru.unb.br/",
    ),
    OfficialChannel(
        name="Biblioteca Central",
        description="WhatsApp · Notícias, eventos e avisos da BCE.",
        url="https://whatsapp.com/channel/0029VbDtiaC3bbVBUTmFaz15",
        source="https://noticias.unb.br/component/agenda/agenda/5855",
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
        name="Decanato de Extensão (DEX) · Instagram",
        description="Instagram · Editais, eventos e projetos de extensão da UnB.",
        url="https://www.instagram.com/extensaounb/",
        source="https://dex.unb.br/",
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
    row = await session.get(SystemText, KEY)
    return _CHANNELS.validate_json(row.value) if row else _DEFAULTS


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
