"""A implantação de produção sai com a memória fechada e o acesso de fora do Brasil barrado."""

from pathlib import Path

import yaml

RAIZ = Path(__file__).resolve().parents[4]


def _compose() -> dict:
    texto = (RAIZ / "deploy/compose.production.yml").read_text(encoding="utf-8")
    return yaml.safe_load(texto)


def test_quem_trata_dado_do_aluno_nao_leva_memoria_para_o_disco() -> None:
    servicos = _compose()["services"]
    for nome in ("api", "web", "proxy"):
        servico = servicos[nome]
        assert servico["memswap_limit"] == servico["mem_limit"], nome
        assert servico["ulimits"]["core"] == 0, nome
        assert servico["cap_drop"] == ["ALL"], nome


def test_api_aceita_pico_de_milhares_de_conexoes() -> None:
    api = _compose()["services"]["api"]
    assert api["sysctls"]["net.core.somaxconn"] == 8192
    assert api["ulimits"]["nofile"] == 65536
    imagem = (RAIZ / "deploy/Dockerfile.api").read_text(encoding="utf-8")
    assert "--backlog 8192" in imagem


def test_vps_sobe_com_o_kernel_travado() -> None:
    preparo = (RAIZ / "deploy/bootstrap-vps.sh").read_text(encoding="utf-8")
    assert "lockdown=confidentiality" in preparo
    assert "update-grub" in preparo


def test_vps_nao_permite_ler_a_memoria_de_outro_processo() -> None:
    script = (RAIZ / "deploy/bootstrap-vps.sh").read_text(encoding="utf-8")
    assert "kernel.yama.ptrace_scope = 3" in script


def test_producao_barra_fora_do_brasil_por_padrao() -> None:
    ambiente = _compose()["services"]["api"]["environment"]
    assert ambiente["BRAZIL_ONLY"] == "${BRAZIL_ONLY:-true}"


def test_restricao_por_ip_do_painel_vem_antes_das_rotas() -> None:
    caddy = (RAIZ / "deploy/caddy/followw.caddy").read_text(encoding="utf-8")
    linhas = [linha.strip() for linha in caddy.splitlines()]
    # `respond` avulso nunca roda depois de um `handle`, e `handle_path` deixaria passar /api/api/admin.
    assert "respond @admin_blocked 404" not in linhas
    assert not any(linha.startswith("handle_path") for linha in linhas)
    assert linhas.index("handle @admin_blocked {") < linhas.index("handle /api/* {")
