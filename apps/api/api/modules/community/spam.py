"""Filtro de spam do conteúdo da comunidade: pontua o texto e diz por quê, em palavras simples.

Tudo o que alguém publica passa por aqui (junto da checagem de dado pessoal). O painel escolhe o que
fazer com a pontuação: só sinalizar, segurar para aprovação ou recusar. Nada é gravado: o filtro olha
o texto na hora. A única memória é um contador curto, em RAM, de textos idênticos repetidos.
"""

import re
import time
import unicodedata
from collections import Counter, OrderedDict, deque
from hashlib import sha256
from typing import Literal
from urllib.parse import urlsplit

from fastapi import HTTPException
from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator

_URL = re.compile(r"(?:https?://|www\.)[^\s<>\"']+", re.IGNORECASE)
_BARE_DOMAIN = re.compile(
    r"\b[a-z0-9][a-z0-9-]{1,40}\.(?:com\.br|org\.br|edu\.br|gov\.br|br|com|net|org|xyz|top|click|link|ru|info|site|online|shop|work|loan|live|app|me|ly|gl|cc|tk|ml|ga|cf|gq|zip|mov|io|dev|bet|vip|gg|ai|tv)(?:/[^\s<>\"']*)?\b",
    re.IGNORECASE,
)
SHORTENERS = frozenset(
    {
        "bit.ly",
        "tinyurl.com",
        "t.co",
        "goo.gl",
        "ow.ly",
        "is.gd",
        "buff.ly",
        "cutt.ly",
        "rb.gy",
        "shorturl.at",
        "tiny.cc",
        "s.id",
        "l.wl.co",
        "encurtador.com.br",
        "bl.ink",
        "rebrand.ly",
        "t.ly",
    }
)
SUSPICIOUS_TLDS = (
    ".xyz",
    ".top",
    ".click",
    ".work",
    ".loan",
    ".tk",
    ".ml",
    ".ga",
    ".cf",
    ".gq",
    ".zip",
    ".mov",
)
# Grupos de aviso que o app já usa de verdade: nunca contam como suspeitos.
TRUSTED = (
    "chat.whatsapp.com",
    "t.me",
    "aprender3.unb.br",
    "discord.gg",
    "discord.com",
    "unb.br",
    "sigaa.unb.br",
    "github.com",
    "drive.google.com",
    "docs.google.com",
    "youtube.com",
    "youtu.be",
)
COMMERCIAL = (
    "ganhe dinheiro",
    "renda extra",
    "trabalhe em casa",
    "investimento garantido",
    "lucro garantido",
    "emprestimo",
    "aposta",
    "apostas",
    "cassino",
    "tigrinho",
    "bet365",
    "blaze",
    "bitcoin",
    "cripto",
    "criptomoeda",
    "clique aqui",
    "clique no link",
    "promocao imperdivel",
    "oferta imperdivel",
    "ganhe seguidores",
    "comprar seguidores",
    "sorteio",
    "onlyfans",
    "conteudo adulto",
    "18+",
    "chame no whatsapp",
    "chama no zap",
    "chama no pv",
    "me chama no privado",
    "pix",
    "vendo",
    "vagas limitadas",
    "ultimas vagas",
    "robo de apostas",
    "dobre seu dinheiro",
    "ganhar dinheiro",
)
_ZERO_WIDTH = re.compile(r"[\u200b-\u200f\u2060\ufeff\u202a-\u202e]")
_EMOJI = re.compile(r"[\U0001f300-\U0001faff\u2600-\u27bf]")
Mode = Literal["off", "mark", "hold", "block"]


class SpamRules(BaseModel):
    model_config = ConfigDict(extra="forbid")

    # Padrão: só sinalizar no painel. Quem decide segurar ou recusar é a administração.
    mode: Mode = "mark"
    # a partir desta pontuação o envio fica na fila de aprovação (modos "segurar" e "recusar")
    hold_score: int = Field(default=60, ge=10, le=100)
    # a partir desta pontuação o envio é recusado (modo "recusar")
    block_score: int = Field(default=90, ge=20, le=100)
    max_links: int = Field(default=2, ge=0, le=20)
    flag_shorteners: bool = True
    flag_commercial: bool = True
    flag_repetition: bool = True
    flag_caps: bool = True
    # links de qualquer endereço desta lista são recusados sempre (modo diferente de "desligado")
    blocked_domains: list[str] = Field(default_factory=list, max_length=300)
    # arquivos com estes finais (inclusive disfarçados, como "boleto.pdf.exe") são suspeitos
    blocked_extensions: list[str] = Field(
        default_factory=lambda: [
            "exe",
            "bat",
            "cmd",
            "scr",
            "msi",
            "js",
            "vbs",
            "jar",
            "ps1",
            "lnk",
            "apk",
            "dll",
            "hta",
            "reg",
        ],
        max_length=60,
    )
    flag_file_names: bool = True
    # envios idênticos acima disso, em 10 minutos, de qualquer lugar, viram spam em massa (0 desliga)
    duplicate_limit: int = Field(default=3, ge=0, le=50)
    # novos envios do mesmo tipo acima disso em 10 minutos entram na fila ("modo enxurrada"; 0 desliga)
    flood_threshold: int = Field(default=0, ge=0, le=500)

    @field_validator("blocked_extensions")
    @classmethod
    def clean_extensions(cls, value: list[str]) -> list[str]:
        found = sorted(
            {item.strip().lower().lstrip(".") for item in value if item.strip()}
        )
        if any(not re.fullmatch(r"[a-z0-9]{1,8}", ext) for ext in found):
            raise ValueError("Informe só o final do arquivo, como exe ou bat.")
        return found

    @field_validator("blocked_domains")
    @classmethod
    def clean(cls, value: list[str]) -> list[str]:
        domains = sorted({_domain_of(item) for item in value if item.strip()})
        if any(not 3 <= len(d) <= 80 or "." not in d for d in domains):
            raise ValueError("Informe endereços como exemplo.com, sem o resto do link.")
        return domains

    @model_validator(mode="after")
    def validate_scores(self) -> SpamRules:
        if self.hold_score > self.block_score:
            raise ValueError(
                "A pontuação para segurar não pode ser maior que a pontuação para recusar."
            )
        return self


