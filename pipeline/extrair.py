import csv
import gzip
import ipaddress
import os
import re
import sys
from collections import defaultdict
from multiprocessing import Pool

WORKERS = int(os.environ.get("WORKERS", "4"))
FULL_V4 = int(os.environ.get("FULL_V4", "850000"))
FULL_V6 = int(os.environ.get("FULL_V6", "180000"))

DATAS = set(os.environ.get("DATAS", "").split())

RESERVADOS_V4 = [ipaddress.ip_network(p) for p in (
    "0.0.0.0/8", "10.0.0.0/8", "100.64.0.0/10", "127.0.0.0/8", "169.254.0.0/16",
    "172.16.0.0/12", "192.0.0.0/24", "192.0.2.0/24", "192.88.99.0/24", "192.168.0.0/16",
    "198.18.0.0/15", "198.51.100.0/24", "203.0.113.0/24", "224.0.0.0/4", "240.0.0.0/4",
)]
GLOBAL_V6 = ipaddress.ip_network("2000::/3")
RESERVADOS_V6 = [ipaddress.ip_network(p) for p in (
    "2001::/32", "2001:2::/48", "2001:10::/28", "2001:20::/28",
    "2001:db8::/32", "2002::/16", "3ffe::/16",
)]
MOTIVOS = ("reservado", "especifico", "curto", "invalido", "origem")

PADROES = {
    "ris": re.compile(r"bview\.(\d{8})\.\d{4}\.gz$"),
    "routeviews": re.compile(r"rib\.(\d{8})\.\d{4}\.bz2$"),
    "pch": re.compile(r"-ipv[46]_bgp_routes\.(\d{4})\.(\d{2})\.(\d{2})\.gz$"),
}


def data_do_arquivo(projeto, arquivo):
    m = PADROES[projeto].search(arquivo)
    if not m:
        return None
    return "".join(m.groups())


def asn_valido(a):
    if a in (0, 23456, 65535):
        return False
    if 64496 <= a <= 65551:
        return False
    if 4200000000 <= a <= 4294967295:
        return False
    return True


def motivo_prefixo(pref, cache):
    m = cache.get(pref)
    if m is not None:
        return m
    try:
        rede = ipaddress.ip_network(pref, strict=False)
    except ValueError:
        cache[pref] = "invalido"
        return "invalido"
    if rede.version == 4:
        if any(rede.subnet_of(r) for r in RESERVADOS_V4):
            m = "reservado"
        elif rede.prefixlen > 24:
            m = "especifico"
        elif rede.prefixlen < 8:
            m = "curto"
        else:
            m = ""
    else:
        if not rede.subnet_of(GLOBAL_V6) or any(rede.subnet_of(r) for r in RESERVADOS_V6):
            m = "reservado"
        elif rede.prefixlen > 48:
            m = "especifico"
        elif rede.prefixlen < 16:
            m = "curto"
        else:
            m = ""
    cache[pref] = m
    return m


def limpar_caminho(texto):
    caminho = []
    for parte in texto.split():
        if "{" in parte or "}" in parte or "(" in parte:
            return None
        try:
            a = int(parte)
        except ValueError:
            return None
        if not caminho or caminho[-1] != a:
            caminho.append(a)
    return caminho


def campo(elem, nome):
    valor = getattr(elem, nome, None)
    if valor is None and isinstance(elem, dict):
        valor = elem.get(nome)
    return valor


def ler_bgpkit(caminho_arq):
    import bgpkit
    for elem in bgpkit.Parser(url=caminho_arq):
        pref = campo(elem, "prefix")
        if campo(elem, "elem_type") != "A" or not pref:
            yield None
            continue
        yield (str(campo(elem, "peer_ip")), str(campo(elem, "peer_asn")), str(pref),
               str(campo(elem, "as_path") or ""))


