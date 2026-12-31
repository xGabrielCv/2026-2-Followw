from datetime import UTC, datetime, timedelta
from functools import cache

from cryptography.hazmat.primitives import hashes
from cryptography.hazmat.primitives.kdf.hkdf import HKDF
from fastapi import Request, Response
from joserfc import jwt
from joserfc.errors import JoseError
from joserfc.jwe import JWERegistry
from joserfc.jwk import OctKey
from pydantic import ValidationError
from sigaa_client import Credentials, UserProfile

from api.core.config import settings

ACCESS_COOKIE_NAME = "access_token"
REFRESH_COOKIE_NAME = "refresh_token"
# O perfil do SIGAA fica no navegador, cifrado: o servidor não o guarda.
PROFILE_COOKIE_NAME = "profile"
# Qual vínculo abrir na próxima entrada deste aparelho; não autentica ninguém.
LINK_COOKIE_NAME = "link_choice"
# Navegadores descartam cookies acima de ~4 KB.
_COOKIE_LIMIT = 3800

# JWE com chave simétrica direta: AES-GCM cifra e autentica o payload.
_JWE_HEADER = {"alg": "dir", "enc": "A256GCM"}
_JWE_REGISTRY = JWERegistry(algorithms=list(_JWE_HEADER.values()))
_CLAIMS = jwt.JWTClaimsRegistry(exp={"essential": True})


def session_owner(credentials: Credentials) -> str:
    """De quem são a sessão e o perfil guardados: o login e, se escolhido, o vínculo.

    Assim uma resposta atrasada do vínculo anterior nunca é aproveitada pelo novo.
    """
    if credentials.link is None:
        return credentials.registration
    return f"{credentials.registration}#{credentials.link}"


def set_access_cookie(
    response: Response, session_token: str, registration: str
) -> None:
    """`registration` é o login que abriu a sessão, não a do perfil."""
    _set_cookie(
        response,
        ACCESS_COOKIE_NAME,
        {"session_token": session_token, "registration": registration},
        settings.access_token_expire_minutes,
    )


def read_access_cookie(request: Request, registration: str) -> str | None:
    """Token da sessão, só se ela foi aberta pelo mesmo login do refresh_token."""
    payload = _read_cookie(request, ACCESS_COOKIE_NAME)
    if not payload or payload.get("registration") != registration:
        return None
    return payload.get("session_token")


def set_refresh_cookie(
    response: Response,
    credentials: Credentials,
    *,
    expires_at: int | None = None,
    switchable: bool = False,
) -> None:
    _set_cookie(
        response,
        REFRESH_COOKIE_NAME,
        {
            "registration": credentials.registration,
            "password": credentials.password.get_secret_value(),
            # vínculo escolhido: só no navegador, para o relogin abrir o mesmo
            "link": credentials.link,
            # há outro vínculo para trocar: decide se o app mostra o botão
            "switchable": switchable,
            "session_version": 2,
        },
        settings.refresh_token_expire_minutes,
        expires_at=expires_at,
    )


def read_refresh_cookie(request: Request) -> Credentials | None:
    payload = _read_cookie(request, REFRESH_COOKIE_NAME)
    valid = payload is not None and payload.get("session_version") == 2
    if valid:
        valid = (
            payload["exp"]
            <= int(datetime.now(UTC).timestamp())
            + settings.refresh_token_expire_minutes * 60
            + 5
        )
    try:
        if valid:
            return Credentials.model_validate(payload)
    except ValidationError:
        pass
    if any(
        name in request.cookies
        for name in (ACCESS_COOKIE_NAME, REFRESH_COOKIE_NAME, PROFILE_COOKIE_NAME)
    ):
        request.state.clear_academic_cookies = True
    return None


def link_switchable(request: Request) -> bool:
    payload = _read_cookie(request, REFRESH_COOKIE_NAME)
    return bool(payload and payload.get("switchable"))


def set_link_cookie(response: Response, login: str, link: str, days: int) -> None:
    _set_cookie(
        response,
        LINK_COOKIE_NAME,
        {"registration": login, "link": link},
        days * 24 * 60,
    )


def read_link_cookie(request: Request, login: str) -> str | None:
    """O vínculo lembrado neste aparelho, só se for do mesmo login."""
    payload = _read_cookie(request, LINK_COOKIE_NAME)
    if not payload or payload.get("registration") != login:
        return None
    return payload.get("link")


