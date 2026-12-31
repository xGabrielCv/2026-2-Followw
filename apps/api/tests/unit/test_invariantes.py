"""Contrato das regras inegociáveis (docs-interno/docs/projeto/regras-inegociaveis.md)."""

import re
import subprocess
from pathlib import Path

import pytest
from fastapi.routing import APIRoute

from api.modules.admin.auth import require_admin
from api.modules.admin.router import api as admin_api

RAIZ = Path(__file__).resolve().parents[4]
PROIBIDAS_NO_PAINEL = re.compile(
    r"sql|terminal|shell|exec|console|eval|restart|reiniciar|download-file",
    re.IGNORECASE,
)


def _git(*args: str) -> str | None:
    try:
        saida = subprocess.run(
            ["git", *args], cwd=RAIZ, capture_output=True, text=True, check=True
        )
    except OSError, subprocess.CalledProcessError:
        return None
    return saida.stdout


def _chamadas(dependant) -> set:
    achadas = set()
    for filha in dependant.dependencies:
        achadas.add(filha.call)
        achadas |= _chamadas(filha)
    return achadas


def test_r_adm_01_toda_rota_do_painel_exige_administrador_autenticado(todas_as_rotas):
    rotas = dict(todas_as_rotas(admin_api))
    assert "/seat-monitor/run" in rotas, "as rotas incluídas precisam entrar na conta"
    sem_guarda = [
        caminho
        for caminho, rota in rotas.items()
        if require_admin not in _chamadas(rota.dependant)
    ]
    assert sem_guarda == []


def test_r_adm_02_painel_nao_tem_executor_sql_terminal_nem_reinicio(todas_as_rotas):
    rotas = [caminho for caminho, _ in todas_as_rotas(admin_api)]
    assert "/seat-monitor/run" in rotas, "as rotas incluídas precisam entrar na conta"
    assert [p for p in rotas if PROIBIDAS_NO_PAINEL.search(p)] == []


def test_r_adm_02_cloudbeaver_e_excecao_isolada_com_guarda_owner():
    from api.modules.admin.database_gateway import INTERNAL, database_owner, router

    rotas = [r for r in router.routes if isinstance(r, APIRoute)]
    assert rotas
    assert all(database_owner in _chamadas(r.dependant) for r in rotas)
    assert all(not r.include_in_schema for r in rotas)
    assert INTERNAL == "http://127.0.0.1:8978"


def test_r_ano_05_limite_de_materiais_e_por_turma_e_nao_por_estudante():
    from api.community_limits import CommunityLimits
    from api.modules.materials.service import MAX_PER_SUBJECT

    assert MAX_PER_SUBJECT == 30
    campo = CommunityLimits.model_fields["materials_per_subject"]
    assert campo.default == 30
    nomes = " ".join(CommunityLimits.model_fields)
    assert not re.search(r"student|aluno|author|user|per_person", nomes, re.IGNORECASE)


def test_r_git_03_commits_novos_nao_levam_coautoria_de_ia():
    mensagens = _git("log", "origin/main..HEAD", "--format=%B")
    if mensagens is None:
        pytest.skip("sem origin/main para comparar")
    assert not re.search(
        r"co-authored-by:.*(claude|anthropic|codex|openai|copilot)|generated with",
        mensagens,
        re.IGNORECASE,
    )


def test_r_git_04_nada_privado_esta_versionado():
    arquivos = _git("ls-files")
    if arquivos is None:
        pytest.skip("sem git")
    privados = [
        f
        for f in arquivos.splitlines()
        if re.match(
            r"(docs-interno/|\.local/|docs/HANDOFF|\.claude/|.*\.env$|.*\.(bak|dump|sql|gpg|pem|key)$)",
            f,
        )
        and not f.endswith(".example")
    ]
    assert privados == []


def test_r_inf_03_env_exemplo_nao_tem_segredo_real():
    exemplo = (RAIZ / "apps/api/.env.example").read_text(encoding="utf-8")
    for linha in exemplo.splitlines():
        if re.match(r"\s*#", linha) or "=" not in linha:
            continue
        nome, valor = linha.split("=", 1)
        if re.search(r"PASSWORD|SECRET|KEY|TOKEN", nome, re.IGNORECASE):
            assert valor.strip() in {"", "''", '""'} or valor.strip().startswith("<"), (
                nome
            )


