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


def test_contagens_e_exclusivos_por_coletor(tmp_path):
    coletores = [
        {"id": 0, "projeto": "ris", "continente": "EU", "tipo": "ixp"},
        {"id": 1, "projeto": "routeviews", "continente": "SA", "tipo": "multihop"},
    ]
    conj = [{"v4": [1, 2, 3], "v6": [7]}, {"v4": [3, 4], "v6": [7, 8]}]
    peers = {0: [["192.0.2.1", 64496, "", "", "", 10, 0, 0, 0]], 1: []}
    g.gerar(coletores, {"links": conj}, str(tmp_path / "d"), "20261101", peers=peers)
    c = json.loads((tmp_path / "d" / "coletores.json").read_text())
    assert c[0]["filtrado"]["links"] == {"v4": 3, "exclusivos_v4": 2, "v6": 1, "exclusivos_v6": 0}
    assert c[1]["filtrado"]["links"] == {"v4": 2, "exclusivos_v4": 1, "v6": 2, "exclusivos_v6": 1}
    assert json.loads((tmp_path / "d" / "peers" / "0.json").read_text())[0][:2] == ["192.0.2.1", 64496]


def test_montar_peers(tmp_path):
    (tmp_path / "metadados").mkdir()
    (tmp_path / "metadados" / "ases_info.csv").write_text("asn,nome,tipo,pais,rir\n64496,Rede A,NSP,BR,lacnic\n")
    pasta = tmp_path / "resultados" / "ris" / "peers"
    pasta.mkdir(parents=True)
    (pasta / "rrc00_20261101.csv").write_text(
        "coletor,data,peer_ip,peer_as,prefixos_v4,prefixos_v6,full_v4,full_v6\n"
        "rrc00,20261101,192.0.2.1,64496,900000,0,1,0\nrrc00,20261101,192.0.2.2,64497,10,5,0,0\n")
    peers = g.montar_peers(str(tmp_path), "20261101", [{"id": 0, "projeto": "ris", "nome": "rrc00"}])
    assert peers[0][0] == ["192.0.2.1", 64496, "Rede A", "BR", "transito", 900000, 0, 1, 0]
    assert peers[0][1][2:5] == ["", "", ""]


def test_resumo_sessoes():
    coletores = [{"id": 0, "projeto": "ris"}, {"id": 1, "projeto": "routeviews"}, {"id": 2, "projeto": "pch"}]
    peers = {
        0: [["a", 1, "", "", "", 900000, 0, 1, 0], ["b", 2, "", "", "", 10, 5, 0, 0]],
        1: [["c", 2, "", "", "", 20, 0, 0, 0], ["d", 3, "", "", "", 900000, 200000, 1, 1]],
        2: [["e", 4, "", "", "", 5, 200000, 0, 1], ["f", 5, "", "", "", 7, 0, 0, 0]],
    }
    r = g.resumo_sessoes(coletores, peers)
    assert r["ris"]["v4"] == {"coletores": 1, "sessoes": 2, "sessoes_full": 1, "ases_peer": 2}
    assert r["ris"]["v6"] == {"coletores": 1, "sessoes": 1, "sessoes_full": 0, "ases_peer": 1}
    assert r["pch"]["v4"] == {"coletores": 1, "sessoes": 1, "sessoes_full": 0, "ases_peer": None}
    assert r["pch"]["v6"]["sessoes_full"] == 1
    assert r["peers_ris_routeviews"]["v4"] == {"so_ris": 1, "ambos": 1, "so_routeviews": 1}


def test_intersecoes_igual_a_conta_direta():
    rng = np.random.default_rng(7)
    arrays = [np.unique(rng.choice(50, size=rng.integers(0, 30), replace=False)).astype(np.int32) for _ in range(6)]
    m = g.intersecoes(arrays, 50)
    for i in range(6):
        for j in range(6):
            assert m[i, j] == len(np.intersect1d(arrays[i], arrays[j]))


def test_gerar_escreve_comparacoes(tmp_path):
    coletores = [
        {"id": 0, "projeto": "ris", "continente": "EU", "tipo": "ixp"},
        {"id": 1, "projeto": "routeviews", "continente": "SA", "tipo": "multihop"},
    ]
    conj = [{"v4": [1, 2, 3], "v6": [7]}, {"v4": [3, 4], "v6": [7, 8]}]
    g.gerar(coletores, {"links": conj}, str(tmp_path / "d"), "20261101")
    c0 = json.loads((tmp_path / "d" / "comparar" / "0.json").read_text())
    assert c0 == {"links": {"v4": [3, 1], "v6": [1, 1]}}
