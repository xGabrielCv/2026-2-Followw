import pytest

from api.modules.community.personal_data import (
    FORMATS,
    PersonalDataRules,
    find_personal_data,
)

TUDO = PersonalDataRules()


@pytest.mark.parametrize(
    "text,kind",
    [
        ("meu cpf é 123.456.789-09", "cpf"),
        ("cpf 12345678909", "cpf"),
        ("123 456 789 09", "cpf"),
        ("123-456-789-09", "cpf"),
        ("123.456.789/09", "cpf"),
        ("1 2 3 4 5 6 7 8 9 0 9", "cpf"),
        ("123\u200b.456.789\u201309", "cpf"),
        ("１２３.４５６.７８９-０９", "cpf"),
        ("CPF: 111 222 333 44", "cpf"),
        ("matrícula 251000000", "registration"),
        ("sou 190012345", "registration"),
        ("19/0012345", "registration"),
        ("19 0012345", "registration"),
        ("19.0012345", "registration"),
        ("19-0012345", "registration"),
        ("09/12345", "registration"),
        ("minha matricula: 19.001.23-45", "registration"),
        ("fulano.teste@gmail.com", "email"),
        ("fulano@empresa.com.br", "email"),
        ("190012345@aluno.unb.br", "email"),
        ("a190012345@unb.br", "email"),
        ("fulano @ gmail . com", "email"),
        ("fulano arroba gmail ponto com", "email"),
        ("fulano [at] outlook [dot] com", "email"),
        ("fulano(arroba)uol.com.br", "email"),
        ("liga (61) 99999-0000", "phone"),
        ("zap +55 61 9 9999-0000", "phone"),
        ("chama no 99999-0000", "phone"),
        ("https://wa.me/5561999990000", "phone"),
    ],
)
def test_barra_o_que_identifica_alguem(text, kind):
    assert kind in find_personal_data(TUDO, "título", text).types


@pytest.mark.parametrize(
    "text",
    [
        "Fale com a secretaria em saa@unb.br",
        "Edital em https://saa.unb.br/processo/123456789012",
        "A turma FGA0146 tem 60 vagas em 2026.2",
        "Processo 23106.012345/2026-11",
        "Telefone fixo da biblioteca: 3107-2676",
        "A matrícula 2026.2 vai até 12/12/2026",
        "Segue o perfil @fgaunb. Abraço",
        "Nos vemos arroba da porta, ponto final",
        "Deu 3,14159 na questão 2 da prova 1",
        None,
    ],
)
def test_nao_barra_texto_comum(text):
    assert find_personal_data(TUDO, text).types == []


def tipos(rules, text):
    return find_personal_data(rules, text).types


def test_cada_tipo_pode_ser_desligado():
    text = "cpf 123.456.789-09, matrícula 251000000, a@gmail.com, (61) 99999-0000"
    assert tipos(TUDO, text) == ["cpf", "registration", "email", "phone"]
    assert tipos(PersonalDataRules(enabled=False), text) == []
    for campo in ["cpf", "registration", "email", "phone"]:
        assert campo not in tipos(PersonalDataRules(**{campo: False}), text)


def test_cada_grafia_tem_a_propria_chave():
    for code in FORMATS:
        assert PersonalDataRules().active(code) is (code != "phone_landline")
    sem_pontos = PersonalDataRules(formats={"cpf_formatted": False})
    assert tipos(sem_pontos, "123.456.789-09") == []
    assert tipos(sem_pontos, "12345678909") == ["cpf"]
    assert tipos(sem_pontos, "123 456 789 09") == ["cpf"]
    sem_barra = PersonalDataRules(formats={"reg_slash": False})
    assert tipos(sem_barra, "19/0012345") == []
    assert tipos(sem_barra, "251000000") == ["registration"]


def test_excecao_libera_so_o_trecho_escolhido():
    rules = PersonalDataRules(exceptions=["19/0012345"])
    assert tipos(rules, "edital 19/0012345") == []
    assert tipos(rules, "edital 19/0012345 e 19/0099999") == ["registration"]


def test_o_desenho_nunca_leva_o_dado():
    found = find_personal_data(TUDO, "cpf 123.456.789-09 e fulano@gmail.com")
    assert not any(char.isdigit() for shape in found.shapes for char in shape)
    assert "fulano" not in " ".join(found.shapes)


def test_fixo_e_email_oficial_seguem_a_escolha_do_painel():
    assert tipos(PersonalDataRules(landline=True), "3107-2676") == ["phone"]
    assert tipos(PersonalDataRules(allow_unb_email=False), "saa@unb.br") == ["email"]


def test_cpf_solto_ignora_telefone_e_arquivos_respeitam_file_formats():
    sem_fone = PersonalDataRules(phone=False)
    assert tipos(sem_fone, "Contato 61999990000 na lista") == []
    assert tipos(sem_fone, "CPF 12345678909 na lista") == ["cpf"]

    apenas_fone = PersonalDataRules(cpf=False, registration=False, email=False)
    assert tipos(apenas_fone, "Entre em https://t.me/+5561999990000") == ["phone"]

    regras_arquivo = PersonalDataRules(file_formats=["cpf_formatted"]).for_files()
    assert tipos(regras_arquivo, "CPF 123.456.789-09 e Matrícula: 19/0012345") == [
        "cpf"
    ]
