# ruff: noqa: ISC004
"""Notificações para o celular do administrador (servidor ntfy), em linguagem simples.

Só avisos: nada aqui recebe comando nem muda o servidor. A API e o vigia publicam, o ntfy entrega.
Três tópicos (urgente, avisos, relatórios), um catálogo de tipos de aviso que o painel liga e desliga, e
proteções contra excesso: o mesmo aviso não se repete dentro do prazo, avisos comuns respeitam o horário
de silêncio e um limite por hora, e o que ficou de fora entra no relatório do dia. Nenhum dado de
usuário entra numa mensagem: só estado do servidor e contagens.
"""

import hashlib
import json
import re
import uuid
from collections.abc import Callable
from dataclasses import dataclass
from datetime import UTC, date, datetime, timedelta
from pathlib import Path
from typing import Any, Literal, Self
from zoneinfo import ZoneInfo

import httpx
from pydantic import (
    BaseModel,
    ConfigDict,
    Field,
    ValidationError,
    field_validator,
    model_validator,
)
from sqlalchemy.ext.asyncio import AsyncSession

from api.core.config import settings
from api.db.context import current, use_context
from api.db.main import Database
from api.db.models import SystemText
from api.logger import event as log_event

KEY_CONFIG = "notify_config"
KEY_STATE = "notify_state"
BRASILIA = ZoneInfo("America/Sao_Paulo")
TopicKey = Literal["urgente", "avisos", "relatorios"]
TOPIC_KEYS: tuple[TopicKey, ...] = ("urgente", "avisos", "relatorios")
TOPIC_INFO: dict[str, tuple[str, str]] = {
    "urgente": (
        "Urgente",
        "O que precisa de você agora: o site caiu, o banco parou, o disco encheu ou há um ataque. Faz o celular tocar.",
    ),
    "avisos": (
        "Avisos",
        "O que é bom saber, sem pressa: atualização publicada, versão nova, backup, link quebrado e o site que voltou.",
    ),
    "relatorios": (
        "Relatórios",
        "O resumo do dia e da semana. Chega uma vez por dia, em silêncio.",
    ),
}
_SUFFIX = r"^[a-z0-9]{1,24}(-[a-z0-9]{1,24}){0,2}$"
_HHMM = r"^([01][0-9]|2[0-3]):[0-5][0-9]$"
MAX_LEDGER = 100
KEEP_DAYS = 14


@dataclass(frozen=True)
class EventDef:
    key: str
    label: str
    topic: TopicKey
    priority: int  # 1 mínima … 5 máxima (padrão do ntfy)
    cooldown_minutes: int
    help: str  # o que dispara, em palavras simples
    default_enabled: bool = True
    has_recovery: bool = False
    report: bool = False


CATALOG: dict[str, EventDef] = {
    d.key: d
    for d in (
        EventDef(
            "site_fora",
            "O site saiu do ar",
            "urgente",
            5,
            30,
            "O Followw parou de responder por alguns minutos. Se continuar fora, lembra de tempos em tempos e avisa quando voltar.",
            has_recovery=True,
        ),
        EventDef(
            "banco_fora",
            "O banco de dados parou",
            "urgente",
            5,
            30,
            "O banco, onde ficam o catálogo e os dados da comunidade, não responde. Sem ele o app não funciona direito.",
            has_recovery=True,
        ),
        EventDef(
            "disco_cheio",
            "O espaço do servidor está quase no fim",
            "urgente",
            4,
            360,
            "O disco passou do limite “quase no fim” (90% de partida). Se encher, o app pode parar.",
        ),
        EventDef(
            "memoria_alta",
            "O servidor está sem memória sobrando",
            "urgente",
            4,
            60,
            "A memória ficou acima do limite (92% de partida) por vários minutos seguidos.",
            has_recovery=True,
        ),
        EventDef(
            "muitos_acessos",
            "Muitos acessos suspeitos",
            "urgente",
            4,
            120,
            "O app bloqueou um número alto de endereços de uma vez, o que pode ser um ataque. Ele se protege sozinho.",
        ),
        EventDef(
            "disco_enchendo",
            "O espaço do servidor está acabando",
            "avisos",
            3,
            1440,
            "O disco passou do limite “acabando” (80% de partida). Ainda dá tempo de limpar.",
        ),
        EventDef(
            "deploy_ok",
            "Atualização publicada",
            "avisos",
            3,
            0,
            "Uma versão nova foi colocada no ar e está funcionando.",
        ),
        EventDef(
            "deploy_falhou",
            "A atualização deu errado",
            "urgente",
            4,
            0,
            "A atualização não funcionou. O site volta sozinho para a versão anterior.",
        ),
        EventDef(
            "deploy_voltou",
            "O site voltou para a versão anterior",
            "avisos",
            4,
            0,
            "Uma atualização foi desfeita, por falha ou por você.",
        ),
        EventDef(
            "versao_nova",
            "Tem versão nova esperando",
            "avisos",
            2,
            10080,
            "O GitHub tem novidades que ainda não foram publicadas no site.",
        ),
        EventDef(
            "backup_ok",
            "Backup feito",
            "avisos",
            1,
            0,
            "Uma cópia de segurança do banco foi feita. Fica desligado por padrão: o relatório do dia já conta.",
            default_enabled=False,
        ),
        EventDef(
            "backup_falhou",
            "O backup falhou",
            "urgente",
            4,
            720,
            "A cópia de segurança não foi feita. Sem backup, um problema pode perder dados.",
        ),
        EventDef(
            "backup_atrasado",
            "Faz dias que não há backup",
            "avisos",
            4,
            1440,
            "O último backup passou do prazo que você escolheu (3 dias de partida) ou nunca foi feito.",
        ),
        EventDef(
            "link_quebrado",
            "Um link do app parou de abrir",
            "avisos",
            3,
            1440,
            "Um dos links do Mural UnB ou das ferramentas deixou de responder. Junta todos num só aviso.",
        ),
        EventDef(
            "relatorio_diario",
            "Relatório do dia",
            "relatorios",
            2,
            0,
            "Resumo de ontem, todo dia na hora escolhida: se o site ficou no ar, uso, espaço, backup e novidades.",
            report=True,
        ),
        EventDef(
            "relatorio_semanal",
            "Relatório da semana",
            "relatorios",
            2,
            0,
            "Resumo da semana, às segundas-feiras.",
            report=True,
        ),
        EventDef(
            "teste",
            "Mensagem de teste",
            "avisos",
            3,
            0,
            "Só para conferir se o celular está recebendo.",
            report=True,
        ),
    )
}
USER_EVENTS = [key for key in CATALOG if key != "teste"]


