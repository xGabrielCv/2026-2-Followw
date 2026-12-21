import pytest

from api.modules.community.spam import (
    SpamRejected,
    SpamRules,
    analyze,
    repeated,
    reset_memory,
    screen,
)


def test_texto_normal_e_link_de_grupo_conhecido_nao_pontuam():
    rules = SpamRules()
    assert analyze(rules, "Alguém sabe o prazo da matrícula?").score == 0
    assert analyze(rules, "Grupo da turma https://chat.whatsapp.com/abc123").score == 0


def test_golpe_com_encurtador_e_propaganda_pontua_alto_e_explica():
    verdict = analyze(
        SpamRules(),
        "GANHE DINHEIRO agora, clique aqui http://bit.ly/x e http://a.xyz/b e http://c.top/d",
    )
    assert verdict.level == "alto" and len(verdict.reasons) >= 3


def test_dominio_bloqueado_vale_100_mesmo_em_subdominio():
    rules = SpamRules(blocked_domains=["golpe.com"])
    verdict = analyze(rules, "veja https://loja.golpe.com/oferta")
    assert verdict.blocked and verdict.score == 100


def test_acentos_e_caracteres_invisiveis_nao_enganam():
    assert analyze(SpamRules(), "Renda extra garantida").score >= 20
    assert any(
        "invisíveis" in r for r in analyze(SpamRules(), "oi\u200bpessoal").reasons
    )


def test_repeticao_de_texto_identico_conta_so_em_memoria():
    reset_memory()
    contagens = [repeated("Compre agora a melhor oferta do mês") for _ in range(4)]
    assert contagens == [1, 2, 3, 4]
    assert repeated("oi") == 1
    reset_memory()


def test_arquivo_perigoso_e_disfarcado_pontua_e_a_lista_e_configuravel():
    assert analyze(SpamRules(), "boleto.pdf.exe").score >= 60
    assert analyze(SpamRules(), "boleto.exe.pdf").score >= 60
    assert analyze(SpamRules(), "https://site.org/baixe/a.exe").score >= 60
    assert analyze(SpamRules(), "resumo.pdf").score == 0
    assert analyze(SpamRules(blocked_extensions=[".PDF"]), "resumo.pdf").score >= 60
    assert analyze(SpamRules(flag_file_names=False), "boleto.exe").score == 0


def test_hold_score_maior_que_block_score_e_recusado():
    from pydantic import ValidationError

    with pytest.raises(ValidationError):
        SpamRules(hold_score=95, block_score=80)


def test_total_de_links_e_subdominio_de_encurtador_sao_contados():
    rules = SpamRules(max_links=2)
    verdict = analyze(
        rules,
        "Veja https://exemplo.org/a https://exemplo.org/b https://exemplo.org/c",
    )
    assert any("links" in r for r in verdict.reasons)
    short = analyze(rules, "Acesse https://go.bit.ly/teste")
    assert any("encurtado" in r for r in short.reasons)


def test_citar_tecnologia_com_final_js_nao_e_arquivo_perigoso():
    texto = "Projeto com Node.js, Next.js e (Vue.js)."
    assert analyze(SpamRules(), texto).score == 0
    assert analyze(SpamRules(), "baixe index.js").score >= 60
    assert analyze(SpamRules(), "node.js.exe").score >= 60


def test_triagem_recusa_por_repeticao_so_no_modo_recusar():
    reset_memory()
    texto = "Alguém tem a lista de exercícios resolvida?"
    regras = {"duplicate_limit": 2, "hold_score": 40, "block_score": 50}
    recusa = SpamRules(mode="block", **regras)
    assert screen(recusa, texto).score == screen(recusa, texto).score == 0
    with pytest.raises(SpamRejected):
        screen(recusa, texto)
    assert screen(SpamRules(mode="hold", **regras), texto).score == 50
    reset_memory()
