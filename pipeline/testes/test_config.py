import builtins

import config


def test_le_toml_sem_tomllib(tmp_path, monkeypatch):
    arq = tmp_path / "config.toml"
    arq.write_text('base = "/dados/x"\nsaida = "/saida/y"  # comentario\nworkers = 16\n')
    original = builtins.__import__

    def sem_tomllib(nome, *args, **kwargs):
        if nome == "tomllib":
            raise ModuleNotFoundError(nome)
        return original(nome, *args, **kwargs)

    monkeypatch.setattr(builtins, "__import__", sem_tomllib)
    assert config.ler_toml(arq) == {"base": "/dados/x", "saida": "/saida/y", "workers": 16}


def test_le_toml_com_tomllib(tmp_path):
    arq = tmp_path / "config.toml"
    arq.write_text('base = "/dados/x"\nworkers = 4\n')
    assert config.ler_toml(arq) == {"base": "/dados/x", "workers": 4}