def refresh_deadline(request: Request) -> int | None:
    payload = _read_cookie(request, REFRESH_COOKIE_NAME)
    return payload["exp"] if payload else None


def set_profile_cookie(
    response: Response, profile: UserProfile, login: str, synced_at: datetime
) -> None:
    """`login` é a matrícula do refresh_token, que pode ser a antiga do perfil."""
    payload = {
        "login": login,
        "synced_at": int(synced_at.timestamp()),
        "profile": profile.model_dump(mode="json"),
    }
    # Bio longa não cabe no cookie: o resto do perfil vale mais.
    if len(encrypt_cookie(PROFILE_COOKIE_NAME, {**payload, "exp": 0})) > _COOKIE_LIMIT:
        payload["profile"]["bio"] = None
    _set_cookie(
        response, PROFILE_COOKIE_NAME, payload, settings.refresh_token_expire_minutes
    )


def read_profile_cookie(
    request: Request, login: str
) -> tuple[UserProfile, datetime] | None:
    """O perfil salvo no navegador e quando veio do SIGAA, só se for do mesmo login."""
    payload = _read_cookie(request, PROFILE_COOKIE_NAME)
    if not payload or payload.get("login") != login:
        return None
    try:
        profile = UserProfile.model_validate(payload["profile"])
        synced_at = datetime.fromtimestamp(int(payload["synced_at"]), UTC)
    except KeyError, TypeError, ValueError, ValidationError:
        return None
    return profile, synced_at


def clear_cookies(response: Response) -> None:
    for name in (ACCESS_COOKIE_NAME, REFRESH_COOKIE_NAME, PROFILE_COOKIE_NAME):
        # O que a mesma resposta já tinha gravado nem chega a sair do servidor.
        _drop_cookie(response, name)
        response.delete_cookie(name)


def encrypt_cookie(name: str, claims: dict) -> str:
    if not isinstance(claims.get("exp"), int):
        raise TypeError("claims precisam de um `exp` inteiro")
    return jwt.encode(_JWE_HEADER, claims, _key(name), registry=_JWE_REGISTRY)


def decrypt_cookie(name: str, token: str) -> dict | None:
    """Claims do cookie, ou `None` se ele não foi cifrado por nós ou expirou."""
    try:
        claims = jwt.decode(token, _key(name), registry=_JWE_REGISTRY).claims
        _CLAIMS.validate(claims)
    except JoseError, ValueError, TypeError:
        return None
    return claims


def _key(name: str) -> OctKey:
    return OctKey.import_key(derive_key(f"followw:cookie:{name}"))


def derive_key(info: str) -> bytes:
    """Chave de 256 bits derivada do `jwt_secret_key`, uma para cada `info`."""
    return _hkdf(settings.jwt_secret_key, info)


@cache
def _hkdf(secret: str, info: str) -> bytes:
    return HKDF(
        algorithm=hashes.SHA256(), length=32, salt=None, info=info.encode()
    ).derive(secret.encode())


def _drop_cookie(response: Response, name: str) -> None:
    prefix = f"{name}=".encode("latin-1")
    response.raw_headers[:] = [
        (key, value)
        for key, value in response.raw_headers
        if not (key == b"set-cookie" and value.startswith(prefix))
    ]


def _set_cookie(
    response: Response,
    name: str,
    payload: dict,
    expire_minutes: int,
    *,
    expires_at: int | None = None,
) -> None:
    expires = datetime.now(UTC) + timedelta(minutes=expire_minutes)
    if expires_at is not None:
        expires = min(expires, datetime.fromtimestamp(expires_at, UTC))
    token = encrypt_cookie(name, {**payload, "exp": int(expires.timestamp())})
    # Gravar de novo na mesma resposta substitui o cookie em vez de repeti-lo.
    _drop_cookie(response, name)
    response.set_cookie(
        key=name,
        value=token,
        httponly=True,
        # Em desenvolvimento a API roda em HTTP puro, e o navegador descarta
        # cookies `Secure`.
        secure=settings.environment == "production",
        samesite="lax",
        max_age=max(
            0,
            min(
                expire_minutes * 60,
                int(expires.timestamp()) - int(datetime.now(UTC).timestamp()),
            ),
        ),
    )


def _read_cookie(request: Request, name: str) -> dict | None:
    token = request.cookies.get(name)
    return decrypt_cookie(name, token) if token is not None else None
