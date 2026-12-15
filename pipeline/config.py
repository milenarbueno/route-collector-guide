import os
import sys
from pathlib import Path

PASTA = Path(__file__).resolve().parent


def ler_toml(caminho):
    try:
        import tomllib
    except ModuleNotFoundError:
        tomllib = None
    if tomllib is not None:
        with open(caminho, "rb") as f:
            return tomllib.load(f)
    cfg = {}
    with open(caminho, encoding="utf-8") as f:
        for linha in f:
            linha = linha.split("#", 1)[0].strip()
            if "=" not in linha:
                continue
            chave, valor = (x.strip() for x in linha.split("=", 1))
            if len(valor) >= 2 and valor[0] == valor[-1] and valor[0] in "\"'":
                cfg[chave] = valor[1:-1]
            else:
                try:
                    cfg[chave] = int(valor)
                except ValueError:
                    cfg[chave] = valor
    return cfg


def carregar():
    caminho = Path(os.environ.get("BGPLENS_CONFIG", PASTA / "config.toml"))
    cfg = ler_toml(caminho) if caminho.exists() else {}
    base = os.environ.get("BASE") or cfg.get("base")
    if not base:
        sys.exit("Defina 'base' em pipeline/config.toml (copie de config.exemplo.toml) ou na variável BASE.")
    saida = os.environ.get("SAIDA") or cfg.get("saida") or str(PASTA.parent / "site" / "public" / "dados")
    if not os.path.isabs(saida):
        saida = str((PASTA / saida).resolve())
    return {"base": base, "saida": saida, "workers": int(os.environ.get("WORKERS", cfg.get("workers", 4)))}