def test_regras_canonicas_estao_no_mkdocs_e_nos_arquivos_de_agentes():
    regras = RAIZ / "docs-interno/docs/projeto/regras-inegociaveis.md"
    if not regras.exists():
        pytest.skip("documentação privada ausente neste checkout")
    nav = (RAIZ / "docs-interno/mkdocs.yml").read_text(encoding="utf-8")
    assert "projeto/regras-inegociaveis.md" in nav
    texto = regras.read_text(encoding="utf-8")
    ids = set(re.findall(r"R-[A-Z]{3}-\d{2}", texto))
    assert len(ids) >= 40
    for agente in ("AGENTS.md", "CLAUDE.md"):
        arquivo = RAIZ / agente
        if arquivo.exists():
            assert "regras-inegociaveis" in arquivo.read_text(encoding="utf-8"), agente


def test_todo_cartao_da_aba_mais_esta_registrado_no_painel_admin():
    """Garante que qualquer cartão adicionado à aba Mais possa ser ocultado no /api/admin."""
    from api.flags import MENU

    mais = (RAIZ / "apps/web/src/routes/_app/mais.tsx").read_text(encoding="utf-8")
    chaves_mais = set(re.findall(r"show\(['\"]([a-z0-9_]+)['\"]\)", mais))
    assert chaves_mais
    faltando = chaves_mais - set(MENU)
    assert faltando == set(), (
        f"Chaves em mais.tsx ausentes de api.flags.MENU: {faltando}"
    )


# R-DOC-01: a documentação pública é lida por qualquer pessoa.
_PROIBIDO_NA_DOC_PUBLICA = re.compile(
    r"\b(claude|anthropic|codex|openai|chatgpt|copilot|gemini|llm|inteligência artificial)\b"
    r"|docs-interno|handoff|regras-inegociaveis|agents\.md|\.local/|\bR-[A-Z]{3}-\d{2}\b"
    r"|honeypot|armadilha|rate.?limit|limite de requisi|\bhmac\b|cloudflare|túnel|\bvps\b|caddy|docker"
    r"|admin_allowed|data_encryption|jwt_|followw_app|row.level|\brls\b|mfa|totp"
    r"|\bntfy\b|\bdeploy\b"
    r"|BEGIN [A-Z ]*KEY|api[_-]?key|\bsecret|password_hash|\btoken\b",
    re.IGNORECASE,
)
_IPV4 = re.compile(r"\b(?:\d{1,3}\.){3}\d{1,3}\b")
_EMAIL = re.compile(r"[\w.+-]+@[\w-]+\.[\w.-]+")


def test_r_doc_01_documentacao_publica_so_tem_o_que_qualquer_pessoa_pode_ler():
    pasta = RAIZ / "documentacao"
    if not pasta.exists():
        pytest.skip("sem documentação pública neste checkout")
    arquivos = [*pasta.glob("conteudo/**/*.md"), pasta / "mkdocs.yml"]
    assert len(arquivos) > 10
    achados = []
    for arquivo in arquivos:
        for numero, linha in enumerate(
            arquivo.read_text(encoding="utf-8").splitlines(), 1
        ):
            for padrao in (_PROIBIDO_NA_DOC_PUBLICA, _IPV4, _EMAIL):
                if achado := padrao.search(linha):
                    achados.append(f"{arquivo.name}:{numero}: {achado.group(0)}")
    assert achados == []


def test_r_doc_01_a_pagina_publicada_so_sai_da_pasta_da_documentacao_publica():
    mkdocs = RAIZ / "documentacao/mkdocs.yml"
    if not mkdocs.exists():
        pytest.skip("sem documentação pública neste checkout")
    assert "docs_dir: conteudo" in mkdocs.read_text(encoding="utf-8")


def test_r_adm_08_painel_segue_padrao_e_tem_ajuda() -> None:
    """R-ADM-08: cada página do menu tem título, ajuda, busca e cabeçalho padrão."""
    import re
    from pathlib import Path

    pasta = Path(__file__).resolve().parents[2] / "api" / "modules" / "admin"
    html = (pasta / "dashboard.html").read_text(encoding="utf-8")
    ui = (pasta / "dashboard-ui.js").read_text(encoding="utf-8")
    ajuda = (pasta / "dashboard-help.js").read_text(encoding="utf-8")
    views = re.findall(r'data-view="(\w+)"', html)
    assert "search" in views
    for view in views:
        assert re.search(rf"\b{view}: '", ui), f"página sem título: {view}"
    for titulo in re.findall(
        r"\b\w+: '([^']+)'", ui.split("const PAGES = {")[1].split("};")[0]
    ):
        assert f"'{titulo}':" in ajuda, f"página sem ajuda: {titulo}"
    for novo in (
        "dashboard-whats-new.js",
        "dashboard-update-popups.js",
        "dashboard-search.js",
    ):
        assert "pageHeader(" in (pasta / novo).read_text(encoding="utf-8"), novo


