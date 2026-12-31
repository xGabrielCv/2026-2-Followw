"""Executa os scripts da VPS num clone descartável, com docker, gpg e flock de mentira."""

import json
import os
import shutil
import subprocess
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[4]


def _bash() -> str | None:
    if os.name != "nt":
        return shutil.which("bash")
    # no Windows, o `bash` do PATH pode ser o da WSL: usa o que vem com o Git
    git = shutil.which("git")
    pastas = Path(git).parents if git else []
    return next(
        (str(p / "bin/bash.exe") for p in pastas if (p / "bin/bash.exe").exists()), None
    )


BASH = _bash()
pytestmark = pytest.mark.skipif(not BASH, reason="precisa do bash")

DOCKER = r"""#!/usr/bin/env bash
echo "$*" >> "$REGISTRO"
[[ "$1" == compose ]] || exit 0
shift; while [[ "$1" == -* ]]; do shift 2; done
cmd="$1"; shift
case "$cmd $*" in
  "build "*) [[ ! -f QUEBRA_BUILD ]] ;;
  "ps --format"*) [[ -f DOENTE ]] && echo "api unhealthy" || echo "api healthy" ;;
  *"pg_dump "*) echo "conteudo do banco" ;;
  *"pg_restore --list"*) echo "1; 0 0 TABLE DATA public x"; cat >/dev/null ;;
  *"pg_restore "*) cat >/dev/null; [[ -z "${FALHA_CARGA:-}" ]] ;;
  *"SELECT count(*) FROM pg_database WHERE datname = 'followw'"*) echo 1 ;;
  *"SELECT count(*) FROM pg_database WHERE datname = 'followw_anterior'"*) echo "${ANTERIOR:-0}" ;;
  *"tar api -C /data -cf"*) tar -cf - "$0" 2>/dev/null ;;
  *"tar api -C /data -xf"*) cat >/dev/null ;;
  "run "*migrate) [[ -z "${FALHA_MIGRATE:-}" ]] ;;
esac
"""
GPG = r"""#!/usr/bin/env bash
frase=""; saida=""; abrir=""
while [[ $# -gt 0 ]]; do case "$1" in
  --passphrase-file) frase="$(cat "$2")"; shift 2 ;;
  -o) saida="$2"; shift 2 ;;
  --decrypt) abrir="$2"; shift 2 ;;
  --pinentry-mode|--cipher-algo|--compress-algo) shift 2 ;;
  *) shift ;;
esac; done
if [[ -n "$abrir" ]]; then
  [[ "$(head -n 1 "$abrir")" == "$frase" ]] || exit 2
  tail -n +2 "$abrir"
else { echo "$frase"; cat; } > "$saida"; fi
"""


@pytest.fixture
def vps(tmp_path):
    binarios = tmp_path / "bin"
    binarios.mkdir()
    for nome, texto in {
        "docker": DOCKER,
        "gpg": GPG,
        "flock": "#!/usr/bin/env bash\n",
        "sleep": "#!/usr/bin/env bash\n",
        "systemctl": "#!/usr/bin/env bash\n",
    }.items():
        arquivo = binarios / nome
        arquivo.write_text(texto, encoding="utf-8", newline="\n")
        arquivo.chmod(0o755)
    return Vps(tmp_path)