class Verdict(BaseModel):
    score: int
    reasons: list[str]
    domains: list[str]
    blocked: bool = False

    @property
    def level(self) -> str:
        return "alto" if self.score >= 70 else "medio" if self.score >= 40 else "baixo"


def _fold(value: str) -> str:
    cleaned = _ZERO_WIDTH.sub("", value)
    decomposed = unicodedata.normalize("NFKD", cleaned.casefold())
    return "".join(c for c in decomposed if not unicodedata.combining(c))


def _domain_of(value: str) -> str:
    raw = value.strip().lower()
    if "//" not in raw:
        raw = "http://" + raw
    try:
        host = (urlsplit(raw).hostname or "").removeprefix("www.")
    except ValueError:
        return ""
    return host


def _links(text: str) -> list[str]:
    found: list[str] = []
    spans: list[tuple[int, int]] = []
    for m in _URL.finditer(text):
        found.append(m.group(0).rstrip(".,;:!?)\"'"))
        spans.append(m.span())
    for m in _BARE_DOMAIN.finditer(text):
        s, e = m.span()
        if any(s < pe and e > ps for ps, pe in spans):
            continue
        found.append(m.group(0).rstrip(".,;:!?)\"'"))
    return found


# nomes de tecnologias que terminam em .js: citar "Node.js" não é anexar um script
_JS_NAMES = frozenset(
    f"{name}.js"
    for name in [
        "alpine",
        "angular",
        "backbone",
        "chart",
        "d3",
        "discord",
        "ember",
        "express",
        "jquery",
        "moment",
        "nest",
        "next",
        "node",
        "nuxt",
        "p5",
        "react",
        "socket.io",
        "solid",
        "svelte",
        "three",
        "vue",
    ]
)


def _dangerous_extensions(text: str, blocked_exts: list[str]) -> list[str]:
    """Procura extensões perigosas em nomes de arquivo e caminhos de URL (ignora TLDs de domínios)."""
    if not blocked_exts:
        return []
    blocked_set = set(blocked_exts)

    # Remove hostnames de URLs, preservando o caminho (ex.: /boleto.exe ou /f.exe.pdf).
    def strip_host(match: re.Match[str]) -> str:
        raw = match.group(0)
        if "//" not in raw:
            raw = "http://" + raw
        try:
            parts = urlsplit(raw)
        except ValueError:
            return " "
        return " " + (parts.path or "") + " "

    cleaned = _URL.sub(strip_host, text)
    cleaned = _BARE_DOMAIN.sub(strip_host, cleaned)
    found: set[str] = set()
    for token in re.findall(r"[^\s/\\?#\"'<>]+", cleaned.lower()):
        token = token.rstrip(".,;:!?)")
        if "." not in token or token.lstrip("([{") in _JS_NAMES:
            continue
        segments = token.split(".")[1:]
        for seg in segments:
            if seg in blocked_set:
                found.add(seg)
    return sorted(found)


def _trusted(domain: str) -> bool:
    return any(domain == d or domain.endswith("." + d) for d in TRUSTED)


