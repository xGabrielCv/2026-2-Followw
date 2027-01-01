import json
import unicodedata

import pytest

from api import cebraspe, dpo_anuario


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


def test_pas_parameters_e_vagas_zeradas_lidos_do_catalogo(tmp_path, monkeypatch):
    payload = {
        "updated_at": "2026-12-17T00:00:00+00:00",
        "pas_parameters": [
            {
                "ciclo": "2023–2025",
                "linguagem_agrupada": True,
                "etapas": {"1": {"parte1_geral": {"media": 2.5, "desvio_padrao": 2.1}}},
            }
        ],
        "subprogramas_pas": [{"ciclo": "2023–2025"}],
        "pas_cycles": [
            {
                "ciclo": "2022–2024",
                "url": "https://cdn.cebraspe.org.br/boletim.pdf",
                "registros": [],
                "vagas_zeradas": [
                    {
                        "nome": "Ciências Biológicas",
                        "campus": "Darcy Ribeiro",
                        "turno": "Noturno",
                        "vagas_ofertadas": 20,
                        "selecionados": 0,
                        "vagas_nao_preenchidas": 20,
                    }
                ],
            }
        ],
    }
    (tmp_path / "catalog.json").write_text(json.dumps(payload), encoding="utf-8")
    monkeypatch.setenv("CEBRASPE_DATA_DIR", str(tmp_path))

    params = cebraspe.pas_parameters()
    assert params["pas_parameters"][0]["ciclo"] == "2023–2025"

    zeros = cebraspe.zero_vacancy_cycles_for_course(
        name="CIÊNCIAS BIOLÓGICAS",
        shift="Noturno",
        degree="Licenciatura",
        modality="Presencial",
        unit_code="IB",
        unit_name="INSTITUTO DE CIÊNCIAS BIOLÓGICAS",
    )
    assert len(zeros) == 1
    assert zeros[0]["vagas_ofertadas"] == 20
    assert zeros[0]["selecionados"] == 0


def test_split_layout_line_preserva_turnos_em_colunas_paralelas():
    import importlib.util
    from pathlib import Path

    script_path = Path(__file__).resolve().parents[4] / "scripts" / "sync_cebraspe.py"
    spec = importlib.util.spec_from_file_location("sync_cebraspe", script_path)
    assert spec and spec.loader
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)

    line = "Arquitetura e Urbanismo (Bacharelado) - Diurno              140,000        Serviço Social - Noturno                    25,000"
    left, right = mod._split_layout_line(line, 58)
    assert "Diurno" in left
    assert "Serviço Social" in right
    assert (
        mod._row_closed_after(["Ciências Biológicas (Licenciatura)   Diurno"], 45)
        is True
    )
    assert mod._row_closed_after(["Ciências Biológicas (Lic"], 45) is False


def test_casar_os_cursos_nao_normaliza_o_mesmo_nome_de_novo(monkeypatch):
    """Cada curso é comparado com todas as linhas de todos os boletins: 27 milhões de chamadas."""
    nomes = ["Ciência da Computação", "Gestão de Agronegócios", "Música", "Direito"]
    source = {
        "registros": [
            {
                "nome": nome,
                "campus": campus,
                "turno": "Diurno",
                "graus": ["Bacharelado"],
            }
            for nome in nomes
            for campus in ("Darcy Ribeiro", "Gama", "Ceilândia")
        ]
    }

    def casar():
        return [
            cebraspe.match_record(
                name=nome.upper(),
                shift="D",
                degree="Bacharelado",
                modality="Presencial",
                unit_code="DRG",
                unit_name="Campus Darcy Ribeiro",
                source=source,
            )
            for nome in nomes
        ]

    primeira = casar()
    assert [item and item["nome"] for item in primeira] == nomes
    calls = []
    original = unicodedata.normalize
    monkeypatch.setattr(
        dpo_anuario.unicodedata,
        "normalize",
        lambda *args: calls.append(args) or original(*args),
    )
    assert casar() == primeira
    assert calls == []
