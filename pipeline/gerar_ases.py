import gzip
import os
import sys
from multiprocessing import Pool

WORKERS = int(os.environ.get("WORKERS", "8"))
VERSAO = os.environ.get("VERSAO", "filtrado")


def processar(tarefa):
    pasta, arq = tarefa
    destino = os.path.join(pasta, "ases", arq)
    if os.path.exists(destino):
        return arq, "já feito"
    ases = {"v4": set(), "v6": set()}
    with gzip.open(os.path.join(pasta, "links", arq), "rt") as f:
        for linha in f:
            partes = linha.split()
            if len(partes) == 3:
                ases[partes[0]].update((int(partes[1]), int(partes[2])))
    caminho_origens = os.path.join(pasta, "origens", arq)
    if os.path.exists(caminho_origens):
        with gzip.open(caminho_origens, "rt") as f:
            for linha in f:
                partes = linha.split()
                if len(partes) == 2:
                    ases[partes[0]].add(int(partes[1]))
    temp = destino + ".tmp"
    with gzip.open(temp, "wt") as f:
        for fam in ("v4", "v6"):
            for a in sorted(ases[fam]):
                f.write(f"{fam} {a}\n")
    os.replace(temp, destino)
    return arq, f"ok ({len(ases['v4'])} ASes IPv4, {len(ases['v6'])} IPv6)"


def main():
    base = sys.argv[1]
    projetos = sys.argv[2:] or ["ris", "routeviews", "pch"]
    tarefas = []
    for p in projetos:
        pasta = os.path.join(base, "resultados", p, "filtrado" if VERSAO == "filtrado" else "")
        os.makedirs(os.path.join(pasta, "ases"), exist_ok=True)
        for arq in sorted(os.listdir(os.path.join(pasta, "links"))):
            if arq.endswith(".txt.gz"):
                tarefas.append((pasta, arq))
    print(f"{len(tarefas)} arquivos de coletor/data, {WORKERS} ao mesmo tempo", flush=True)
    with Pool(WORKERS) as pool:
        for arq, msg in pool.imap_unordered(processar, tarefas):
            print(f"{arq}: {msg}", flush=True)
    print(f"ASes de cada coletor em resultados/<projeto>/{'filtrado/' if VERSAO == 'filtrado' else ''}ases/")


if __name__ == "__main__":
    main()
