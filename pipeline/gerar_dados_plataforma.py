import csv
import glob
import gzip
import heapq
import json
import os
import shutil
import sys
import unicodedata
from collections import Counter
from datetime import datetime, timezone
from itertools import combinations
from multiprocessing import Pool

import numpy as np
from scipy import sparse

PROJETOS = ("ris", "routeviews", "pch")
OBJETIVOS = ("links", "prefixos", "origens", "ases")
FAMILIAS = ("v4", "v6", "ambas")
CONTINENTES = ("todos", "AF", "AS", "EU", "NA", "OC", "SA")
TIPOS = ("todos", "ixp", "multihop")
LIMITE = int(os.environ.get("LIMITE", "100"))

URL_RIS = "https://data.ris.ripe.net/{coletor}/{ano}.{mes}/{arquivo}"
URL_PCH = "https://downloads.pch.net/files/BGP_Routing_Data/BGP_ROUTES_V{fam}/{ano}/{mes}/{coletor}/{arquivo}"

_ARRAYS = {}
_TOTAL = 0
_N4 = None


class ConferenciaFalhou(Exception):
    pass


def ler_csv(caminho):
    with open(caminho, newline="") as f:
        return list(csv.DictReader(f))


def normalizar(txt):
    txt = unicodedata.normalize("NFKD", txt or "").encode("ascii", "ignore").decode().lower()
    return txt.split(",")[0].split("(")[0].strip()


def coordenadas(meta):
    melhor = {}
    peso = {"large_airport": 3, "medium_airport": 2, "small_airport": 1}
    for r in ler_csv(os.path.join(meta, "airports.csv")):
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


def urls_rib(base, projeto, coletor, data, rv_urls):
    ano, mes, dia = data[:4], data[4:6], data[6:]
    pasta = os.path.join(base, "dados", projeto, coletor)
    if projeto == "ris":
        arquivos = sorted(glob.glob(os.path.join(pasta, f"bview.{data}.*.gz")))
        return [URL_RIS.format(coletor=coletor, ano=ano, mes=mes, arquivo=os.path.basename(a)) for a in arquivos]
    if projeto == "pch":
        arquivos = sorted(glob.glob(os.path.join(pasta, f"*_bgp_routes.{ano}.{mes}.{dia}.gz")))
        return [URL_PCH.format(fam="4" if "-ipv4_" in a else "6", ano=ano, mes=mes, coletor=coletor,
                               arquivo=os.path.basename(a)) for a in arquivos]
    return rv_urls.get((coletor, data), [])


def ler_urls_routeviews(base):
    urls = {}
    for caminho in sorted(glob.glob(os.path.join(base, "logs", "ribs_routeviews*.csv"))):
        for r in ler_csv(caminho):
            lista = urls.setdefault((r["coletor"], r["data"]), [])
            if r["url"] not in lista:
                lista.append(r["url"])
    return urls


def montar_coletores(base, data):
    meta = os.path.join(base, "metadados")
    res = os.path.join(base, "resultados")
    coords = coordenadas(meta)
    rv_urls = ler_urls_routeviews(base)
    ficha = {(r["projeto"], r["coletor"]): r for r in ler_csv(os.path.join(res, f"ficha_coletores_{data}.csv"))}
    lista = []
    for m in ler_csv(os.path.join(meta, "coletores.csv")):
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
            "ribs": urls_rib(base, m["projeto"], m["coletor"], data, rv_urls),
        }
        for k, v in f.items():
            if k not in item and k not in ("coletor", "projeto", "cidade", "pais", "continente", "tipo", "ixp"):
                item[k] = numero(v)
        lista.append(item)
    return lista


GRUPOS_PDB = {"NSP": "transito", "Cable/DSL/ISP": "acesso", "Content": "conteudo", "Educational/Research": "educacao"}


def ler_ases_info(base):
    caminho = os.path.join(base, "metadados", "ases_info.csv")
    info = {}
    if not os.path.exists(caminho):
        return info
    for r in ler_csv(caminho):
        tipos = r["tipo"].split(";") if r["tipo"] else []
        resto = "outros" if tipos and tipos != ["Not Disclosed"] else ""
        grupo = next((GRUPOS_PDB[t] for t in tipos if t in GRUPOS_PDB), resto)
        info[int(r["asn"])] = (r["nome"], r["pais"], grupo)
    return info


def montar_peers(base, data, coletores):
    info = ler_ases_info(base)
    peers = {}
    for c in coletores:
        caminho = os.path.join(base, "resultados", c["projeto"], "peers", f"{c['nome']}_{data}.csv")
        linhas = []
        if os.path.exists(caminho):
            for r in ler_csv(caminho):
                asn = int(r["peer_as"])
                nome, pais, grupo = info.get(asn, ("", "", ""))
                linhas.append([r["peer_ip"], asn, nome, pais, grupo, int(r["prefixos_v4"]), int(r["prefixos_v6"]),
                               int(r["full_v4"]), int(r["full_v6"])])
        peers[c["id"]] = sorted(linhas, key=lambda x: (-max(x[5], x[6]), x[1]))
    return peers


