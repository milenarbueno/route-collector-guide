import csv
import gzip
import heapq
import json
import os
import sys
import unicodedata
from collections import Counter
from datetime import datetime, timezone
from itertools import combinations
from multiprocessing import Pool

import numpy as np

from config import carregar

CFG = carregar()
BASE = CFG["base"]
META = os.path.join(BASE, "metadados")
RES = os.path.join(BASE, "resultados")
SAIDA = CFG["saida"]
WORKERS = int(os.environ.get("WORKERS", "6"))
LIMITE = int(os.environ.get("LIMITE", "100"))

PROJETOS = ("ris", "routeviews", "pch")
OBJETIVOS = ("links", "prefixos", "origens", "ases")
FAMILIAS = ("v4", "v6", "ambas")
CONTINENTES = ("todos", "AF", "AS", "EU", "NA", "OC", "SA")
TIPOS = ("todos", "ixp", "multihop")

_ARRAYS = {}
_TOTAL = 0


def ler_csv(caminho):
    with open(caminho, newline="") as f:
        return list(csv.DictReader(f))


def normalizar(txt):
    txt = unicodedata.normalize("NFKD", txt or "").encode("ascii", "ignore").decode().lower()
    return txt.split(",")[0].split("(")[0].strip()


def coordenadas():
    melhor = {}
    peso = {"large_airport": 3, "medium_airport": 2, "small_airport": 1}
    for r in ler_csv(os.path.join(META, "airports.csv")):
        chave = (normalizar(r["municipality"]), r["iso_country"])
        p = peso.get(r["type"], 0)
        if chave[0] and (chave not in melhor or p > melhor[chave][0]):
            melhor[chave] = (p, float(r["latitude_deg"]), float(r["longitude_deg"]))
    return {k: (v[1], v[2]) for k, v in melhor.items()}


def numero(v):
    if v in ("", None):
        return None
    try:
        f = float(v)
    except ValueError:
        return v
    return int(f) if f.is_integer() else round(f, 2)


def montar_coletores(data):
    coords = coordenadas()
    ficha = {(r["projeto"], r["coletor"]): r for r in ler_csv(os.path.join(RES, f"ficha_coletores_{data}.csv"))}
    lista = []
    for m in ler_csv(os.path.join(META, "coletores.csv")):
        f = ficha.get((m["projeto"], m["coletor"]))
        if not f:
            continue
        lat_lon = coords.get((normalizar(m["cidade"]), m["pais"]))
        item = {
            "id": len(lista),
            "projeto": m["projeto"],
            "nome": m["coletor"],
            "cidade": m["cidade"],
            "pais": m["pais"],
            "continente": m["continente"],
            "tipo": m["tipo"],
            "ixp": m["ixp"],
            "lat": lat_lon[0] if lat_lon else None,
            "lon": lat_lon[1] if lat_lon else None,
            "localizacao_conferir": m["conferir"] == "1",
        }
        for k, v in f.items():
            if k not in item and k not in ("coletor", "projeto", "cidade", "pais", "continente", "tipo", "ixp"):
                item[k] = numero(v)
        lista.append(item)
    return lista


def caminho_conjunto(projeto, objetivo, coletor, data):
    return os.path.join(RES, projeto, objetivo, f"{coletor}_{data}.txt.gz")


def ler_itens(caminho, objetivo):
    itens = {"v4": [], "v6": []}
    if not os.path.exists(caminho):
        return itens
    with gzip.open(caminho, "rt") as f:
        for linha in f:
            p = linha.split()
            if len(p) < 2 or p[0] not in itens:
                continue
            if objetivo == "links":
                if len(p) < 3:
                    continue
                itens[p[0]].append((int(p[1]) << 32) | int(p[2]))
            elif objetivo in ("origens", "ases"):
                itens[p[0]].append(int(p[1]))
            else:
                itens[p[0]].append(p[1])
    return itens


def montar_arrays(coletores, objetivo, data):
    ids = {"v4": {}, "v6": {}}
    arrays = {"v4": [], "v6": []}
    for c in coletores:
        itens = ler_itens(caminho_conjunto(c["projeto"], objetivo, c["nome"], data), objetivo)
        for fam in ("v4", "v6"):
            mapa = ids[fam]
            arr = np.fromiter((mapa.setdefault(x, len(mapa)) for x in itens[fam]), dtype=np.int32)
            arrays[fam].append(np.unique(arr))
    n4 = len(ids["v4"])
    arrays["ambas"] = [np.concatenate([a, b + n4]) for a, b in zip(arrays["v4"], arrays["v6"], strict=True)]
    totais = {"v4": n4, "v6": len(ids["v6"]), "ambas": n4 + len(ids["v6"])}
    return arrays, totais


