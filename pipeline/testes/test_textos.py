import json
from pathlib import Path

TEXTOS = Path(__file__).resolve().parents[2] / "site" / "textos"


def test_pt_e_en_tem_as_mesmas_chaves():
    pt = json.loads((TEXTOS / "pt.json").read_text())
    en = json.loads((TEXTOS / "en.json").read_text())
    assert set(pt) == set(en)


def test_nenhum_texto_vazio():
    for nome in ("pt.json", "en.json"):
        textos = json.loads((TEXTOS / nome).read_text())
        assert all(v.strip() for v in textos.values()), nome


def test_toda_chave_usada_existe():
    import re

    site = TEXTOS.parent
    pt = json.loads((TEXTOS / "pt.json").read_text())
    usadas = set()
    for f in list(site.glob("*.html")):
        usadas |= set(re.findall(r'data-t(?:-aria|-placeholder)?="([^"]+)"', f.read_text()))
    for f in (site / "src").rglob("*.js"):
        usadas |= set(re.findall(r"\bt\('([^'`$]+)'\)", f.read_text()))
    assert sorted(k for k in usadas if k not in pt) == []