def caminho_conjunto(base, projeto, objetivo, coletor, data):
    return os.path.join(base, "resultados", projeto, "filtrado", objetivo, f"{coletor}_{data}.txt.gz")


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


def montar_arrays(conjuntos):
    ids = {"v4": {}, "v6": {}}
    arrays = {"v4": [], "v6": []}
    for itens in conjuntos:
        for fam in ("v4", "v6"):
            mapa = ids[fam]
            arr = np.fromiter((mapa.setdefault(x, len(mapa)) for x in itens[fam]), dtype=np.int32)
            arrays[fam].append(np.unique(arr))
    n4 = len(ids["v4"])
    arrays["ambas"] = [np.concatenate([a, b + n4]) for a, b in zip(arrays["v4"], arrays["v6"], strict=True)]
    totais = {"v4": n4, "v6": len(ids["v6"]), "ambas": n4 + len(ids["v6"])}
    return arrays, totais


def guloso(candidatos, arrays, total, n4=None, limite=LIMITE):
    coberto = np.zeros(total, dtype=bool)
    heap = [(-len(arrays[i]), i) for i in candidatos if len(arrays[i])]
    heapq.heapify(heap)
    passos, acumulado, acum4 = [], 0, 0
    while heap and len(passos) < limite:
        _, i = heapq.heappop(heap)
        novos = arrays[i][~coberto[arrays[i]]]
        ganho = len(novos)
        if ganho == 0:
            continue
        if heap and (-ganho, i) > heap[0]:
            heapq.heappush(heap, (-ganho, i))
            continue
        coberto[novos] = True
        acumulado += ganho
        if n4 is None:
            passos.append([i, ganho, acumulado])
        else:
            acum4 += int(np.count_nonzero(novos < n4))
            passos.append([i, ganho, acumulado, acum4, acumulado - acum4])
    return passos


def iniciar(arrays, total, n4):
    global _ARRAYS, _TOTAL, _N4
    _ARRAYS, _TOTAL, _N4 = arrays, total, n4


def tarefa(args):
    chave, candidatos = args
    return chave, guloso(candidatos, _ARRAYS, _TOTAL, _N4)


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


def conferir(chave, passos, candidatos, arrays, total, n4=None, limite=LIMITE):
    anterior = 0
    for p in passos:
        if p[1] <= 0 or p[2] != anterior + p[1]:
            raise ConferenciaFalhou(f"{chave}: acumulado não cresce como deveria no coletor {p[0]}")
        if n4 is not None and p[3] + p[4] != p[2]:
            raise ConferenciaFalhou(f"{chave}: IPv4 + IPv6 diferente do total no coletor {p[0]}")
        anterior = p[2]
    if anterior > total:
        raise ConferenciaFalhou(f"{chave}: acumulado maior que o total")
    if len(passos) < limite:
        uniao = np.unique(np.concatenate([arrays[i] for i in candidatos])) if candidatos else []
        if anterior != len(uniao):
            raise ConferenciaFalhou(f"{chave}: lista terminou em {anterior}, mas os candidatos veem {len(uniao)}")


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


def resumo_sessoes(coletores, peers):
    saida = {}
    ases = {}
    for proj in PROJETOS:
        saida[proj] = {}
        for k, fam in ((5, "v4"), (6, "v6")):
            col, sess, full, asns = 0, 0, 0, set()
            for c in coletores:
                if c["projeto"] != proj:
                    continue
                linhas = [x for x in peers.get(c["id"], []) if x[k] > 0]
                if not linhas:
                    continue
                col += 1
                tem_full = sum(1 for x in linhas if x[k + 2])
                if proj == "pch":
                    sess += 1
                    full += 1 if tem_full else 0
                else:
                    sess += len(linhas)
                    full += tem_full
                    asns.update(x[1] for x in linhas)
            saida[proj][fam] = {"coletores": col, "sessoes": sess, "sessoes_full": full,
                                "ases_peer": len(asns) if proj != "pch" else None}
            ases[(proj, fam)] = asns
    saida["peers_ris_routeviews"] = {
        fam: {"so_ris": len(ases[("ris", fam)] - ases[("routeviews", fam)]),
              "ambos": len(ases[("ris", fam)] & ases[("routeviews", fam)]),
              "so_routeviews": len(ases[("routeviews", fam)] - ases[("ris", fam)])}
        for fam in ("v4", "v6")
    }
    return saida


def intersecoes(arrays, total):
    tamanhos = np.fromiter((len(a) for a in arrays), dtype=np.int64, count=len(arrays))
    indptr = np.zeros(len(arrays) + 1, dtype=np.int64)
    indptr[1:] = np.cumsum(tamanhos)
    indices = np.concatenate(arrays) if tamanhos.sum() else np.array([], dtype=np.int32)
    matriz = sparse.csr_matrix((np.ones(len(indices), dtype=np.int32), indices, indptr), shape=(len(arrays), total))
    return (matriz @ matriz.T).toarray()


