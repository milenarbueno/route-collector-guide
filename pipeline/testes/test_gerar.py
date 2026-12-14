import json
from itertools import combinations

import numpy as np
import pytest

import gerar_dados_plataforma as g


def instancia(seed, n=8, universo=60):
    rng = np.random.default_rng(seed)
    arrays = [np.unique(rng.choice(universo, size=rng.integers(1, universo // 2), replace=False)).astype(np.int32)
              for _ in range(n)]
    return arrays, universo


def guloso_simples(arrays, total, k):
    coberto = np.zeros(total, dtype=bool)
    ganhos = []
    for _ in range(k):
        melhor = max(range(len(arrays)), key=lambda i: np.count_nonzero(~coberto[arrays[i]]))
        ganho = int(np.count_nonzero(~coberto[arrays[melhor]]))
        if ganho == 0:
            break
        coberto[arrays[melhor]] = True
        ganhos.append(ganho)
    return ganhos


@pytest.mark.parametrize("seed", range(30))
def test_guloso_preguicoso_igual_ao_guloso_simples(seed):
    arrays, total = instancia(seed)
    passos = g.guloso(range(len(arrays)), arrays, total, limite=len(arrays))
    assert [p[1] for p in passos] == guloso_simples(arrays, total, len(arrays))


@pytest.mark.parametrize("seed", range(30))
@pytest.mark.parametrize("k", [2, 3])
def test_guloso_perto_do_otimo(seed, k):
    arrays, total = instancia(seed)
    otimo = max(len(np.unique(np.concatenate([arrays[i] for i in c]))) for c in combinations(range(len(arrays)), k))
    passos = g.guloso(range(len(arrays)), arrays, total, limite=k)
    assert passos[-1][2] >= (1 - 1 / np.e) * otimo


def test_ambas_separa_ipv4_e_ipv6():
    conj = [{"v4": [1, 2, 3], "v6": [10]}, {"v4": [3, 4], "v6": [10, 11, 12, 13]}]
    arrays, totais = g.montar_arrays(conj)
    passos = g.guloso([0, 1], arrays["ambas"], totais["ambas"], n4=totais["v4"])
    assert passos[-1][3] == 4 and passos[-1][4] == 4
    g.conferir("x", passos, [0, 1], arrays["ambas"], totais["ambas"], n4=totais["v4"])


def test_conferir_pega_acumulado_errado():
    arrays = [np.array([0, 1, 2]), np.array([3])]
    with pytest.raises(g.ConferenciaFalhou):
        g.conferir("x", [[0, 3, 3], [1, 1, 5]], [0, 1], arrays, 4)


def test_conferir_pega_lista_incompleta():
    arrays = [np.array([0, 1, 2]), np.array([3])]
    with pytest.raises(g.ConferenciaFalhou):
        g.conferir("x", [[0, 3, 3]], [0, 1], arrays, 4)


def test_plataforma_le_versao_filtrada():
    caminho = g.caminho_conjunto("/base", "ris", "links", "rrc00", "20261101")
    assert caminho == "/base/resultados/ris/filtrado/links/rrc00_20261101.txt.gz"


def test_urls_rib(tmp_path):
    (tmp_path / "dados" / "ris" / "rrc00").mkdir(parents=True)
    (tmp_path / "dados" / "ris" / "rrc00" / "bview.20261101.0000.gz").touch()
    (tmp_path / "dados" / "pch" / "x.pch.net").mkdir(parents=True)
    (tmp_path / "dados" / "pch" / "x.pch.net" / "x.pch.net-ipv6_bgp_routes.2026.11.01.gz").touch()
    assert g.urls_rib(str(tmp_path), "ris", "rrc00", "20261101", {}) == [
        "https://data.ris.ripe.net/rrc00/2026.11/bview.20261101.0000.gz"]
    assert g.urls_rib(str(tmp_path), "pch", "x.pch.net", "20261101", {}) == [
        "https://downloads.pch.net/files/BGP_Routing_Data/BGP_ROUTES_V6/2026/11/x.pch.net/"
        "x.pch.net-ipv6_bgp_routes.2026.11.01.gz"]
    assert g.urls_rib(str(tmp_path), "routeviews", "rv2", "20261101", {("rv2", "20261101"): ["u"]}) == ["u"]


def test_gerar_completo(tmp_path):
    coletores = [
        {"id": 0, "projeto": "ris", "continente": "EU", "tipo": "ixp"},
        {"id": 1, "projeto": "routeviews", "continente": "SA", "tipo": "multihop"},
        {"id": 2, "projeto": "pch", "continente": "SA", "tipo": "ixp"},
    ]
    conj = [{"v4": [1, 2, 3], "v6": [7]}, {"v4": [3, 4], "v6": [7, 8]}, {"v4": [5], "v6": []}]
    saida = tmp_path / "dados"
    g.gerar(coletores, {"links": conj}, str(saida), "20261101")
    v4 = json.loads((saida / "recomendacoes" / "links_v4.json").read_text())
    assert v4["total"] == 5
    assert v4["listas"]["todos|ris+routeviews+pch|todos"][-1][2] == 5
    assert v4["listas"]["SA|routeviews+pch|todos"] == [[1, 2, 2], [2, 1, 3]]
    assert not (tmp_path / "dados.novo").exists()
    assert json.loads((saida / "meta.json").read_text())["versao_dados"] == "filtrado"