class EventSetting(BaseModel):
    model_config = ConfigDict(extra="forbid")

    enabled: bool = True
    topic: TopicKey = "avisos"
    cooldown_minutes: int = Field(default=0, ge=0, le=10080)


def _default_settings() -> dict[str, EventSetting]:
    return {
        key: EventSetting(
            enabled=d.default_enabled,
            topic=d.topic,
            cooldown_minutes=d.cooldown_minutes,
        )
        for key, d in CATALOG.items()
    }


class NotifyConfig(BaseModel):
    model_config = ConfigDict(extra="forbid")

    # Vem desligado: quem liga é você, no painel, depois de instalar o servidor de avisos.
    enabled: bool = False
    # só o final do nome: o início (ex.: `followw-`) é fixo e é o que o servidor autoriza
    topics: dict[TopicKey, str] = Field(
        default_factory=lambda: {key: key for key in TOPIC_KEYS}
    )
    events: dict[str, EventSetting] = Field(default_factory=_default_settings)
    quiet_enabled: bool = True
    quiet_start: str = Field(default="23:00", pattern=_HHMM)
    quiet_end: str = Field(default="07:00", pattern=_HHMM)
    hourly_cap: int = Field(default=6, ge=1, le=60)
    report_time: str = Field(default="08:00", pattern=_HHMM)
    confirm_minutes: int = Field(default=2, ge=1, le=30)
    reminder_hours: int = Field(default=3, ge=1, le=48)
    # Proteções contra repetição e excesso
    identical_hours: int = Field(default=6, ge=1, le=72)
    daily_cap: int = Field(default=40, ge=1, le=500)
    urgent_hourly_cap: int = Field(default=10, ge=1, le=60)
    burst_limit: int = Field(default=8, ge=3, le=60)
    pause_keeps_urgent: bool = True
    # A partir de quanto uso (em %) e de quantos dias sem backup o aviso sai
    memory_limit: int = Field(default=92, ge=70, le=98)
    disk_tight: int = Field(default=80, ge=60, le=90)
    disk_full: int = Field(default=90, ge=75, le=97)
    backup_days: int = Field(default=3, ge=1, le=14)

    @model_validator(mode="after")
    def _disk_order(self) -> Self:
        if self.disk_tight >= self.disk_full:
            raise ValueError(
                "O disco “acabando” precisa avisar antes do disco “quase no fim”."
            )
        return self

    @field_validator("topics")
    @classmethod
    def _topics(cls, value: dict[TopicKey, str]) -> dict[TopicKey, str]:
        merged = {key: value.get(key, key) for key in TOPIC_KEYS}
        for suffix in merged.values():
            if not re.fullmatch(_SUFFIX, suffix):
                raise ValueError(
                    "Use letras minúsculas, números e hífen (até 3 partes)."
                )
        if len(set(merged.values())) != len(merged):
            raise ValueError("Cada tópico precisa de um nome diferente.")
        return merged

    @field_validator("events")
    @classmethod
    def _events(cls, value: dict[str, EventSetting]) -> dict[str, EventSetting]:
        unknown = set(value) - set(CATALOG)
        if unknown:
            raise ValueError(f"Tipo de aviso desconhecido: {min(unknown)}")
        return {**_default_settings(), **value}


async def read_config(session: AsyncSession) -> NotifyConfig:
    row = await session.get(SystemText, KEY_CONFIG)
    if row is None:
        return NotifyConfig()
    try:
        return NotifyConfig.model_validate(json.loads(row.value))
    except ValueError, ValidationError:
        return NotifyConfig()


async def save_config(session: AsyncSession, config: NotifyConfig) -> None:
    await session.merge(SystemText(key=KEY_CONFIG, value=config.model_dump_json()))
    write_vigia_hint(config)


def write_vigia_hint(config: NotifyConfig) -> None:
    """Deixa num arquivo o que o vigia reserva precisa saber (ele roda sem a API, sem banco)."""
    directory = Path(settings.state_dir) if settings.state_dir else None
    if directory is None or not directory.is_dir():
        return
    on = config.enabled and config.events["site_fora"].enabled
    topic = topic_name(config, config.events["site_fora"].topic)
    try:
        temporary = directory / f".vigia.{uuid.uuid4().hex}.tmp"
        temporary.write_text(
            json.dumps({"on": on, "topic": topic}, separators=(",", ":")),
            encoding="utf-8",
        )
        temporary.replace(directory / "vigia.json")
    except OSError:
        log_event("notify.vigia_hint_failed")


def topic_name(config: NotifyConfig, key: str) -> str:
    return f"{settings.ntfy_topic_prefix}-{config.topics[key]}"  # type: ignore[index]


def configured() -> bool:
    return bool(settings.ntfy_url.strip())


# ---------------------------------------------------------------- texto das mensagens


@dataclass(frozen=True)
class Message:
    title: str
    body: str
    priority: int
    topic: TopicKey


_WEEKDAYS = ["segunda", "terça", "quarta", "quinta", "sexta", "sábado", "domingo"]


