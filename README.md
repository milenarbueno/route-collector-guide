# BGPLens

**PT** · Quais coletores de rotas BGP usar na sua pesquisa. Compara a cobertura do RIPE RIS, do RouteViews e do PCH e recomenda coletores por objetivo (enlaces, prefixos, ASes de origem, ASes nos caminhos), sempre em IPv4 e IPv6.

**EN** · Which BGP route collectors to use in your research. Compares the coverage of RIPE RIS, RouteViews and PCH and recommends collectors by goal (links, prefixes, origin ASes, ASes in paths), always in IPv4 and IPv6.

## Estrutura · Layout

| Pasta | Conteúdo |
|---|---|
| `site/` | Site estático (Vite), português e inglês |
| `pipeline/` | Scripts que geram os dados do site a partir das RIBs |
| `ferramentas/` | Verificação local antes de cada commit |

## Rodar o pipeline · Running the pipeline

```bash
cd pipeline
cp config.exemplo.toml config.toml   # edite com os seus caminhos
pip install -r requirements-dev.txt
pytest -q
```

## Rodar o site · Running the site

```bash
cd site
npm ci
npm run dev
```

## Licença · License

Código: MIT (ver `LICENSE`). Dados derivados: a definir, conforme os termos de uso de cada projeto de origem.

Code: MIT (see `LICENSE`). Derived data: to be defined, following each source project's terms of use.