class Vps:
    def __init__(self, base: Path) -> None:
        self.base = base
        self.origem = base / "origem"
        self.app = base / "app"
        self.registro = base / "docker.log"
        self.origem.mkdir()
        self.git(self.origem, "init", "-q", "-b", "main")
        (self.origem / "deploy").mkdir()
        for script in (ROOT / "deploy").glob("*.sh"):
            texto = script.read_text(encoding="utf-8")
            (self.origem / "deploy" / script.name).write_text(
                texto, encoding="utf-8", newline="\n"
            )
        (self.origem / ".gitignore").write_text(
            "deploy/status/\ndeploy/logs/\ndeploy/backups/\ndeploy/production.env\n"
        )
        self.commit("Primeira versão")
        self.git(base, "clone", "-q", str(self.origem), str(self.app))
        (self.app / "deploy/production.env").write_text("X=1\n")
        (base / "frase.txt").write_text("frase certa\n", newline="\n")

    @staticmethod
    def git(pasta: Path, *args: str) -> str:
        opcoes = [
            "-c",
            "user.name=Teste",
            "-c",
            "user.email=teste@exemplo.com",
            "-c",
            "core.autocrlf=false",
            "-c",
            "commit.gpgsign=false",
        ]
        return subprocess.run(
            ["git", *opcoes, *args],
            cwd=pasta,
            capture_output=True,
            text=True,
            check=True,
        ).stdout.strip()

    def commit(self, titulo: str, arquivo: str = "codigo.txt") -> str:
        destino = self.origem / arquivo
        destino.parent.mkdir(parents=True, exist_ok=True)
        destino.write_text(titulo, encoding="utf-8")
        self.git(self.origem, "add", "-A")
        self.git(self.origem, "commit", "-q", "-m", titulo)
        return self.git(self.origem, "rev-parse", "HEAD")

    def rodar(self, script: str, *args: str, entrada: str = "", **env: str):
        caminho = os.pathsep.join([str(self.base / "bin"), os.environ["PATH"]])
        ambiente = {**os.environ, "REGISTRO": self.registro.as_posix(), **env}
        # o bash do Git monta o PATH a partir do ambiente e põe /usr/bin na frente
        ambiente |= {"PATH": caminho, "PASTA_BIN": (self.base / "bin").as_posix()}
        comando = 'PATH="$(cd "$PASTA_BIN" && pwd):$PATH"; exec bash "$0" "$@"'
        # em bytes: no modo texto o Windows mandaria "\r\n" para o `read` do script
        saida = subprocess.run(
            [BASH, "-c", comando, script, *args],
            cwd=self.app,
            env=ambiente,
            input=entrada.encode(),
            capture_output=True,
            check=False,
        )
        saida.stdout = saida.stdout.decode(errors="replace")
        saida.stderr = saida.stderr.decode(errors="replace")
        return saida

    @property
    def chamadas(self) -> str:
        return (
            self.registro.read_text(encoding="utf-8") if self.registro.exists() else ""
        )

    @property
    def no_ar(self) -> str:
        return self.git(self.app, "rev-parse", "HEAD")

    def estado(self, nome: str) -> str:
        arquivo = self.app / "deploy/status" / nome
        return arquivo.read_text(encoding="utf-8").strip() if arquivo.exists() else ""


def test_publica_e_volta_ao_commit_anterior(vps):
    primeiro = vps.no_ar
    segundo = vps.commit("Segunda versão")
    saida = vps.rodar("deploy/update.sh")
    assert saida.returncode == 0, saida.stdout + saida.stderr
    assert vps.no_ar == vps.estado("running-commit") == segundo
    assert json.loads(vps.estado("last-deploy.json"))["state"] == "sucesso"

    # publicar de novo sem nada novo não pode apagar o caminho de volta
    assert vps.rodar("deploy/update.sh").returncode == 0
    assert vps.estado("previous-commit") == primeiro

    volta = vps.rodar("deploy/rollback.sh", entrada="VOLTAR\n")
    assert volta.returncode == 0, volta.stdout + volta.stderr
    assert vps.no_ar == vps.estado("running-commit") == primeiro


def test_publicacao_que_falha_volta_sozinha_e_guarda_o_caminho_de_volta(vps):
    primeiro = vps.no_ar
    segundo = vps.commit("Segunda versão")
    assert vps.rodar("deploy/update.sh").returncode == 0
    terceiro = vps.commit("Versão quebrada", "QUEBRA_BUILD")
    saida = vps.rodar("deploy/update.sh")
    assert saida.returncode == 1
    assert vps.no_ar == segundo
    assert vps.estado("failed-commit") == terceiro
    assert vps.estado("previous-commit") == primeiro
    assert json.loads(vps.estado("last-deploy.json"))["state"] == "voltou"
    # o agendamento não repete o commit que falhou
    antes = vps.chamadas
    assert vps.rodar("deploy/update.sh", "--if-changed").returncode == 0
    assert vps.chamadas == antes


def test_conferencia_avisa_quando_mexe_no_banco_e_nao_muda_nada(vps):
    antes = vps.no_ar
    vps.commit("Só a tela", "apps/web/src/tela.tsx")
    sem_banco = vps.rodar("deploy/update.sh", "--check")
    assert "ATENÇÃO" not in sem_banco.stdout
    vps.commit("Coluna nova", "apps/api/api/modules/support/models.py")
    com_banco = vps.rodar("deploy/update.sh", "--check")
    assert "mexe no esquema do banco" in com_banco.stdout
    assert vps.no_ar == antes and not vps.chamadas


def _backup(vps, **env):
    frase = (vps.base / "frase.txt").as_posix()
    saida = vps.rodar("deploy/backup.sh", BACKUP_PASSPHRASE_FILE=frase, **env)
    pasta = vps.app / "deploy/backups"
    return saida, sorted(p.name for p in pasta.iterdir()) if pasta.exists() else []