def ler_pch(caminho_arq):
    colunas = None
    prefixo = None
    status_pendente = None
    with gzip.open(caminho_arq, "rt", errors="replace") as f:
        for linha in f:
            linha = linha.rstrip("\n")
            if colunas is None:
                if "Network" in linha and "Next Hop" in linha and "Path" in linha:
                    colunas = (linha.index("Network"), linha.index("Next Hop"),
                               linha.index("Metric"), linha.index("Path"))
                continue
            if not linha.strip() or linha.startswith(("Displayed", "Total number")):
                continue
            c_net, c_nh, c_met, c_path = colunas
            status = linha[:c_net]
            tem_rede = len(linha) > c_net and linha[c_net] != " "
            palavras = linha[c_net:].split()
            if tem_rede and len(palavras) == 1:
                prefixo = palavras[0]
                status_pendente = status
                continue
            if tem_rede:
                prefixo = palavras[0]
            if not status.strip() and status_pendente:
                status = status_pendente
            status_pendente = None
            if "*" not in status or not prefixo:
                yield None
                continue
            nh = linha[c_nh:c_met].split()
            if not nh:
                yield None
                continue
            caminho = linha[c_path:].split()
            if caminho and caminho[-1] in ("i", "e", "?"):
                caminho = caminho[:-1]
            if not caminho or not caminho[0].isdigit():
                yield None
                continue
            yield (nh[0], caminho[0], prefixo, " ".join(caminho))


LEITORES = {"ris": ler_bgpkit, "routeviews": ler_bgpkit, "pch": ler_pch}


