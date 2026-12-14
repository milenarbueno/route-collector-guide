import sys
from pathlib import Path

import numpy as np

from gerar_dados_plataforma import OBJETIVOS, gerar

CIDADES = [
    ("Amsterdam", "NL", "EU"), ("London", "GB", "EU"), ("Frankfurt", "DE", "EU"), ("Paris", "FR", "EU"),
    ("São Paulo", "BR", "SA"), ("Rio de Janeiro", "BR", "SA"), ("Santiago", "CL", "SA"), ("Bogotá", "CO", "SA"),
    ("New York", "US", "NA"), ("Chicago", "US", "NA"), ("Seattle", "US", "NA"), ("Toronto", "CA", "NA"),
    ("Tokyo", "JP", "AS"), ("Singapore", "SG", "AS"), ("Mumbai", "IN", "AS"), ("Hong Kong", "HK", "AS"),
    ("Johannesburg", "ZA", "AF"), ("Nairobi", "KE", "AF"), ("Lagos", "NG", "AF"),
    ("Sydney", "AU", "OC"), ("Auckland", "NZ", "OC"),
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
            cidade, pais, cont = CIDADES[rng.integers(len(CIDADES))]
            tipo = "multihop" if projeto != "pch" and rng.random() < 0.25 else "ixp"
            coletores.append({
                "id": len(coletores), "projeto": projeto, "nome": f"exemplo-{projeto}-{k + 1:02d}",
                "cidade": cidade, "pais": pais, "continente": cont, "tipo": tipo, "ixp": "",
                "lat": None, "lon": None, "localizacao_conferir": False,
                "ribs": [f"https://exemplo.invalid/{projeto}/{k + 1:02d}/rib.gz"],
                "tamanho_mb": round(float(rng.uniform(5, 400 if projeto != "pch" else 15)), 1),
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
    gerar(coletores, conjuntos, saida, "20261101", exemplo=True)
    print("dados de exemplo em", saida)


if __name__ == "__main__":
    main()