def test_backup_e_restauracao_pelo_comando_do_guia(vps):
    saida, arquivos = _backup(vps)
    assert saida.returncode == 0, saida.stderr
    assert [nome.split("-")[0] for nome in arquivos] == [
        "SHA256SUMS",
        "followw",
        "materials",
    ]
    vps.registro.unlink()
    restauro = vps.rodar(
        "deploy/restore.sh",
        f"deploy/backups/{arquivos[1]}",
        f"deploy/backups/{arquivos[2]}",
        entrada="RESTAURAR\n",
        BACKUP_PASSPHRASE_FILE=(vps.base / "frase.txt").as_posix(),
    )
    assert restauro.returncode == 0, restauro.stdout + restauro.stderr
    passos = [
        "CREATE DATABASE followw_novo",
        "CREATE ROLE followw_app",
        "pg_restore -U postgres -d followw_novo",
        "stop api web",
        "-xf -",
        "ALTER DATABASE followw RENAME TO followw_anterior",
        "ALTER DATABASE followw_novo RENAME TO followw",
        "--rm migrate",
        "up -d api web",
        "DROP DATABASE IF EXISTS followw_anterior",
    ]
    posicoes = [vps.chamadas.index(passo) for passo in passos]
    assert posicoes == sorted(posicoes)


def test_restauracao_que_nao_abre_nao_toca_no_banco(vps):
    _, arquivos = _backup(vps)
    vps.registro.unlink()
    errada = vps.base / "errada.txt"
    errada.write_text("outra frase\n", newline="\n")
    certa = (vps.base / "frase.txt").as_posix()
    for arquivo, frase in [
        ("deploy/backups/nada.dump.gpg", certa),
        (f"deploy/backups/{arquivos[1]}", errada.as_posix()),
    ]:
        saida = vps.rodar(
            "deploy/restore.sh",
            arquivo,
            entrada="RESTAURAR\n",
            BACKUP_PASSPHRASE_FILE=frase,
        )
        assert saida.returncode == 1 and "nada foi alterado" in saida.stderr
        assert not vps.chamadas


def test_restauracao_que_falha_no_meio_guarda_o_banco_bom(vps):
    _, arquivos = _backup(vps)
    comando = ("deploy/restore.sh", f"deploy/backups/{arquivos[1]}")
    comum = {
        "entrada": "RESTAURAR\n",
        "BACKUP_PASSPHRASE_FILE": (vps.base / "frase.txt").as_posix(),
    }
    vps.registro.unlink()
    carga = vps.rodar(*comando, FALHA_CARGA="1", **comum)
    assert carga.returncode != 0 and "intacto" in carga.stderr
    assert "stop api web" not in vps.chamadas and "RENAME" not in vps.chamadas

    vps.registro.unlink()
    subida = vps.rodar(*comando, FALHA_MIGRATE="1", **comum)
    assert subida.returncode != 0 and "followw_anterior" in subida.stderr
    assert "DROP DATABASE IF EXISTS followw_anterior" not in vps.chamadas

    # nova tentativa: o que sai é o banco da tentativa que falhou, nunca o guardado
    vps.registro.unlink()
    assert vps.rodar(*comando, ANTERIOR="1", **comum).returncode == 0
    assert "RENAME TO followw_anterior" not in vps.chamadas
    assert "DROP DATABASE followw WITH (FORCE)" in vps.chamadas


def test_agendamento_recusa_opcao_invalida_antes_de_gravar(vps):
    unidades = vps.base / "systemd"
    unidades.mkdir()
    script = vps.app / "deploy/schedule.sh"
    texto = script.read_text(encoding="utf-8")
    assert "/etc/systemd/system/" in texto and "$EUID -eq 0" in texto
    script.write_text(
        texto.replace("/etc/systemd/system", unidades.as_posix()).replace(
            "$EUID -eq 0", "0 -eq 0"
        ),
        encoding="utf-8",
        newline="\n",
    )
    ruim = vps.rodar(
        "deploy/schedule.sh", "daily", "03:00", BACKUP_PASSPHRASE_FILE="/tmp/a\\b.txt"
    )
    assert ruim.returncode == 2 and "BACKUP_PASSPHRASE_FILE" in ruim.stderr
    assert not list(unidades.iterdir())

    bom = vps.rodar(
        "deploy/schedule.sh", "daily", "03:00", BACKUP_PASSPHRASE_FILE="/root/frase.txt"
    )
    assert bom.returncode == 0, bom.stderr
    servico = (unidades / "followw-deploy.service").read_text(encoding="utf-8")
    assert 'Environment="BACKUP_PASSPHRASE_FILE=/root/frase.txt"' in servico
    relogio = (unidades / "followw-deploy.timer").read_text(encoding="utf-8")
    assert "OnCalendar=*-*-* 03:00:00 America/Sao_Paulo" in relogio
    assert json.loads(vps.estado("schedule.json"))["at"] == "03:00"