def processar(tarefa):
    base, projeto, coletor, data, arquivos = tarefa
    chave = f"{coletor}_{data}"
    pasta_res = os.path.join(base, "resultados", projeto)
    pasta_f = os.path.join(pasta_res, "filtrado")
    saida_resumo = os.path.join(pasta_res, "resumo", f"{chave}.csv")
    saida_resumo_f = os.path.join(pasta_f, "resumo", f"{chave}.csv")
    if os.path.exists(saida_resumo_f):
        return chave, "ja feito"

    peers = defaultdict(lambda: [0, 0])
    ultimo = {}
    prefixos = {"v4": set(), "v6": set()}
    origens = {"v4": set(), "v6": set()}
    links = {"v4": set(), "v6": set()}
    prefixos_f = {"v4": set(), "v6": set()}
    origens_f = {"v4": set(), "v6": set()}
    links_f = {"v4": set(), "v6": set()}
    removidos = {}
    cache = {}
    rotas_removidas = defaultdict(int)
    linhas_ruins = 0
    tamanho = 0

    for arquivo in arquivos:
        caminho_arq = os.path.join(base, "dados", projeto, coletor, arquivo)
        tamanho += os.path.getsize(caminho_arq)
        for item in LEITORES[projeto](caminho_arq):
            if item is None:
                linhas_ruins += 1
                continue
            peer_ip, peer_asn, pref, texto_caminho = item
            if pref in ("0.0.0.0/0", "::/0"):
                continue
            peer = (peer_ip, peer_asn)
            caminho = limpar_caminho(texto_caminho)
            fam = "v6" if ":" in pref else "v4"
            if ultimo.get(peer) != pref:
                peers[peer][0 if fam == "v4" else 1] += 1
                ultimo[peer] = pref
            prefixos[fam].add(pref)
            enlaces = []
            if caminho:
                if asn_valido(caminho[-1]):
                    origens[fam].add(caminho[-1])
                for a, b in zip(caminho, caminho[1:], strict=False):
                    if asn_valido(a) and asn_valido(b):
                        par = (a, b) if a < b else (b, a)
                        links[fam].add(par)
                        enlaces.append(par)
            motivo = motivo_prefixo(pref, cache)
            if not motivo and caminho and not asn_valido(caminho[-1]):
                motivo = "origem"
            if motivo:
                rotas_removidas[(fam, motivo)] += 1
                if motivo != "origem":
                    removidos[pref] = (fam, motivo)
                continue
            prefixos_f[fam].add(pref)
            if caminho:
                origens_f[fam].add(caminho[-1])
                links_f[fam].update(enlaces)

    for sub in ("peers", "links", "prefixos", "origens", "resumo"):
        os.makedirs(os.path.join(pasta_res, sub), exist_ok=True)

    with open(os.path.join(pasta_res, "peers", f"{chave}.csv"), "w", newline="") as f:
        w = csv.writer(f, lineterminator="\n")
        w.writerow(["coletor", "data", "peer_ip", "peer_as", "prefixos_v4", "prefixos_v6", "full_v4", "full_v6"])
        for (ip, asn), (n4, n6) in sorted(peers.items()):
            w.writerow([coletor, data, ip, asn, n4, n6, int(n4 >= FULL_V4), int(n6 >= FULL_V6)])

    with gzip.open(os.path.join(pasta_res, "links", f"{chave}.txt.gz"), "wt") as f:
        for fam in ("v4", "v6"):
            for a, b in sorted(links[fam]):
                f.write(f"{fam} {a} {b}\n")

    with gzip.open(os.path.join(pasta_res, "prefixos", f"{chave}.txt.gz"), "wt") as f:
        for fam in ("v4", "v6"):
            for p in sorted(prefixos[fam]):
                f.write(f"{fam} {p}\n")

    with gzip.open(os.path.join(pasta_res, "origens", f"{chave}.txt.gz"), "wt") as f:
        for fam in ("v4", "v6"):
            for a in sorted(origens[fam]):
                f.write(f"{fam} {a}\n")

    for sub in ("links", "prefixos", "origens", "removidos", "resumo"):
        os.makedirs(os.path.join(pasta_f, sub), exist_ok=True)

    with gzip.open(os.path.join(pasta_f, "links", f"{chave}.txt.gz"), "wt") as f:
        for fam in ("v4", "v6"):
            for a, b in sorted(links_f[fam]):
                f.write(f"{fam} {a} {b}\n")

    with gzip.open(os.path.join(pasta_f, "prefixos", f"{chave}.txt.gz"), "wt") as f:
        for fam in ("v4", "v6"):
            for p in sorted(prefixos_f[fam]):
                f.write(f"{fam} {p}\n")

    with gzip.open(os.path.join(pasta_f, "origens", f"{chave}.txt.gz"), "wt") as f:
        for fam in ("v4", "v6"):
            for a in sorted(origens_f[fam]):
                f.write(f"{fam} {a}\n")

    so_origem = {fam: prefixos[fam] - prefixos_f[fam] - {p for p, (fm, _) in removidos.items() if fm == fam}
                 for fam in ("v4", "v6")}
    with gzip.open(os.path.join(pasta_f, "removidos", f"{chave}.txt.gz"), "wt") as f:
        for p, (fam, motivo) in sorted(removidos.items()):
            f.write(f"{fam} {motivo} {p}\n")
        for fam in ("v4", "v6"):
            for p in sorted(so_origem[fam]):
                f.write(f"{fam} origem {p}\n")

    contagem = defaultdict(int)
    for fam, motivo in removidos.values():
        contagem[(fam, motivo)] += 1
    for fam in ("v4", "v6"):
        contagem[(fam, "origem")] = len(so_origem[fam])

    with open(saida_resumo_f, "w", newline="") as f:
        w = csv.writer(f, lineterminator="\n")
        cab = ["coletor", "data", "prefixos_v4", "prefixos_v6", "origens_v4", "origens_v6", "links_v4", "links_v6"]
        cab += [f"pref_{m}_{fam}" for fam in ("v4", "v6") for m in MOTIVOS]
        cab += [f"rotas_{m}_{fam}" for fam in ("v4", "v6") for m in MOTIVOS]
        w.writerow(cab)
        linha = [coletor, data,
                 len(prefixos_f["v4"]), len(prefixos_f["v6"]),
                 len(origens_f["v4"]), len(origens_f["v6"]),
                 len(links_f["v4"]), len(links_f["v6"])]
        linha += [contagem[(fam, m)] for fam in ("v4", "v6") for m in MOTIVOS]
        linha += [rotas_removidas[(fam, m)] for fam in ("v4", "v6") for m in MOTIVOS]
        w.writerow(linha)

    ases_peer = {asn for _, asn in peers}
    with open(saida_resumo, "w", newline="") as f:
        w = csv.writer(f, lineterminator="\n")
        w.writerow([
            "coletor", "data", "tamanho_mb", "peers", "ases_peer",
            "peers_full_v4", "peers_full_v6",
            "prefixos_v4", "prefixos_v6", "origens_v4", "origens_v6",
            "links_v4", "links_v6", "linhas_ignoradas",
        ])
        w.writerow([
            coletor, data, round(tamanho / 1e6, 1),
            len(peers), len(ases_peer),
            sum(1 for n4, _ in peers.values() if n4 >= FULL_V4),
            sum(1 for _, n6 in peers.values() if n6 >= FULL_V6),
            len(prefixos["v4"]), len(prefixos["v6"]),
            len(origens["v4"]), len(origens["v6"]),
            len(links["v4"]), len(links["v6"]),
            linhas_ruins,
        ])
    return chave, "ok"