def test_r_adm_08_a_busca_do_painel_leva_cada_opcao_para_a_sua_pagina() -> None:
    """A ajuda é separada por página: é dela que a busca tira para onde ir."""
    import re

    pasta = RAIZ / "apps/api/api/modules/admin"
    ajuda = (pasta / "dashboard-help.js").read_text(encoding="utf-8")
    html = (pasta / "dashboard.html").read_text(encoding="utf-8")
    bloco = ajuda.split("export const HELP_BY_PAGE = {")[1].split("\n};")[0]
    paginas = dict(re.findall(r"\n    (\w+): \{\n(.*?)\n    \},", bloco, re.DOTALL))
    menu = set(re.findall(r'data-view="(\w+)"', html))
    assert set(paginas) - {"comum"} == menu, "página do menu sem ajuda, ou ajuda órfã"
    for pagina, itens in paginas.items():
        nomes = re.findall(r"^        '((?:[^'\\]|\\.)+)': ", itens, re.MULTILINE)
        assert len(nomes) == len(itens.splitlines()), f"linha fora do padrão: {pagina}"
        repetidos = {nome for nome in nomes if nomes.count(nome) > 1}
        assert not repetidos, f"{pagina}: {repetidos}"


def test_r_adm_08_toda_funcao_do_app_tem_nome_e_explicacao_no_painel() -> None:
    import re

    from api.flags import FLAGS

    ajuda = (RAIZ / "apps/api/api/modules/admin" / "dashboard-help.js").read_text(
        "utf-8"
    )
    funcoes = ajuda.split("export const FLAG_INFO = {")[1].split("\n};")[0]
    nomes = set(
        re.findall(r'^\s+(\w+):\["[^"]{3,}", ?"[^"]{3,}"\]', funcoes, re.MULTILINE)
    )
    # estas têm página própria no menu (Wrapped, Recap mensal e Vínculos)
    com_pagina = {"recap", "multiple_links", "test_account"}
    assert nomes == {
        chave
        for chave in FLAGS
        if not chave.startswith("wrapped") and chave not in com_pagina
    }


def test_toda_ajuda_do_painel_fala_de_uma_opcao_que_existe():
    """A busca do painel lista estas ajudas: opção que saiu da tela vira um resultado sem destino."""
    painel = RAIZ / "apps/api/api/modules/admin"
    ajuda = (painel / "dashboard-help.js").read_text(encoding="utf-8")
    ajuda = ajuda.split("HELP_BY_PAGE", 1)[1].split("export function helpText")[0]
    nomes = re.findall(r"^ {8}'((?:[^'\\]|\\.)+)': ", ajuda, re.MULTILINE)
    assert len(nomes) > 400
    # o nome pode estar na página ou vir da API (funções, listas de rede, tipos de conteúdo)
    fontes = "\n".join(
        arquivo.read_text(encoding="utf-8")
        for pasta, padrao in (
            (painel, "*.js"),
            (painel, "*.html"),
            (painel.parents[1], "**/*.py"),
        )
        for arquivo in pasta.glob(padrao)
        if arquivo.name != "dashboard-help.js"
    )
    orfas = [nome for nome in nomes if nome.removesuffix(" (24 h)") not in fontes]
    assert not orfas, f"Ajudas de opções que não existem mais: {orfas}"


def test_os_testes_nao_gravam_na_instalacao_de_quem_roda() -> None:
    """Um clique no painel do servidor de teste trocava o resultado dos links do app real."""
    from api import campus_transport, cebraspe, deploy_watch, link_health, runtime_mode
    from api.core.config import settings
    from loadtest.isolation import FOLDERS

    codigo = "\n".join(
        arquivo.read_text(encoding="utf-8")
        for arquivo in (RAIZ / "apps/api/api").rglob("*.py")
    )
    lidas = set(re.findall(r'environ\.get\(\s*"(\w+_DIR)"', codigo))
    assert lidas <= set(FOLDERS), f"pasta sem isolamento: {lidas - set(FOLDERS)}"
    real = RAIZ / ".local"
    for caminho in (
        Path(settings.materials_dir),
        link_health.RESULT_FILE,
        deploy_watch.RESULT_FILE,
        campus_transport.snapshot_path(),
        cebraspe.resolve_data_dir(),
        runtime_mode.runtime_dir(),
    ):
        assert not caminho.is_relative_to(real), caminho