def now_brt() -> datetime:
    return datetime.now(BRASILIA)


def clock(value: object) -> str:
    moment = _as_datetime(value)
    return moment.astimezone(BRASILIA).strftime("%H:%M") if moment else "?"


def long_date(value: date) -> str:
    return f"{_WEEKDAYS[value.weekday()]}, {value:%d/%m}"


def _as_datetime(value: object) -> datetime | None:
    if isinstance(value, datetime):
        return value if value.tzinfo else value.replace(tzinfo=UTC)
    if isinstance(value, str) and value:
        try:
            parsed = datetime.fromisoformat(value)
        except ValueError:
            return None
        return parsed if parsed.tzinfo else parsed.replace(tzinfo=UTC)
    return None


def span(seconds: float) -> str:
    """Duração em palavras: 'menos de 1 minuto', '6 minutos', '1 hora e 5 minutos'."""
    minutes = int(seconds // 60)
    if minutes < 1:
        return "menos de 1 minuto"
    if minutes < 60:
        return f"{minutes} minuto" + ("s" if minutes != 1 else "")
    hours, rest = divmod(minutes, 60)
    text = f"{hours} hora" + ("s" if hours != 1 else "")
    return text + (f" e {rest} minuto" + ("s" if rest != 1 else "") if rest else "")


def _ago(value: object, now: datetime | None = None) -> str:
    moment = _as_datetime(value)
    if not moment:
        return "nunca"
    seconds = ((now or datetime.now(UTC)) - moment).total_seconds()
    if seconds < 90:
        return "agora há pouco"
    if seconds < 3600:
        return f"há {int(seconds // 60)} minutos"
    if seconds < 86400:
        hours = int(seconds // 3600)
        return f"há {hours} hora" + ("s" if hours != 1 else "")
    days = int(seconds // 86400)
    return f"há {days} dia" + ("s" if days != 1 else "")


def _pct(value: object) -> str:
    return f"{round(float(value))}%" if isinstance(value, (int, float)) else "sem dado"


def _num(ctx: dict[str, Any], key: str, default: float = 0) -> float:
    try:
        return float(ctx.get(key, default))
    except TypeError, ValueError:
        return default


def _text(ctx: dict[str, Any], key: str, default: str = "") -> str:
    return str(ctx.get(key) or default)[:200]


def _site_fora(ctx: dict[str, Any], kind: str) -> tuple[str, str]:
    since = ctx.get("since")
    if kind == "recovered":
        return (
            "🟢 O Followw voltou",
            f"Ficou fora do ar por {span(_num(ctx, 'seconds', 360))} "
            f"(das {clock(since)} às {clock(ctx.get('until'))}).\n"
            "Já está funcionando de novo.\n\n"
            "👉 Não precisa fazer nada.",
        )
    still = ctx.get("reminder")
    return (
        "🔴 O Followw saiu do ar" if not still else "🔴 O Followw continua fora do ar",
        f"O site parou de responder às {clock(since)}"
        + (f" (faz {span(_num(ctx, 'seconds'))})." if still else ".")
        + "\n\n❗ Quer dizer: ninguém consegue entrar no app agora.\n\n"
        "👉 O que fazer: abra o painel do admin para ver o motivo. "
        "Se o painel também não abrir, o servidor pode estar desligado: "
        "veja no site da hospedagem (a VPS).",
    )


def _banco_fora(ctx: dict[str, Any], kind: str) -> tuple[str, str]:
    since = ctx.get("since")
    if kind == "recovered":
        return (
            "🟢 O banco de dados voltou",
            f"Ficou parado por {span(_num(ctx, 'seconds', 300))} "
            f"(das {clock(since)} às {clock(ctx.get('until'))}).\n"
            "O app já pode salvar e ler os dados de novo.\n\n"
            "👉 Não precisa fazer nada.",
        )
    return (
        "🔴 O banco de dados parou",
        f"O banco, onde ficam o catálogo e os dados da comunidade, não responde desde as {clock(since)}.\n\n"
        "❗ Quer dizer: o app não consegue ler nem salvar nada. Os dados continuam guardados.\n\n"
        "👉 O que fazer: veja se a VPS está sem espaço ou sem memória. "
        "Depois reinicie o banco pela hospedagem.",
    )


def _memoria(ctx: dict[str, Any], kind: str) -> tuple[str, str]:
    if kind == "recovered":
        return (
            "🟢 A memória do servidor normalizou",
            f"Agora está usando {_pct(ctx.get('percent'))}. Já passou o aperto.\n\n"
            "👉 Não precisa fazer nada.",
        )
    return (
        "🟠 O servidor está sem memória sobrando",
        f"A memória está {_pct(ctx.get('percent'))} usada há vários minutos.\n\n"
        "❗ Quer dizer: o app pode ficar lento ou reiniciar sozinho.\n\n"
        "👉 O que fazer: se continuar assim, aumente a memória da VPS "
        "ou veja no painel (Operações) o que está pesando.",
    )


def _muitos_acessos(ctx: dict[str, Any], kind: str) -> tuple[str, str]:
    return (
        "🛡️ Muitos acessos suspeitos",
        f"O app bloqueou {int(_num(ctx, 'bans', 12))} endereços de uma vez "
        f"(eram {int(_num(ctx, 'before', 2))} antes).\n\n"
        "❗ Quer dizer: alguém pode estar tentando derrubar ou invadir o site. "
        "O Followw se protege sozinho e continua no ar.\n\n"
        "👉 O que fazer: se o site ficar lento, ligue o modo “Estou sob ataque” na Cloudflare. "
        "Os bloqueios aparecem no painel, em Rede.",
    )


def _disco(ctx: dict[str, Any], kind: str, urgent: bool) -> tuple[str, str]:
    used = _num(ctx, "percent", 92)
    free = round(100 - used)
    return (
        "🔴 O espaço do servidor está quase no fim"
        if urgent
        else "🟠 O espaço do servidor está acabando",
        f"Sobram só {free}% de espaço livre (usado: {round(used)}%).\n\n"
        + (
            "❗ Quer dizer: se encher, o app pode parar e o banco pode travar.\n\n"
            if urgent
            else "❗ Quer dizer: ainda funciona, mas vale limpar antes que fique grave.\n\n"
        )
        + "👉 O que fazer: apague backups antigos que estão na VPS "
        "ou aumente o disco.",
    )


def _deploy_ok(ctx: dict[str, Any], kind: str) -> tuple[str, str]:
    return (
        "✅ Atualização publicada",
        f"O site já está com a versão nova: “{_text(ctx, 'subject', 'Ajusta o painel')}”.\n"
        f"Demorou {span(_num(ctx, 'seconds', 190))} e está tudo funcionando.\n\n"
        "👉 Não precisa fazer nada.",
    )


def _deploy_falhou(ctx: dict[str, Any], kind: str) -> tuple[str, str]:
    return (
        "❌ A atualização deu errado",
        f"Tentei publicar “{_text(ctx, 'subject', 'a versão nova')}”, mas não deu certo: "
        f"{_text(ctx, 'reason', 'o site não ficou saudável')}.\n\n"
        "✔️ O site continua funcionando com a versão anterior. Nada foi perdido.\n\n"
        "👉 O que fazer: abra o painel, aba Deploy, e veja o que mudou. "
        "A atualização só será tentada de novo quando houver uma versão corrigida.",
    )


def _deploy_voltou(ctx: dict[str, Any], kind: str) -> tuple[str, str]:
    return (
        "↩️ O site voltou para a versão anterior",
        f"{_text(ctx, 'reason', 'A atualização foi desfeita')}.\n"
        f"Agora está no ar: “{_text(ctx, 'subject', 'versão anterior')}”.\n\n"
        "👉 Se foi sem querer, publique de novo pela VPS.",
    )


def _versao_nova(ctx: dict[str, Any], kind: str) -> tuple[str, str]:
    count = int(_num(ctx, "count", 2))
    return (
        "🆕 Tem versão nova esperando",
        f"O GitHub tem {count} novidade{'s' if count != 1 else ''} que ainda não "
        f"{'foram publicadas' if count != 1 else 'foi publicada'} no site.\n"
        f"A mais recente: “{_text(ctx, 'subject', 'Ajusta o painel')}”.\n"
        + (
            "\n⚠️ Esta atualização mexe no banco de dados.\n"
            if ctx.get("migration")
            else ""
        )
        + "\n👉 Quando quiser, publique pela VPS. O painel, aba Deploy, mostra o que mudou.",
    )


def _backup_ok(ctx: dict[str, Any], kind: str) -> tuple[str, str]:
    return (
        "💾 Backup feito",
        "Uma cópia de segurança do banco foi feita e guardada com senha.\n\n"
        "👉 Não precisa fazer nada.",
    )


def _backup_falhou(ctx: dict[str, Any], kind: str) -> tuple[str, str]:
    return (
        "🔴 O backup falhou",
        f"Não consegui fazer a cópia de segurança: {_text(ctx, 'reason', 'erro ao copiar o banco')}.\n\n"
        "❗ Quer dizer: enquanto isso, um problema no servidor poderia perder dados.\n\n"
        "👉 O que fazer: veja se há espaço no disco e rode o backup de novo.",
    )


def _backup_atrasado(ctx: dict[str, Any], kind: str) -> tuple[str, str]:
    last = ctx.get("last")
    return (
        "🟠 Faz dias que não há backup",
        (
            f"O último backup foi {_ago(last)}."
            if last
            else "Ainda não existe nenhum backup registrado."
        )
        + "\n\n❗ Quer dizer: se algo der errado, os dados mais novos não estão guardados.\n\n"
        "👉 O que fazer: rode o backup e agende para todo dia.",
    )


def _link_quebrado(ctx: dict[str, Any], kind: str) -> tuple[str, str]:
    names = [str(n)[:60] for n in (ctx.get("names") or ["Portal da Transparência"])][:5]
    extra = int(_num(ctx, "extra"))
    plural = len(names) + extra > 1
    return (
        "🔗 "
        + (
            "Links do app pararam de abrir"
            if plural
            else "Um link do app parou de abrir"
        ),
        "Não estão abrindo:\n"
        + "\n".join(f"• {n}" for n in names)
        + (f"\n• e mais {extra}" if extra else "")
        + "\n\n❗ Quer dizer: quem tocar nesse botão no app não vai chegar ao site.\n\n"
        "👉 O que fazer: abra o painel, aba Links do app, e corrija o endereço.",
    )


def _teste(ctx: dict[str, Any], kind: str) -> tuple[str, str]:
    return (
        "🔔 Teste do Followw",
        f"Se você está lendo isto, as notificações estão funcionando.\n"
        f"Enviado às {clock(datetime.now(UTC))}.\n\n"
        "👉 Não precisa fazer nada.",
    )


def _status_line(
    ok: bool | None, good: str, bad: str, unknown: str = "sem dado"
) -> str:
    if ok is None:
        return f"❔ {unknown}"
    return ("✔️ " + good) if ok else ("⚠️ " + bad)


def _report_body(ctx: dict[str, Any], weekly: bool) -> tuple[str, str]:
    day = ctx.get("date")
    when = day if isinstance(day, date) else now_brt().date()
    incidents = list(ctx.get("incidents") or [])
    held = int(_num(ctx, "held"))
    total = int(_num(ctx, "checks_total"))
    ok = int(_num(ctx, "checks_ok"))
    uptime = (ok / total * 100) if total else None
    problems = []
    if uptime is not None and uptime < 99.5:
        problems.append("o site caiu")
    if _num(ctx, "disk_percent") >= _num(ctx, "disk_full", 90):
        problems.append("o disco está quase cheio")
    if ctx.get("backup_old"):
        problems.append("faz dias que não há backup")
    if int(_num(ctx, "links_broken")):
        problems.append("tem link quebrado")
    head = (
        "🟢 Tudo certo." if not problems else "🟠 Atenção: " + ", ".join(problems) + "."
    )
    head = (
        head
        if weekly is False
        else head.replace("Tudo certo.", "Tudo certo na semana.")
    )
    lines = [head, ""]
    lines.append("🌐 O site" + (" (últimos 7 dias)" if weekly else ""))
    if uptime is None:
        lines.append("• Ainda não tenho medições suficientes.")
    else:
        lines.append(
            "• Ficou no ar "
            + f"{uptime:.1f}".removesuffix(".0").replace(".", ",")
            + "% do tempo"
            + (f" ({span((total - ok) * 60)} fora)" if total - ok else "")
        )
        lines.append(
            f"• Caiu {len(incidents)} vez{'es' if len(incidents) != 1 else ''}"
            if incidents
            else "• Não caiu nenhuma vez"
        )
    for item in incidents[:3]:
        lines.append(f"   – {item}")
    lines += ["", "👥 Uso"]
    if ctx.get("users") is None:
        lines.append("• sem dado")
    else:
        users = int(_num(ctx, "users"))
        lines.append(
            f"• {users} {'pessoa usou' if users == 1 else 'pessoas usaram'} o app"
            + (" na semana" if weekly else "")
        )
    pending = int(_num(ctx, "pending"))
    lines.append(
        f"• {pending} envio{'s' if pending != 1 else ''} esperando você aprovar"
        if pending
        else "• Nenhum envio esperando aprovação"
    )
    lines += [
        "",
        "🖥️ O servidor",
        _status_line(
            None
            if ctx.get("disk_percent") is None
            else _num(ctx, "disk_percent") < _num(ctx, "disk_tight", 80),
            f"Espaço: {_pct(ctx.get('disk_percent'))} usado",
            f"Espaço: {_pct(ctx.get('disk_percent'))} usado (apertando)",
        ),
        _status_line(
            None
            if ctx.get("memory_percent") is None
            else _num(ctx, "memory_percent") < 85,
            f"Memória: {_pct(ctx.get('memory_percent'))} usada",
            f"Memória: {_pct(ctx.get('memory_percent'))} usada (alta)",
        ),
        "",
        "💾 Backup",
        (
            f"• Último: {_ago(ctx.get('backup_at'))}"
            + (" ✔️" if not ctx.get("backup_old") else " ⚠️ está atrasado")
            if ctx.get("backup_at")
            else "• Ainda não há backup registrado ⚠️"
        ),
        "",
        "🚀 Publicação",
    ]
    if ctx.get("deploy_subject"):
        lines.append(
            f"• No ar: “{_text(ctx, 'deploy_subject')}” ({_ago(ctx.get('deploy_at'))})"
        )
    else:
        lines.append("• Sem registro de publicação")
    waiting = int(_num(ctx, "versions_waiting"))
    lines.append(
        f"• {waiting} novidade{'s' if waiting != 1 else ''} no GitHub esperando publicação"
        if waiting
        else "• Nada novo esperando no GitHub"
    )
    broken = int(_num(ctx, "links_broken"))
    lines += [
        "",
        "🔗 Links do app: "
        + (f"{broken} sem abrir ⚠️" if broken else "todos funcionando ✔️"),
        "",
        f"🔔 Avisos enviados: {int(_num(ctx, 'sent'))}"
        + (
            f" · {held} guardado{'s' if held != 1 else ''} (silêncio ou excesso)"
            if held
            else ""
        ),
    ]
    start = ctx.get("start")
    title = (
        f"📋 Resumo da semana — {start:%d/%m} a {when:%d/%m}"
        if weekly and isinstance(start, date)
        else f"📋 Resumo da semana — até {when:%d/%m}"
        if weekly
        else f"📋 Resumo de ontem — {long_date(when)}"
    )
    return title, "\n".join(lines)


_RENDER: dict[str, Callable[[dict[str, Any], str], tuple[str, str]]] = {
    "site_fora": _site_fora,
    "banco_fora": _banco_fora,
    "memoria_alta": _memoria,
    "muitos_acessos": _muitos_acessos,
    "disco_cheio": lambda ctx, kind: _disco(ctx, kind, True),
    "disco_enchendo": lambda ctx, kind: _disco(ctx, kind, False),
    "deploy_ok": _deploy_ok,
    "deploy_falhou": _deploy_falhou,
    "deploy_voltou": _deploy_voltou,
    "versao_nova": _versao_nova,
    "backup_ok": _backup_ok,
    "backup_falhou": _backup_falhou,
    "backup_atrasado": _backup_atrasado,
    "link_quebrado": _link_quebrado,
    "teste": _teste,
    "relatorio_diario": lambda ctx, kind: _report_body(ctx, False),
    "relatorio_semanal": lambda ctx, kind: _report_body(ctx, True),
}


def render(
    event: str,
    ctx: dict[str, Any] | None = None,
    kind: Literal["alert", "recovered"] = "alert",
    config: NotifyConfig | None = None,
) -> Message:
    definition = CATALOG[event]
    title, body = _RENDER[event](ctx or {}, kind)
    setting = (config or NotifyConfig()).events[event]
    recovered = kind == "recovered"
    return Message(
        title=title,
        body=body,
        priority=3 if recovered else definition.priority,
        topic="avisos" if recovered else setting.topic,
    )


def sample_context(event: str) -> dict[str, Any]:
    """Valores de exemplo, para o painel mostrar como a mensagem chega."""
    now = datetime.now(UTC)
    base: dict[str, dict[str, Any]] = {
        "site_fora": {"since": now - timedelta(minutes=8), "seconds": 480},
        "banco_fora": {"since": now - timedelta(minutes=5), "seconds": 300},
        "disco_cheio": {"percent": 93},
        "disco_enchendo": {"percent": 82},
        "memoria_alta": {"percent": 94},
        "muitos_acessos": {"bans": 14, "before": 2},
        "deploy_ok": {"subject": "Ajusta o painel de notificações", "seconds": 190},
        "deploy_falhou": {
            "subject": "Muda a tela inicial",
            "reason": "o site não ficou saudável em 5 minutos",
        },
        "deploy_voltou": {
            "reason": "A atualização não funcionou e foi desfeita",
            "subject": "Ajusta o painel de notificações",
        },
        "versao_nova": {
            "count": 3,
            "subject": "Mostra o resultado do deploy",
            "migration": False,
        },
        "link_quebrado": {
            "names": ["Portal da Transparência", "Extensão (SIGAA)"],
            "extra": 0,
        },
        "backup_atrasado": {"last": now - timedelta(days=4)},
        "backup_falhou": {"reason": "não havia espaço no disco"},
    }
    if event in {"relatorio_diario", "relatorio_semanal"}:
        weekly = event == "relatorio_semanal"
        return {
            "date": now_brt().date() - timedelta(days=1),
            "start": now_brt().date() - timedelta(days=7),
            "checks_total": 10080 if weekly else 1440,
            "checks_ok": 10062 if weekly else 1440,
            "incidents": ["quinta às 14:32, por 18 minutos"] if weekly else [],
            "users": 1280 if weekly else 312,
            "pending": 3,
            "disk_percent": 41,
            "memory_percent": 58,
            "backup_at": now - timedelta(hours=5),
            "backup_old": False,
            "deploy_subject": "Ajusta o painel de notificações",
            "deploy_at": now - timedelta(days=2),
            "versions_waiting": 2,
            "links_broken": 0,
            "sent": 9 if weekly else 2,
            "held": 1,
        }
    return base.get(event, {})


# ---------------------------------------------------------------- estado e proteção contra excesso

_MEMORY_STATE: dict[str, Any] = {}


def _empty_state() -> dict[str, Any]:
    return {
        "sent": {},
        "hour": {"start": "", "count": 0, "overflow": 0},
        "ledger": [],
        "days": {},
        "report": {},
        "checks": {},
        "extra": {},
    }


async def with_state[T](
    db: Database | None, change: Callable[[dict[str, Any]], T], *, strict: bool = False
) -> T:
    """Lê, muda e grava o estado numa transação com trava (vários processos usam o mesmo).

    Se o banco estiver fora, segue com uma cópia em memória: o aviso de que o banco parou precisa sair
    justamente quando ele não responde.
    """
    if db is not None:

        async def run(session: AsyncSession) -> T:
            row = await session.get(SystemText, KEY_STATE, with_for_update=True)
            try:
                state = (
                    {**_empty_state(), **json.loads(row.value)}
                    if row
                    else _empty_state()
                )
            except ValueError:
                state = _empty_state()
            for pending in _MEMORY_STATE.pop("pending_ledger", []):
                state["ledger"].append(pending)
            result = change(state)
            state["ledger"] = state["ledger"][-MAX_LEDGER:]
            _trim(state)
            await session.merge(SystemText(key=KEY_STATE, value=json.dumps(state)))
            return result

        try:
            if current().get("scope") == "admin":
                return await db.write(run)
            with use_context(scope="notify"):
                return await db.write(run)
        except Exception:
            if strict:
                raise
            log_event("notify.state_unavailable")
    if not _MEMORY_STATE.get("state"):
        _MEMORY_STATE["state"] = _empty_state()
    before = len(_MEMORY_STATE["state"]["ledger"])
    result = change(_MEMORY_STATE["state"])
    state = _MEMORY_STATE["state"]
    _MEMORY_STATE.setdefault("pending_ledger", []).extend(state["ledger"][before:])
    state["ledger"] = state["ledger"][-MAX_LEDGER:]
    _MEMORY_STATE["pending_ledger"] = _MEMORY_STATE["pending_ledger"][-MAX_LEDGER:]
    return result


def day_of(state: dict[str, Any], moment: datetime) -> dict[str, Any]:
    """O dia no estado, sempre com todos os contadores, não importa quem o criou primeiro."""
    day = state["days"].setdefault(moment.astimezone(BRASILIA).date().isoformat(), {})
    for name, empty in {"checks": 0, "ok": 0, "sent": 0}.items():
        day.setdefault(name, empty)
    day.setdefault("incidents", [])
    return day


def _digest(message: Message) -> str:
    raw = f"{message.topic}|{message.title}|{message.body}".encode()
    return hashlib.sha1(raw, usedforsecurity=False).hexdigest()[:16]


async def set_pause(db: Database, minutes: int) -> str | None:
    """Pausa os avisos por um tempo (manutenção). 0 retoma. Devolve até quando."""
    until = (
        (datetime.now(UTC) + timedelta(minutes=minutes)).isoformat(timespec="seconds")
        if minutes
        else None
    )

    def change(state: dict[str, Any]) -> None:
        state["pause"] = {"until": until} if until else {}

    await with_state(db, change, strict=True)
    return until


async def read_status(db: Database) -> dict[str, Any]:
    """Números de hoje para o painel: enviados, contidos por proteção e a pausa."""

    async def read(session: AsyncSession) -> dict[str, Any]:
        row = await session.get(SystemText, KEY_STATE)
        try:
            return json.loads(row.value) if row else {}
        except ValueError:
            return {}

    try:
        state = await db.read(read)
    except Exception:  # noqa: BLE001
        state = {}
    today = (state.get("days") or {}).get(now_brt().date().isoformat(), {})
    until = _as_datetime((state.get("pause") or {}).get("until"))
    sent = [
        i
        for i in state.get("ledger", [])
        if i.get("state") == "enviada" and not i.get("test")
    ]
    return {
        "sent_today": today.get("sent", 0),
        "blocked_today": today.get("blocked", {}),
        "paused_until": until.isoformat()
        if until and until > datetime.now(UTC)
        else None,
        "last_sent_at": sent[-1]["at"] if sent else None,
    }


def _trim(state: dict[str, Any]) -> None:
    cutoff = (datetime.now(UTC) - timedelta(days=KEEP_DAYS)).isoformat()
    hashes = state["extra"].get("hashes")
    if hashes:
        recent = (datetime.now(UTC) - timedelta(days=3)).isoformat()
        state["extra"]["hashes"] = {k: v for k, v in hashes.items() if v >= recent}
    state["sent"] = {k: v for k, v in state["sent"].items() if v >= cutoff}
    keep = sorted(state["days"])[-KEEP_DAYS:]
    state["days"] = {k: state["days"][k] for k in keep}


def in_quiet_hours(config: NotifyConfig, moment: datetime) -> bool:
    if not config.quiet_enabled:
        return False
    local = moment.astimezone(BRASILIA).strftime("%H:%M")
    start, end = config.quiet_start, config.quiet_end
    if start == end:
        return False
    return start <= local < end if start < end else (local >= start or local < end)


Outcome = Literal[
    "enviada",
    "falhou",
    "repetida",
    "desligada",
    "guardada",
    "agrupada",
    "pausada",
    "limite",
    "sem_servidor",
]


class Notifier:
    def __init__(self, db: Database | None = None) -> None:
        self.db = db

    async def config(self) -> NotifyConfig:
        if self.db is None:
            return NotifyConfig()
        try:
            return await self.db.read(read_config)
        except Exception:  # noqa: BLE001
            return NotifyConfig()

    async def publish(
        self,
        event: str,
        ctx: dict[str, Any] | None = None,
        *,
        kind: Literal["alert", "recovered"] = "alert",
        dedupe: str = "",
        manual: bool = False,
        client: httpx.AsyncClient | None = None,
        config: NotifyConfig | None = None,
        topic: TopicKey | None = None,
        now: datetime | None = None,
    ) -> Outcome:
        """Manda um aviso. `manual` (teste feito no painel) ignora desligado, silêncio e limites."""
        definition = CATALOG[event]
        if not configured():
            return "sem_servidor"
        cfg = config or await self.config()
        setting = cfg.events[event]
        if not manual and (not cfg.enabled or not setting.enabled):
            return "desligada"
        message = render(event, ctx, kind, cfg)
        if manual:
            message = Message(
                f"🧪 TESTE · {message.title}",
                message.body,
                message.priority,
                topic or message.topic,
            )
        moment = now or datetime.now(UTC)
        key = f"{event}:{kind}:{dedupe}"
        minutes = setting.cooldown_minutes

        reserved_bucket: dict[str, str] = {}

        def decide(state: dict[str, Any]) -> str:
            day = day_of(state, moment)

            def blocked(reason: str, *, record: bool = False) -> str:
                counts = day.setdefault("blocked", {})
                counts[reason] = counts.get(reason, 0) + 1
                if record:
                    _record(state, moment, event, message, reason)
                return reason

            def allow() -> str:
                state["sent"][key] = moment.isoformat()
                state["extra"].setdefault("hashes", {})[_digest(message)] = (
                    moment.isoformat()
                )
                return "enviar"

            if manual:
                return "enviar"  # teste feito por você: não conta em nenhum limite
            # "vip": o que precisa chegar mesmo com o resto contido (urgente, ou a volta de um urgente)
            vip = message.topic == "urgente" or kind == "recovered"
            until = _as_datetime((state.get("pause") or {}).get("until"))
            if until and until > moment and not (vip and cfg.pause_keeps_urgent):
                return blocked("pausada")
            last = _as_datetime(state["sent"].get(key))
            if last and moment - last < timedelta(minutes=minutes):
                return blocked("repetida")
            same = _as_datetime(state["extra"].get("hashes", {}).get(_digest(message)))
            if same and moment - same < timedelta(hours=cfg.identical_hours):
                return blocked("repetida")
            if vip:
                hour = state["extra"].setdefault(
                    "urgent_hour", {"start": "", "count": 0}
                )
                start = _as_datetime(hour["start"])
                if not start or moment - start >= timedelta(hours=1):
                    hour.update(start=moment.isoformat(), count=0)
                if hour["count"] >= cfg.urgent_hourly_cap:
                    return blocked("limite", record=True)
                hour["count"] += 1
                reserved_bucket["kind"] = "urgent"
                reserved_bucket["start"] = hour["start"]
            elif not definition.report:
                if in_quiet_hours(cfg, moment):
                    return blocked("guardada", record=True)
                recent = [
                    t
                    for t in state["extra"].get("burst", [])
                    if (_as_datetime(t) or moment) > moment - timedelta(minutes=10)
                ]
                state["extra"]["burst"] = recent
                if len(recent) >= cfg.burst_limit:
                    return blocked("agrupada", record=True)
                hour = state["hour"]
                start = _as_datetime(hour["start"])
                if not start or moment - start >= timedelta(hours=1):
                    hour.update(start=moment.isoformat(), count=0, overflow=0)
                if hour["count"] >= cfg.hourly_cap:
                    hour["overflow"] += 1
                    return blocked("agrupada", record=True)
                if day.get("sent", 0) >= cfg.daily_cap:
                    return blocked("limite", record=True)
                hour["count"] += 1
                stamp = moment.isoformat()
                state["extra"].setdefault("burst", []).append(stamp)
                reserved_bucket["kind"] = "normal"
                reserved_bucket["start"] = hour["start"]
                reserved_bucket["burst"] = stamp
            return allow()

        verdict = await with_state(self.db, decide)
        if verdict != "enviar":
            return verdict  # type: ignore[return-value]
        sent_id = await self._send(cfg, message, client)

        def finish(state: dict[str, Any]) -> None:
            _record(
                state,
                moment,
                event,
                message,
                "enviada" if sent_id else "falhou",
                sent_id,
                manual=manual,
            )
            if not sent_id:
                # deixa tentar de novo na próxima
                state["sent"].pop(key, None)
                state["extra"].get("hashes", {}).pop(_digest(message), None)
                bucket_kind = reserved_bucket.get("kind")
                bucket_start = reserved_bucket.get("start")
                if bucket_kind == "urgent":
                    uh = state["extra"].get("urgent_hour")
                    if (
                        uh
                        and uh.get("start") == bucket_start
                        and uh.get("count", 0) > 0
                    ):
                        uh["count"] -= 1
                elif bucket_kind == "normal":
                    nh = state.get("hour")
                    if (
                        nh
                        and nh.get("start") == bucket_start
                        and nh.get("count", 0) > 0
                    ):
                        nh["count"] -= 1
                    burst_stamp = reserved_bucket.get("burst")
                    burst = state["extra"].get("burst")
                    if burst_stamp and isinstance(burst, list) and burst_stamp in burst:
                        burst.remove(burst_stamp)
            if sent_id and not manual:
                day_of(state, moment)["sent"] += 1

        await with_state(self.db, finish)
        return "enviada" if sent_id else "falhou"

    async def _send(
        self,
        cfg: NotifyConfig,
        message: Message,
        client: httpx.AsyncClient | None = None,
    ) -> str | None:
        """Entrega ao ntfy em JSON (aceita acentos e emojis). Devolve o id da mensagem."""
        payload: dict[str, Any] = {
            "topic": topic_name(cfg, message.topic),
            "title": message.title,
            "message": message.body,
            "priority": message.priority,
        }
        panel = settings.public_url.rstrip("/") + "/api/admin"
        if panel.startswith("https://"):
            payload["click"] = panel
            payload["actions"] = [
                {"action": "view", "label": "Abrir o painel", "url": panel}
            ]
        owns = client is None
        client = client or httpx.AsyncClient(timeout=8.0)
        try:
            response = await client.post(
                settings.ntfy_url.rstrip("/") + "/",
                json=payload,
                auth=(settings.ntfy_user, settings.ntfy_password),
            )
            response.raise_for_status()
            return str(response.json().get("id") or "ok")[:40]
        except httpx.HTTPError, ValueError:
            log_event("notify.send_failed")
            return None
        finally:
            if owns:
                await client.aclose()


def _record(
    state: dict[str, Any],
    moment: datetime,
    event: str,
    message: Message,
    outcome: str,
    sent_id: str | None = None,
    *,
    manual: bool = False,
) -> None:
    state["ledger"].append(
        {
            "at": moment.isoformat(timespec="seconds"),
            "event": event,
            "topic": message.topic,
            "title": message.title,
            "priority": message.priority,
            "state": outcome,
            "test": manual,
            "id": sent_id,
        }
    )


async def server_status(client: httpx.AsyncClient | None = None) -> dict[str, Any]:
    if not configured():
        return {
            "configured": False,
            "reachable": None,
            "detail": "O servidor de notificações não está instalado nesta máquina. Na VPS ele sobe junto com o Followw.",
        }
    owns = client is None
    client = client or httpx.AsyncClient(timeout=4.0)
    try:
        response = await client.get(settings.ntfy_url.rstrip("/") + "/v1/health")
        ok = response.status_code == 200 and response.json().get("healthy") is True
        return {
            "configured": True,
            "reachable": ok,
            "detail": "Servidor de notificações no ar."
            if ok
            else "O servidor respondeu, mas não está saudável.",
        }
    except httpx.HTTPError, ValueError:
        return {
            "configured": True,
            "reachable": False,
            "detail": "O servidor de notificações não respondeu.",
        }
    finally:
        if owns:
            await client.aclose()


async def read_ledger(db: Database) -> list[dict[str, Any]]:
    async def read(session: AsyncSession) -> list[dict[str, Any]]:
        row = await session.get(SystemText, KEY_STATE)
        if row is None:
            return []
        try:
            return list(json.loads(row.value).get("ledger") or [])
        except ValueError:
            return []

    try:
        ledger = await db.read(read)
    except Exception:  # noqa: BLE001
        ledger = []
    return list(reversed(ledger))[:50]


def public_info(config: NotifyConfig) -> dict[str, Any]:
    """O que o painel mostra para inscrever o celular (sem senhas)."""
    base = settings.ntfy_public_url.rstrip("/")
    return {
        "server_url": base,
        "user": "followw-leitor",
        "password_hint": "A senha está no arquivo deploy/production.env da VPS (NTFY_READER_PASSWORD).",
        "topics": {
            key: {
                "label": TOPIC_INFO[key][0],
                "help": TOPIC_INFO[key][1],
                "name": topic_name(config, key),
                "suffix": config.topics[key],
                "url": f"{base}/{topic_name(config, key)}" if base else "",
            }
            for key in TOPIC_KEYS
        },
        "prefix": settings.ntfy_topic_prefix,
    }


def catalog_info() -> list[dict[str, Any]]:
    return [
        {
            "key": d.key,
            "label": d.label,
            "help": d.help,
            "topic": d.topic,
            "priority": d.priority,
            "cooldown_minutes": d.cooldown_minutes,
            "default_enabled": d.default_enabled,
            "has_recovery": d.has_recovery,
            "report": d.report,
        }
        for d in CATALOG.values()
    ]