def duplicados(base, projeto):
    caminho = os.path.join(base, "logs", f"duplicados_{projeto}.csv")
    if not os.path.exists(caminho):
        return set()
    with open(caminho) as f:
        return {linha["coletor_removido"] for linha in csv.DictReader(f)}


def juntar_resumos(base, projeto, filtrado=False):
    pasta_res = os.path.join(base, "resultados", projeto, "filtrado" if filtrado else "")
    pasta = os.path.join(pasta_res, "resumo")
    arquivos = sorted(f for f in os.listdir(pasta) if f.endswith(".csv"))
    saida = os.path.join(pasta_res, "resumo_geral.csv")
    with open(saida, "w", newline="") as out:
        w = csv.writer(out, lineterminator="\n")
        cabecalho_escrito = False
        for nome in arquivos:
            with open(os.path.join(pasta, nome)) as f:
                linhas = list(csv.reader(f))
            if not cabecalho_escrito:
                w.writerow(linhas[0])
                cabecalho_escrito = True
            w.writerows(linhas[1:])
    return saida


def main():
    if len(sys.argv) > 2:
        base, projeto = sys.argv[1], sys.argv[2]
    else:
        from config import carregar
        base = carregar()["base"]
        projeto = sys.argv[1] if len(sys.argv) > 1 else "ris"
    if projeto not in PADROES:
        sys.exit(f"Projeto desconhecido: {projeto}. Use: {', '.join(PADROES)}")
    pasta_dados = os.path.join(base, "dados", projeto)

    pular = duplicados(base, projeto)
    grupos = defaultdict(list)
    for coletor in sorted(os.listdir(pasta_dados)):
        if coletor in pular:
            continue
        for arquivo in sorted(os.listdir(os.path.join(pasta_dados, coletor))):
            data = data_do_arquivo(projeto, arquivo)
            if data and (not DATAS or data in DATAS):
                grupos[(coletor, data)].append(arquivo)
    tarefas = [(base, projeto, c, d, arqs) for (c, d), arqs in sorted(grupos.items())]

    print(f"{projeto}: {len(tarefas)} coletores/datas para processar com {WORKERS} processos", flush=True)
    with Pool(WORKERS) as pool:
        for chave, status in pool.imap_unordered(processar, tarefas):
            print(f"{chave}: {status}", flush=True)

    print("Resumo geral em", juntar_resumos(base, projeto))
    print("Resumo filtrado em", juntar_resumos(base, projeto, filtrado=True))


if __name__ == "__main__":
    main()
