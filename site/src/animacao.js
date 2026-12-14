const NS = 'http://www.w3.org/2000/svg';
const L = 960;
const A = 440;
const LIVRE = { x: 450, y: 270 };
const PASSO_MS = 800;

function sorteador(semente) {
  let s = semente >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function naAreaDoTexto(x, y) {
  return x < LIVRE.x && y < LIVRE.y;
}

export function montarRede() {
  const r = sorteador(20261101);
  const nos = [];
  let tentativas = 0;
  while (nos.length < 46 && tentativas < 20000) {
    tentativas++;
    const p = { x: 40 + r() * (L - 80), y: 30 + r() * (A - 60) };
    if (naAreaDoTexto(p.x, p.y)) continue;
    if (nos.every((q) => Math.hypot(p.x - q.x, p.y - q.y) > 60)) nos.push(p);
  }
  const chave = (a, b) => (a < b ? `${a}-${b}` : `${b}-${a}`);
  const enlaces = new Map();
  nos.forEach((p, i) => {
    const perto = nos
      .map((q, j) => [Math.hypot(p.x - q.x, p.y - q.y), j])
      .filter(([, j]) => j !== i)
      .sort((a, b) => a[0] - b[0]);
    const n = r() < 0.4 ? 4 : 3;
    for (const [, j] of perto.slice(0, n)) enlaces.set(chave(i, j), [i, j]);
  });
  const vizinhos = nos.map(() => []);
  for (const [a, b] of enlaces.values()) {
    vizinhos[a].push(b);
    vizinhos[b].push(a);
  }
  const visto = new Set([0]);
  const fila = [0];
  while (fila.length) {
    const a = fila.shift();
    for (const b of vizinhos[a]) {
      if (!visto.has(b)) {
        visto.add(b);
        fila.push(b);
      }
    }
  }
  for (let i = 0; i < nos.length; i++) {
    if (visto.has(i)) continue;
    const dist = (j) => Math.hypot(nos[i].x - nos[j].x, nos[i].y - nos[j].y);
    const j = [...visto].sort((a, b) => dist(a) - dist(b))[0];
    enlaces.set(chave(i, j), [i, j]);
    vizinhos[i].push(j);
    vizinhos[j].push(i);
    visto.add(i);
  }
  const lista = [...enlaces.values()];
  const indice = new Map(lista.map(([a, b], k) => [chave(a, b), k]));

  function arvore(peer, profundidade) {
    const pai = new Map([[peer, null]]);
    const nivel = new Map([[peer, 0]]);
    const f = [peer];
    while (f.length) {
      const a = f.shift();
      if (nivel.get(a) >= profundidade) continue;
      for (const b of vizinhos[a]) {
        if (pai.has(b)) continue;
        pai.set(b, a);
        nivel.set(b, nivel.get(a) + 1);
        f.push(b);
      }
    }
    const vistos = new Set();
    for (const [b, a] of pai) if (a !== null) vistos.add(indice.get(chave(a, b)));
    return vistos;
  }

  const porDistancia = (x, y) =>
    nos.map((p, i) => [Math.hypot(p.x - x, p.y - y), i]).sort((a, b) => a[0] - b[0])[0][1];
  const plano = [
    { projeto: 'ris', nome: 'A', alvo: [600, 90], prof: 99 },
    { projeto: 'routeviews', nome: 'B', alvo: [160, 360], prof: 99 },
    { projeto: 'pch', nome: 'C', alvo: [520, 300], prof: 2 },
    { projeto: 'ris', nome: 'D', alvo: [880, 330], prof: 99 },
    { projeto: 'routeviews', nome: 'E', alvo: [820, 80], prof: 99 },
    { projeto: 'pch', nome: 'F', alvo: [330, 290], prof: 2 },
  ];
  const coletores = plano.map((c) => {
    const peer = porDistancia(...c.alvo);
    const ref = nos[peer];
    const dx = ref.x < L / 2 ? -38 : 38;
    let x = Math.min(L - 16, Math.max(16, ref.x + dx));
    let y = Math.min(A - 16, Math.max(16, ref.y - 28));
    if (naAreaDoTexto(x, y)) y = LIVRE.y + 20;
    return { ...c, peer, vistos: arvore(peer, c.prof), x, y };
  });
  return { nos, lista, coletores };
}

function linha(x1, y1, x2, y2, classe) {
  const l = document.createElementNS(NS, 'line');
  l.setAttribute('x1', x1);
  l.setAttribute('y1', y1);
  l.setAttribute('x2', x2);
  l.setAttribute('y2', y2);
  l.setAttribute('class', classe);
  return l;
}

export function animar({ palco, pausa, textos }) {
  const { nos, lista, coletores } = montarRede();
  const svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('viewBox', `0 0 ${L} ${A}`);
  svg.setAttribute('aria-hidden', 'true');
  svg.classList.add('rede');
  const gEnlaces = document.createElementNS(NS, 'g');
  const gNos = document.createElementNS(NS, 'g');
  const linhas = lista.map(([a, b]) => linha(nos[a].x, nos[a].y, nos[b].x, nos[b].y, 'rede-enlace'));
  gEnlaces.append(...linhas);
  const pontos = nos.map((p) => {
    const c = document.createElementNS(NS, 'circle');
    c.setAttribute('cx', p.x);
    c.setAttribute('cy', p.y);
    c.setAttribute('r', 3);
    c.setAttribute('class', 'rede-no');
    return c;
  });
  gNos.append(...pontos);
  const nosAcesos = new Set();
  svg.append(gEnlaces, gNos);
  palco.append(svg);

  let passo = 0;
  let timer = null;
  let pausado = false;
  let visivel = true;

  function pintar() {
    const acesos = new Set();
    for (let i = 0; i < passo; i++) for (const e of coletores[i].vistos) acesos.add(e);
    const ultimo = passo > 0 ? coletores[passo - 1] : null;
    nosAcesos.clear();
    for (const k of acesos) for (const n of lista[k]) nosAcesos.add(n);
    pontos.forEach((c, i) => c.classList.toggle('aceso', nosAcesos.has(i)));
    linhas.forEach((l, k) => {
      l.classList.toggle('aceso', acesos.has(k));
      const novo = ultimo !== null && ultimo.vistos.has(k);
      l.classList.toggle('novo', novo);
      if (novo) l.dataset.projeto = ultimo.projeto;
    });
  }

  function agendar() {
    clearTimeout(timer);
    if (pausado || !visivel) return;
    const espera = passo >= coletores.length ? 2800 : passo === 0 ? 900 : 1400;
    timer = setTimeout(() => {
      passo = passo >= coletores.length ? 0 : passo + 1;
      pintar();
      agendar();
    }, espera);
  }

  function rotulo() {
    pausa.textContent = pausado ? textos.retomar() : textos.pausar();
    pausa.setAttribute('aria-pressed', String(pausado));
  }

  const reduzir = matchMedia('(prefers-reduced-motion: reduce)');
  function preferencia() {
    pausa.disabled = reduzir.matches;
    if (reduzir.matches) {
      pausado = true;
      passo = coletores.length;
      pintar();
      clearTimeout(timer);
    }
  }

  function alternarPausa() {
    pausado = !pausado;
    rotulo();
    agendar();
  }
  pausa.addEventListener('click', alternarPausa);
  svg.addEventListener('click', alternarPausa);
  reduzir.addEventListener('change', () => {
    pausado = reduzir.matches;
    preferencia();
    rotulo();
    agendar();
  });
  new IntersectionObserver(([e]) => {
    visivel = e.isIntersecting;
    agendar();
  }).observe(svg);
  document.addEventListener('visibilitychange', () => {
    visivel = !document.hidden;
    agendar();
  });
  document.addEventListener('bgplens:idioma', rotulo);

  preferencia();
  rotulo();
  pintar();
  agendar();
}
