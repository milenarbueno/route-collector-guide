const cache = new Map();

async function json(caminho) {
  if (!cache.has(caminho)) {
    cache.set(
      caminho,
      fetch(caminho).then((r) => {
        if (!r.ok) throw new Error(`${caminho}: ${r.status}`);
        return r.json();
      }),
    );
  }
  try {
    return await cache.get(caminho);
  } catch (erro) {
    cache.delete(caminho);
    throw erro;
  }
}

export async function carregarBase() {
  for (const pasta of ['dados', 'dados-exemplo']) {
    try {
      const meta = await json(`./${pasta}/meta.json`);
      const coletores = await json(`./${pasta}/coletores.json`);
      return { pasta, meta, coletores };
    } catch {
      continue;
    }
  }
  throw new Error('sem dados');
}

export function recomendacao(pasta, objetivo, familia) {
  return json(`./${pasta}/recomendacoes/${objetivo}_${familia}.json`);
}

export function resumoProjetos(pasta) {
  return json(`./${pasta}/projetos.json`);
}

export function peersDoColetor(pasta, id) {
  return json(`./${pasta}/peers/${id}.json`);
}

export function comparacoes(pasta, id) {
  return json(`./${pasta}/comparar/${id}.json`);
}