def guloso(candidatos):
    coberto = np.zeros(_TOTAL, dtype=bool)
    heap = [(-len(_ARRAYS[i]), i) for i in candidatos if len(_ARRAYS[i])]
    heapq.heapify(heap)
    passos, acumulado = [], 0
    while heap and len(passos) < LIMITE:
        _, i = heapq.heappop(heap)
        ganho = int(np.count_nonzero(~coberto[_ARRAYS[i]]))
        if ganho == 0:
            continue
        if heap and ganho < -heap[0][0]:
            heapq.heappush(heap, (-ganho, i))
            continue
        coberto[_ARRAYS[i]] = True
        acumulado += ganho
        passos.append([i, ganho, acumulado])
    return passos


def iniciar(arrays, total):
    global _ARRAYS, _TOTAL
    _ARRAYS, _TOTAL = arrays, total


def tarefa(args):
    chave, candidatos = args
    return chave, guloso(candidatos)


def combinacoes_projetos():
    combos = []
    for n in (1, 2, 3):
        combos += ["+".join(c) for c in combinations(PROJETOS, n)]
    return combos


def filtros(coletores):
    for cont in CONTINENTES:
        for proj in combinacoes_projetos():
            aceitos = set(proj.split("+"))
            for tipo in TIPOS:
                cand = [c["id"] for c in coletores
                        if c["projeto"] in aceitos
                        and (cont == "todos" or c["continente"] == cont)
                        and (tipo == "todos" or c["tipo"] == tipo)]
                if cand:
                    yield f"{cont}|{proj}|{tipo}", cand


def resumo_projetos(coletores, arrays, totais):
    saida = {}
    for fam in FAMILIAS:
        total = totais[fam]
        if not total:
            continue
        por_proj = {}
        for p in PROJETOS:
            visto = np.zeros(total, dtype=bool)
            for c in coletores:
                if c["projeto"] == p:
                    visto[arrays[fam][c["id"]]] = True
            por_proj[p] = visto
        contagem = Counter()
        mascara = sum(por_proj[p].astype(np.int8) << k for k, p in enumerate(PROJETOS))
        for valor, n in zip(*np.unique(mascara, return_counts=True), strict=True):
            contagem[int(valor)] = int(n)
        saida[fam] = {
            "total": int(total),
            "por_projeto": {p: int(por_proj[p].sum()) for p in PROJETOS},
            "regioes": {"+".join(p for k, p in enumerate(PROJETOS) if v >> k & 1): n
                        for v, n in contagem.items() if v},
        }
    return saida


def main():
    data = sys.argv[1] if len(sys.argv) > 1 else "20261101"
    os.makedirs(os.path.join(SAIDA, "recomendacoes"), exist_ok=True)
    coletores = montar_coletores(data)
    with open(os.path.join(SAIDA, "coletores.json"), "w") as f:
        json.dump(coletores, f, ensure_ascii=False, separators=(",", ":"))
    print(f"coletores: {len(coletores)}", flush=True)

    projetos = {}
    lista_filtros = list(filtros(coletores))
    for objetivo in OBJETIVOS:
        arrays, totais = montar_arrays(coletores, objetivo, data)
        projetos[objetivo] = resumo_projetos(coletores, arrays, totais)
        for fam in FAMILIAS:
            if not totais[fam]:
                continue
            iniciar(arrays[fam], totais[fam])
            with Pool(WORKERS) as pool:
                resultado = dict(pool.imap_unordered(tarefa, lista_filtros, chunksize=4))
            with open(os.path.join(SAIDA, "recomendacoes", f"{objetivo}_{fam}.json"), "w") as f:
                json.dump({"total": totais[fam], "listas": resultado}, f, separators=(",", ":"))
            print(f"{objetivo} {fam}: total {totais[fam]} | {len(resultado)} combinações", flush=True)

    with open(os.path.join(SAIDA, "projetos.json"), "w") as f:
        json.dump(projetos, f, separators=(",", ":"))
    with open(os.path.join(SAIDA, "meta.json"), "w") as f:
        json.dump({
            "data_dos_dados": data,
            "gerado_em": datetime.now(timezone.utc).isoformat(timespec="seconds"),
            "limite_coletores": LIMITE,
            "objetivos": OBJETIVOS,
            "familias": FAMILIAS,
            "continentes": CONTINENTES,
            "projetos": combinacoes_projetos(),
            "tipos": TIPOS,
        }, f, ensure_ascii=False, indent=1)
    print("salvo em", SAIDA)


if __name__ == "__main__":
    main()
