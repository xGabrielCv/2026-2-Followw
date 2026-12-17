import json

import pytest

from api import cebraspe


def test_url_oficial_aceita_somente_https_do_cebraspe_ou_da_unb():
    assert cebraspe.validate_official_url("https://cdn.cebraspe.org.br/x.pdf")
    assert cebraspe.validate_official_url("https://www.unb.br/edital")
    for ruim in (
        "http://cebraspe.org.br/x.pdf",
        "https://exemplo.com/x.pdf",
        "https://user:senha@cebraspe.org.br/x.pdf",
        "https://cebraspe.org.br.malicioso.com/x.pdf",
    ):
        with pytest.raises(ValueError):
            cebraspe.validate_official_url(ruim)


def test_sem_catalogo_local_o_leitor_devolve_vazio_e_versao_none(tmp_path):
    assert cebraspe.load_catalog() == {}
    assert cebraspe.snapshot_version() == "none"


def test_catalogo_local_muda_a_versao_do_snapshot(tmp_path, monkeypatch):
    monkeypatch.setenv("CEBRASPE_DATA_DIR", str(tmp_path))
    assert cebraspe.snapshot_version() == "none"
    (tmp_path / "catalog.json").write_text(
        json.dumps({"records": []}), encoding="utf-8"
    )
    assert cebraspe.snapshot_version() != "none"
    assert cebraspe.load_catalog() == {"records": []}