def analyze(rules: SpamRules, *texts: str | None) -> Verdict:
    text = "\n".join(t for t in texts if t)
    if not text.strip():
        return Verdict(score=0, reasons=[], domains=[])
    score = 0
    reasons: list[str] = []
    blocked = False
    links = _links(text)
    domains: list[str] = []
    for link in links:
        domain = _domain_of(link)
        if domain and domain not in domains:
            domains.append(domain)
    for domain in domains:
        if any(domain == b or domain.endswith("." + b) for b in rules.blocked_domains):
            score = 100
            blocked = True
            reasons.append(f"Link de endereço bloqueado por você: {domain}")
    outside = [d for d in domains if not _trusted(d)]
    if len(links) > rules.max_links:
        score += min(40, 15 * (len(links) - rules.max_links))
        reasons.append(f"Tem {len(links)} links (o limite é {rules.max_links})")
    if rules.flag_shorteners:
        short = [
            d for d in domains if any(d == s or d.endswith("." + s) for s in SHORTENERS)
        ]
        if short:
            score += 30
            reasons.append(f"Link encurtado, que esconde o destino: {short[0]}")
    for domain in outside:
        if re.fullmatch(r"\d{1,3}(?:\.\d{1,3}){3}", domain):
            score += 25
            reasons.append("Link com número no lugar do nome do site")
            break
    for domain in outside:
        if domain.startswith("xn--") or ".xn--" in domain:
            score += 20
            reasons.append(f"Endereço com letras disfarçadas: {domain}")
            break
    for domain in outside:
        if domain.endswith(SUSPICIOUS_TLDS):
            score += 15
            reasons.append(f"Endereço de final suspeito: {domain}")
            break
    if rules.flag_file_names and rules.blocked_extensions:
        bad = _dangerous_extensions(text, rules.blocked_extensions)
        if bad:
            score += 60
            reasons.append("Arquivo com final perigoso: ." + ", .".join(bad))
    folded = _fold(text)
    if rules.flag_commercial:
        hits = [
            w for w in COMMERCIAL if re.search(rf"(?<!\w){re.escape(w)}(?!\w)", folded)
        ]
        if hits:
            score += min(60, 20 * len(hits))
            reasons.append(
                "Linguagem de propaganda ou golpe: "
                + ", ".join(f"“{h}”" for h in hits[:3])
            )
    if _ZERO_WIDTH.search(text):
        score += 20
        reasons.append("Caracteres invisíveis escondidos no texto")
    if rules.flag_repetition:
        words = re.findall(r"\w{3,}", folded)
        if words:
            top, count = Counter(words).most_common(1)[0]
            if count >= 6 and count / len(words) > 0.3:
                score += 20
                reasons.append(f"A mesma palavra se repete muito: “{top}”")
        if re.search(r"(.)\1{7,}", text):
            score += 10
            reasons.append("Letras ou símbolos repetidos em sequência")
        if len(_EMOJI.findall(text)) > 12:
            score += 10
            reasons.append("Excesso de emojis")
        if any(len(t) > 70 and "/" not in t and "." not in t for t in text.split()):
            score += 10
            reasons.append("Trecho enorme sem espaços")
    if rules.flag_caps:
        letters = [c for c in text if c.isalpha()]
        if (
            len(letters) >= 30
            and sum(c.isupper() for c in letters) / len(letters) > 0.7
        ):
            score += 15
            reasons.append("Texto quase todo em maiúsculas")
        if text.count("!") >= 6:
            score += 5
            reasons.append("Muitas exclamações")
    return Verdict(
        score=min(100, score), reasons=reasons, domains=domains, blocked=blocked
    )


_RECENT: OrderedDict[str, deque[float]] = OrderedDict()
_WINDOW = 600.0
_MAX_RECENT = 4000


def repeated(text: str) -> int:
    """Quantas vezes este mesmo texto chegou nos últimos 10 minutos (contando esta), só em memória."""
    cleaned = " ".join(_fold(text).split())
    if len(cleaned) < 12:
        return 1
    key = sha256(cleaned.encode()).hexdigest()
    now = time.monotonic()
    queue = _RECENT.get(key)
    if queue is None:
        queue = deque()
        _RECENT[key] = queue
    else:
        _RECENT.move_to_end(key)
    while queue and now - queue[0] > _WINDOW:
        queue.popleft()
    queue.append(now)
    if len(_RECENT) > _MAX_RECENT:
        for stale in [k for k, q in _RECENT.items() if not q or now - q[-1] > _WINDOW]:
            _RECENT.pop(stale, None)
        while len(_RECENT) > _MAX_RECENT:
            _RECENT.popitem(last=False)
    return len(queue)


def reset_memory() -> None:
    _RECENT.clear()


class SpamRejected(HTTPException):
    def __init__(self, reasons: list[str]) -> None:
        super().__init__(
            422,
            "Este envio parece spam ou traz um link bloqueado, por isso não foi aceito. "
            "Tire links suspeitos e propagandas e tente de novo.",
        )
        self.reasons = reasons


def screen(rules: SpamRules, *texts: str | None) -> Verdict:
    """Analisa o envio contando repetições; levanta `SpamRejected` se as regras mandam recusar."""
    verdict = analyze(rules, *texts)
    joined = " ".join(value for value in texts if value)
    if rules.duplicate_limit and repeated(joined) > rules.duplicate_limit:
        verdict.score = min(100, verdict.score + 50)
        verdict.reasons.append("O mesmo texto chegou várias vezes em poucos minutos")
    if verdict.blocked or (
        rules.mode == "block" and verdict.score >= rules.block_score
    ):
        raise SpamRejected(verdict.reasons)
    return verdict
