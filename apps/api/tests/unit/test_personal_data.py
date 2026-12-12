import pytest

from api.modules.community.personal_data import has_personal_data


@pytest.mark.parametrize(
    "text",
    [
        "meu cpf é 123.456.789-09",
        "cpf 12345678909",
        "matrícula 251000000",
        "matricula 19/0012345",
        "me chama em fulano.teste@gmail.com",
        "190012345@aluno.unb.br",
        "liga (61) 99999-0000",
        "zap 61 999990000",
        "chama no 99999-0000",
    ],
)
def test_barra_o_que_identifica_alguem(text):
    assert has_personal_data("título", text)


@pytest.mark.parametrize(
    "text",
    [
        "Fale com a secretaria em saa@unb.br",
        "Edital em https://saa.unb.br/processo/123456789012",
        "A turma FGA0146 tem 60 vagas em 2026.2",
        "Processo 23106.012345/2026-11",
        "Telefone fixo da biblioteca: 3107-2676",
        None,
    ],
)
def test_nao_barra_texto_comum(text):
    assert not has_personal_data(text)
