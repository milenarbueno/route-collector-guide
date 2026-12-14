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
