import csv
import gzip

import pytest

import extrair

CAB = "   Network          Next Hop            Metric LocPrf Weight Path\n"


def linha_pch(prefixo, next_hop, caminho):
    cn, ch, cm, cp = (CAB.index(c) for c in ("Network", "Next Hop", "Metric", "Path"))
    s = "*" + " " * (cn - 1) + prefixo
    s = s.ljust(ch) + next_hop
    s = s.ljust(cm) + "0      0      0"
    return s.ljust(cp) + caminho + "\n"


def escrever_pch(pasta, coletor, fam, rotas, data="2026.11.01"):
    d = pasta / "dados" / "pch" / coletor
    d.mkdir(parents=True, exist_ok=True)
    with gzip.open(d / f"{coletor}-ipv{fam}_bgp_routes.{data}.gz", "wt") as f:
        f.write(CAB)
        for r in rotas:
            f.write(linha_pch(*r))


@pytest.mark.parametrize("prefixo,esperado", [
    ("8.8.8.0/24", ""),
    ("10.0.0.0/8", "reservado"),
    ("10.1.0.0/16", "reservado"),
    ("192.168.1.0/24", "reservado"),
    ("100.64.0.0/10", "reservado"),
    ("224.0.0.0/4", "reservado"),
    ("242.242.0.0/16", "reservado"),
    ("1.2.3.0/25", "especifico"),
    ("5.0.0.0/7", "curto"),
    ("6.0.0.0/8", ""),
    ("2600::/48", ""),
    ("2600:1::/64", "especifico"),
    ("2001:db8::/32", "reservado"),
    ("2002::/16", "reservado"),
    ("fc00::/7", "reservado"),
    ("2000::/12", "curto"),
    ("isso-nao-e-prefixo", "invalido"),
])
def test_motivo_prefixo(prefixo, esperado):
    assert extrair.motivo_prefixo(prefixo, {}) == esperado


@pytest.mark.parametrize("asn,esperado", [
    (15169, True), (0, False), (23456, False), (64512, False), (65535, False),
    (65551, False), (65552, True), (4200000000, False), (4294967295, False),
])
def test_asn_valido(asn, esperado):
    assert extrair.asn_valido(asn) is esperado


def test_limpar_caminho_remove_prepend():
    assert extrair.limpar_caminho("100 100 200 200 200 300") == [100, 200, 300]


@pytest.mark.parametrize("texto", ["100 {200,300}", "100 (200) 300", "100 abc"])
def test_limpar_caminho_descarta_caminho_estranho(texto):
    assert extrair.limpar_caminho(texto) is None


def test_ler_pch(tmp_path):
    escrever_pch(tmp_path, "xyz", 4, [("8.8.8.0/24", "1.1.1.1", "100 15169 i")])
    arq = tmp_path / "dados" / "pch" / "xyz" / "xyz-ipv4_bgp_routes.2026.11.01.gz"
    assert list(extrair.ler_pch(str(arq))) == [("1.1.1.1", "100", "8.8.8.0/24", "100 15169")]


@pytest.fixture
def resultado(tmp_path):
    escrever_pch(tmp_path, "xyz", 4, [
        ("8.8.8.0/24", "1.1.1.1", "100 15169 i"),
        ("8.8.8.0/24", "1.1.1.1", "100 15169 i"),
        ("10.0.0.0/8", "1.1.1.1", "100 200 i"),
        ("1.2.3.0/25", "1.1.1.1", "100 300 i"),
        ("5.0.0.0/7", "1.1.1.1", "100 400 i"),
        ("9.9.9.0/24", "1.1.1.1", "100 64512 i"),
        ("9.9.9.0/24", "2.2.2.2", "200 19281 i"),
        ("7.7.7.0/24", "1.1.1.1", "100 65000 i"),
    ])
    escrever_pch(tmp_path, "xyz", 6, [
        ("2001:db8::/32", "3.3.3.3", "100 500 i"),
        ("2600::/48", "3.3.3.3", "100 600 i"),
        ("2600:1::/64", "3.3.3.3", "100 700 i"),
        ("fc00::/7", "3.3.3.3", "100 800 i"),
    ])
    arquivos = ["xyz-ipv4_bgp_routes.2026.11.01.gz", "xyz-ipv6_bgp_routes.2026.11.01.gz"]
    assert extrair.processar((str(tmp_path), "pch", "xyz", "20261101", arquivos))[1] == "ok"
    res = tmp_path / "resultados" / "pch"

    def ler_gz(sub):
        with gzip.open(res / sub / "xyz_20261101.txt.gz", "rt") as f:
            return f.read().split("\n")[:-1]

    def ler_csv(sub):
        with open(res / sub / "xyz_20261101.csv") as f:
            return list(csv.DictReader(f))

    return ler_gz, ler_csv


def test_bruto_conta_tudo(resultado):
    ler_gz, ler_csv = resultado
    r = ler_csv("resumo")[0]
    assert (r["prefixos_v4"], r["prefixos_v6"]) == ("6", "4")
    assert "v4 100 64512" not in ler_gz("links")


def test_rota_repetida_conta_uma_vez_por_peer(resultado):
    _, ler_csv = resultado
    peers = {(p["peer_ip"], p["peer_as"]): p for p in ler_csv("peers")}
    assert peers[("1.1.1.1", "100")]["prefixos_v4"] == "6"


def test_filtrado_descarta_rota_inteira(resultado):
    ler_gz, ler_csv = resultado
    assert ler_gz("filtrado/prefixos") == ["v4 8.8.8.0/24", "v4 9.9.9.0/24", "v6 2600::/48"]
    assert ler_gz("filtrado/links") == ["v4 100 15169", "v4 200 19281", "v6 100 600"]
    assert ler_gz("filtrado/origens") == ["v4 15169", "v4 19281", "v6 600"]


def test_filtrado_conta_removidos_por_motivo(resultado):
    ler_gz, ler_csv = resultado
    r = ler_csv("filtrado/resumo")[0]
    assert r["pref_reservado_v4"] == "1"
    assert r["pref_especifico_v4"] == "1"
    assert r["pref_curto_v4"] == "1"
    assert r["pref_origem_v4"] == "1"
    assert r["rotas_origem_v4"] == "2"
    assert r["pref_reservado_v6"] == "2"
    assert r["pref_especifico_v6"] == "1"
    assert "v4 origem 7.7.7.0/24" in ler_gz("filtrado/removidos")
    assert not any("9.9.9.0/24" in x for x in ler_gz("filtrado/removidos"))


def test_nao_reprocessa(tmp_path, resultado):
    tarefa = (str(tmp_path), "pch", "xyz", "20261101", [])
    assert extrair.processar(tarefa)[1] == "ja feito"


def test_ases_nos_caminhos_da_versao_filtrada(resultado, tmp_path, monkeypatch):
    import gerar_ases

    pasta = tmp_path / "resultados" / "pch" / "filtrado"
    (pasta / "ases").mkdir(exist_ok=True)
    gerar_ases.processar((str(pasta), "xyz_20261101.txt.gz"))
    with gzip.open(pasta / "ases" / "xyz_20261101.txt.gz", "rt") as f:
        assert f.read().split("\n")[:-1] == ["v4 100", "v4 200", "v4 15169", "v4 19281", "v6 100", "v6 600"]
