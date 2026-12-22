import pytest

from sigaa_client import SigaaParseError
from sigaa_client.private.links import parse_links

_URL = "https://sigaa.unb.br/sigaa/escolhaVinculo.do?dispatch=escolher&vinculo="


def _linha(numero: int, cells: list[str], classe: str = "linhaPar") -> str:
    celulas = "".join(
        f'<td><a href="{_URL}{numero}">{texto}</a></td>' for texto in cells
    )
    return f'<tr class="{classe}"><td><a href="{_URL}{numero}"><img/></a></td>{celulas}</tr>'


def _tabela(caption: str, linhas: str) -> str:
    return f'<table class="listagem table tabela-selecao-vinculo"><caption>{caption}</caption>{linhas}</table>'


def test_le_os_vinculos_ativos_e_inativos():
    html = _tabela(
        "Ativos", _linha(2, ["Discente", "200000001", "Curso: CURSO A"])
    ) + _tabela(
        "Inativos",
        _linha(1, ["Discente", "200000002", "Curso: CURSO B"], "linhaPar inativo"),
    )
    ativo, inativo = parse_links(html)
    assert (ativo.id, ativo.kind, ativo.description, ativo.active) == (
        "200000001",
        "Discente",
        "CURSO A",
        True,
    )
    assert inativo.active is False
    assert "vinculo=1" in inativo.path
    assert "path" not in inativo.model_dump()


def test_vinculo_sem_matricula_usa_o_numero_da_tela():
    (link,) = parse_links(_tabela("Ativos", _linha(3, ["Docente", "Departamento X"])))
    assert (link.id, link.kind, link.registration) == ("3", "Docente", None)


def test_tela_sem_vinculo_reconhecido_e_erro():
    with pytest.raises(SigaaParseError):
        parse_links(_tabela("Ativos", ""))
