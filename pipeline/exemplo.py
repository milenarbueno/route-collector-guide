import sys
from pathlib import Path

import numpy as np

from gerar_dados_plataforma import OBJETIVOS, gerar

CIDADES = [
    ("Amsterdam", "NL", "EU", 52.37, 4.90), ("London", "GB", "EU", 51.51, -0.13),
    ("Frankfurt", "DE", "EU", 50.11, 8.68), ("Paris", "FR", "EU", 48.86, 2.35),
    ("São Paulo", "BR", "SA", -23.55, -46.63), ("Rio de Janeiro", "BR", "SA", -22.91, -43.17),
    ("Santiago", "CL", "SA", -33.45, -70.67), ("Bogotá", "CO", "SA", 4.71, -74.07),
    ("New York", "US", "NA", 40.71, -74.01), ("Chicago", "US", "NA", 41.88, -87.63),
    ("Seattle", "US", "NA", 47.61, -122.33), ("Toronto", "CA", "NA", 43.65, -79.38),
    ("Tokyo", "JP", "AS", 35.68, 139.69), ("Singapore", "SG", "AS", 1.35, 103.82),
    ("Mumbai", "IN", "AS", 19.08, 72.88), ("Hong Kong", "HK", "AS", 22.32, 114.17),
    ("Johannesburg", "ZA", "AF", -26.20, 28.05), ("Nairobi", "KE", "AF", -1.29, 36.82),
    ("Lagos", "NG", "AF", 6.52, 3.38), ("Sydney", "AU", "OC", -33.87, 151.21),
    ("Auckland", "NZ", "OC", -36.85, 174.76),
]
TAMANHO = {"links": (60000, 35000), "prefixos": (90000, 30000), "origens": (8000, 3500), "ases": (9000, 4000)}
PERFIL = {"ris": (25, 0.55, 0.9), "routeviews": (40, 0.5, 0.9), "pch": (120, 0.04, 0.2)}


def main():
    saida = sys.argv[1] if len(sys.argv) > 1 else str(Path(__file__).resolve().parent.parent / "site" / "public"
                                                       / "dados-exemplo")
    rng = np.random.default_rng(20261101)
    coletores = []
    for projeto, (n, _, _) in PERFIL.items():
        for k in range(n):
            cidade, pais, cont, lat, lon = CIDADES[rng.integers(len(CIDADES))]
            tipo = "multihop" if projeto != "pch" and rng.random() < 0.25 else "ixp"
            coletores.append({
                "id": len(coletores), "projeto": projeto, "nome": f"exemplo-{projeto}-{k + 1:02d}",
                "cidade": cidade, "pais": pais, "continente": cont, "tipo": tipo, "ixp": "",
                "lat": lat, "lon": lon, "localizacao_conferir": False,
                "ribs": [f"https://exemplo.invalid/{projeto}/{k + 1:02d}/rib.gz"],
                "tamanho_mb": round(float(rng.uniform(5, 400 if projeto != "pch" else 15)), 1),
                "sessoes_v4": 1 if projeto == "pch" else int(rng.integers(5, 120)),
                "sessoes_v6": 1 if projeto == "pch" else int(rng.integers(3, 90)),
            })
    conjuntos = {}
    for objetivo in OBJETIVOS:
        lista = []
        for c in coletores:
            _, base, maximo = PERFIL[c["projeto"]]
            itens = {}
            for i, fam in enumerate(("v4", "v6")):
                universo = TAMANHO[objetivo][i]
                frac = min(maximo, base * rng.uniform(0.4, 1.6))
                peso = 1 / np.arange(1, universo + 1) ** 0.6
                escolha = rng.choice(universo, size=int(universo * frac), replace=False, p=peso / peso.sum())
                itens[fam] = [int(x) for x in escolha] if objetivo != "prefixos" else [f"p{x}" for x in escolha]
            if objetivo == "links":
                itens = {f: [((x // 1000) << 32) | (x % 1000 + 1) for x in v] for f, v in itens.items()}
            lista.append(itens)
        conjuntos[objetivo] = lista
    nomes = ["Exemplo Trânsito", "Exemplo Acesso", "Exemplo Conteúdo", "Exemplo Universidade", "Exemplo Rede"]
    grupos = ["transito", "acesso", "conteudo", "educacao", "outros"]
    peers = {}
    for c in coletores:
        n = c["sessoes_v4"] if c["projeto"] != "pch" else int(rng.integers(3, 25))
        linhas = []
        for k in range(n):
            asn = 64496 + int(rng.integers(0, 16)) if rng.random() < 0.5 else 65536 + int(rng.integers(0, 16))
            g = int(rng.integers(0, len(grupos)))
            full = rng.random() < (0.5 if c["projeto"] != "pch" else 0.05)
            p4 = int(rng.integers(900000, 1000000)) if full else int(rng.integers(1, 50000))
            p6 = int(rng.integers(200000, 230000)) if full else int(rng.integers(0, 20000))
            linhas.append([f"192.0.2.{k + 1}", asn, f"{nomes[g]} {k + 1}", CIDADES[rng.integers(len(CIDADES))][1],
                           grupos[g], p4, p6, int(full), int(full)])
        peers[c["id"]] = sorted(linhas, key=lambda x: (-max(x[5], x[6]), x[1]))
    gerar(coletores, conjuntos, saida, "20261101", exemplo=True, peers=peers)
    print("dados de exemplo em", saida)


if __name__ == "__main__":
    main()
