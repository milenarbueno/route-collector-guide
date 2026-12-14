import os
import sys
import tomllib
from pathlib import Path

PASTA = Path(__file__).resolve().parent


def carregar():
    caminho = Path(os.environ.get("BGPLENS_CONFIG", PASTA / "config.toml"))
    cfg = {}
    if caminho.exists():
        with open(caminho, "rb") as f:
            cfg = tomllib.load(f)
    base = os.environ.get("BASE") or cfg.get("base")
    if not base:
        sys.exit("Defina 'base' em pipeline/config.toml (copie de config.exemplo.toml) ou na variável BASE.")
    saida = os.environ.get("SAIDA") or cfg.get("saida") or str(PASTA.parent / "site" / "public" / "dados")
    if not os.path.isabs(saida):
        saida = str((PASTA / saida).resolve())
    return {"base": base, "saida": saida, "workers": int(os.environ.get("WORKERS", cfg.get("workers", 4)))}