def contagens_por_coletor(coletores, objetivo, arrays):
    for fam in ("v4", "v6"):
        if not arrays[fam]:
            continue
        tudo = np.concatenate(arrays[fam]) if any(len(a) for a in arrays[fam]) else np.array([], dtype=np.int32)
        vezes = np.bincount(tudo) if len(tudo) else np.array([], dtype=np.int64)
        for c, arr in zip(coletores, arrays[fam], strict=True):
            d = c.setdefault("filtrado", {}).setdefault(objetivo, {})
            d[fam] = int(len(arr))
            d[f"exclusivos_{fam}"] = int(np.count_nonzero(vezes[arr] == 1)) if len(arr) else 0


def gerar(coletores, conjuntos_por_objetivo, saida, data, workers=1, exemplo=False, peers=None):
    final = saida
    saida = final.rstrip("/") + ".novo"
    shutil.rmtree(saida, ignore_errors=True)
    os.makedirs(os.path.join(saida, "recomendacoes"), exist_ok=True)
    projetos = {}
    comparar = {}
    lista_filtros = list(filtros(coletores))
    for objetivo, conjuntos in conjuntos_por_objetivo.items():
        arrays, totais = montar_arrays(conjuntos() if callable(conjuntos) else conjuntos)
        projetos[objetivo] = resumo_projetos(coletores, arrays, totais)
        contagens_por_coletor(coletores, objetivo, arrays)
        comparar[objetivo] = {fam: intersecoes(arrays[fam], totais[fam]) for fam in ("v4", "v6")}
        for fam in FAMILIAS:
            if not totais[fam]:
                continue
            n4 = totais["v4"] if fam == "ambas" else None
            iniciar(arrays[fam], totais[fam], n4)
            if workers > 1:
                with Pool(workers) as pool:
                    resultado = dict(pool.imap_unordered(tarefa, lista_filtros, chunksize=4))
            else:
                resultado = dict(map(tarefa, lista_filtros))
            cand = dict(lista_filtros)
            for chave, passos in resultado.items():
                conferir(chave, passos, cand[chave], arrays[fam], totais[fam], n4)
            conteudo = {"total": totais[fam], "listas": resultado}
            if n4 is not None:
                conteudo["total_v4"], conteudo["total_v6"] = totais["v4"], totais["v6"]
            with open(os.path.join(saida, "recomendacoes", f"{objetivo}_{fam}.json"), "w") as f:
                json.dump(conteudo, f, separators=(",", ":"))
            print(f"{objetivo} {fam}: total {totais[fam]} | {len(resultado)} combinações conferidas", flush=True)
    with open(os.path.join(saida, "coletores.json"), "w") as f:
        json.dump(coletores, f, ensure_ascii=False, separators=(",", ":"))
    if peers is not None:
        projetos["sessoes"] = resumo_sessoes(coletores, peers)
    with open(os.path.join(saida, "projetos.json"), "w") as f:
        json.dump(projetos, f, separators=(",", ":"))
    os.makedirs(os.path.join(saida, "comparar"), exist_ok=True)
    for c in coletores:
        i = c["id"]
        conteudo = {o: {fam: m[i].tolist() for fam, m in fams.items()} for o, fams in comparar.items()}
        with open(os.path.join(saida, "comparar", f"{i}.json"), "w") as f:
            json.dump(conteudo, f, separators=(",", ":"))
    if peers is not None:
        os.makedirs(os.path.join(saida, "peers"), exist_ok=True)
        for cid, linhas in peers.items():
            with open(os.path.join(saida, "peers", f"{cid}.json"), "w") as f:
                json.dump(linhas, f, ensure_ascii=False, separators=(",", ":"))
    with open(os.path.join(saida, "meta.json"), "w") as f:
        json.dump({
            "exemplo": exemplo,
            "data_dos_dados": data,
            "gerado_em": datetime.now(timezone.utc).isoformat(timespec="seconds"),
            "versao_dados": "filtrado",
            "limite_coletores": LIMITE,
            "objetivos": list(conjuntos_por_objetivo),
            "familias": FAMILIAS,
            "continentes": CONTINENTES,
            "projetos": combinacoes_projetos(),
            "tipos": TIPOS,
        }, f, ensure_ascii=False, indent=1)
    shutil.rmtree(final, ignore_errors=True)
    os.replace(saida, final)


def main():
    from config import carregar

    cfg = carregar()
    base = cfg["base"]
    data = sys.argv[1] if len(sys.argv) > 1 else "20261101"
    coletores = montar_coletores(base, data)
    print(f"coletores: {len(coletores)}", flush=True)
    def leitor(objetivo):
        return lambda: [ler_itens(caminho_conjunto(base, c["projeto"], objetivo, c["nome"], data), objetivo)
                        for c in coletores]

    conjuntos = {objetivo: leitor(objetivo) for objetivo in OBJETIVOS}
    try:
        peers = montar_peers(base, data, coletores)
        gerar(coletores, conjuntos, cfg["saida"], data, workers=cfg["workers"], peers=peers)
    except ConferenciaFalhou as erro:
        sys.exit(f"CONFERÊNCIA FALHOU, nada foi publicado: {erro}")
    print("salvo em", cfg["saida"])


if __name__ == "__main__":
    main()
