import base64
import gc

import pytest
from cryptography.exceptions import InvalidTag
from fastapi import HTTPException, Response

from api import hardening
from api.sealed import client_key, seal, wipe


def _fresh() -> bytes:
    return bytes(bytearray(b"%PDF-1.7 matricula 251000000 " * 20))


def test_so_o_navegador_que_pediu_abre_e_o_original_e_zerado(browser):
    other, browser, original = browser(), browser(), _fresh()
    expected = bytes(bytearray(original))
    origin = Response()
    origin.set_cookie("access_token", "x")

    sealed = seal(
        original, "transcript", client_key(browser.headers["X-Document-Key"]), origin
    )

    assert browser.open(sealed.body, "transcript") == expected
    assert b"251000000" not in sealed.body and b"%PDF" not in sealed.body
    assert original == bytes(len(expected))
    assert sealed.headers["cache-control"] == "no-store, no-transform"
    assert "access_token" in sealed.headers["set-cookie"]
    with pytest.raises(InvalidTag):
        other.open(sealed.body, "transcript")
    with pytest.raises(InvalidTag):
        browser.open(sealed.body, "grades")


def test_cada_resposta_usa_chave_e_nonce_novos(browser):
    browser = browser()
    key = client_key(browser.headers["X-Document-Key"])
    first = seal(_fresh(), "grades", key, Response()).body
    second = seal(_fresh(), "grades", key, Response()).body
    assert first[:65] != second[:65] and first[65:77] != second[65:77]


def test_apaga_bytearray_e_nao_toca_nos_bytes_compartilhados():
    buffer = bytearray(b"segredo")
    wipe(buffer)
    assert buffer == bytearray(7)
    single = bytes([65])
    wipe(single)
    gc.collect()
    assert bytes([65]) == b"A"


@pytest.mark.parametrize(
    "value",
    [
        None,
        "",
        "não é base64",
        base64.b64encode(b"x" * 65).decode(),
        base64.b64encode(b"\x04" * 33).decode(),
    ],
)
def test_chave_ausente_ou_invalida_e_recusada(value):
    with pytest.raises(HTTPException) as error:
        client_key(value)
    assert error.value.status_code == 400


def test_protecao_do_processo_so_age_no_linux(monkeypatch):
    monkeypatch.setattr(hardening.sys, "platform", "win32")
    assert hardening.harden_process() is False
