import 'maplibre-gl/dist/maplibre-gl.css';
import * as maplibregl from 'maplibre-gl';
import urlTrabalhador from 'maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url';
import { feature, mesh } from 'topojson-client';
import mundo from 'world-atlas/countries-110m.json';
import { idioma, iniciar, t } from '../comum.js';
import { carregarBase } from '../dados.js';
import { data as fData, gb, numero } from '../formato.js';
import { icone, PROJETOS } from '../projetos.js';

const PADRAO = { proj: [...PROJETOS], cont: 'todos', tipo: 'todos' };
const form = document.querySelector('#filtros');
let base = null;
let mapa = null;
let estado = lerUrl();
let camadaRotulos = null;
let rotulos = [];
const elementosRotulo = new Map();
let quadroPendente = false;
let marcadores = [];
let caixasMarcadores = [];
let popupAberto = null;
let pronto = false;
const reduzirMovimento = matchMedia('(prefers-reduced-motion: reduce)').matches;
const nomesPaises = new Map();

function nomePais(codigo) {
  const lang = idioma() === 'pt' ? 'pt-BR' : 'en';
  if (!nomesPaises.has(lang)) {
    try {
      nomesPaises.set(lang, new Intl.DisplayNames([lang], { type: 'region' }));
    } catch {
      nomesPaises.set(lang, null);
    }
  }
  try {
    return nomesPaises.get(lang)?.of(codigo) || codigo;
  } catch {
    return codigo;
  }
}

function lerUrl() {
  const q = new URLSearchParams(location.search);
  const e = { ...PADRAO };
  const proj = (q.get('proj') || '').split(',').filter((p) => PROJETOS.includes(p));
  if (proj.length) e.proj = PROJETOS.filter((p) => proj.includes(p));
  if (['todos', 'AF', 'AS', 'EU', 'NA', 'OC', 'SA'].includes(q.get('cont'))) e.cont = q.get('cont');
  if (['todos', 'ixp', 'multihop'].includes(q.get('tipo'))) e.tipo = q.get('tipo');
  return e;
}

function escreverUrl() {
  const q = new URLSearchParams(location.search);
  if (estado.proj.join() === PADRAO.proj.join()) q.delete('proj');
  else q.set('proj', estado.proj.join(','));
  for (const k of ['cont', 'tipo']) {
    if (estado[k] === PADRAO[k]) q.delete(k);
    else q.set(k, estado[k]);
  }
  history.replaceState(null, '', `${location.pathname}${q.toString() ? `?${q}` : ''}`);
}

function preencherForm() {
  form.querySelectorAll('input[name=proj]').forEach((i) => {
    i.checked = estado.proj.includes(i.value);
  });
  form.querySelector('#cont').value = estado.cont;
  form.querySelector(`input[name=tipo][value=${estado.tipo}]`).checked = true;
}

function lerForm() {
  const proj = [...form.querySelectorAll('input[name=proj]:checked')].map((i) => i.value);
  return {
    proj: proj.length ? proj : estado.proj,
    cont: form.querySelector('#cont').value,
    tipo: form.querySelector('input[name=tipo]:checked').value,
  };
}

function filtrados() {
  return base.coletores.filter(
    (c) =>
      estado.proj.includes(c.projeto) &&
      (estado.cont === 'todos' || c.continente === estado.cont) &&
      (estado.tipo === 'todos' || c.tipo === estado.tipo),
  );
}

function linkFicha(c) {
  const q = new URLSearchParams({ c: `${c.projeto}/${c.nome}` });
  const lang = new URLSearchParams(location.search).get('lang');
  if (lang) q.set('lang', lang);
  return `./coletor.html?${q}`;
}

function el(tag, props = {}, ...filhos) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (k === 'class') e.className = v;
    else if (k.startsWith('data-') || k.startsWith('aria-')) e.setAttribute(k, v);
    else e[k] = v;
  }
  e.append(...filhos.filter((f) => f !== null && f !== undefined));
  return e;
}

function cor(nome) {
  return getComputedStyle(document.documentElement).getPropertyValue(nome).trim();
}

function corrigirPoligono(poligono) {
  const cruza = poligono.some((anel) => anel.some((p, i) => i > 0 && Math.abs(p[0] - anel[i - 1][0]) > 180));
  if (!cruza) return poligono;
  const movido = poligono.map((anel) => anel.map(([x, y]) => [x < 0 ? x + 360 : x, y]));
  const xs = movido.flat().map((p) => p[0]);
  return Math.max(...xs) - Math.min(...xs) < 180 ? movido : null;
}

function terraFirme() {
  const paises = feature(mundo, mundo.objects.countries).features.filter((f) => f.properties?.name !== 'Antarctica');
  return {
    type: 'FeatureCollection',
    features: paises.map((f) => {
      const g = f.geometry;
      const lista = g.type === 'Polygon' ? [g.coordinates] : g.coordinates;
      return { type: 'Feature', properties: {}, geometry: { type: 'MultiPolygon', coordinates: lista.map(corrigirPoligono).filter(Boolean) } };
    }),
  };
}

function fronteiras() {
  const g = mesh(mundo, mundo.objects.countries, (a, b) => a !== b);
  const linhas = [];
  for (const linha of g.coordinates) {
    let atual = [linha[0]];
    for (let i = 1; i < linha.length; i++) {
      if (Math.abs(linha[i][0] - linha[i - 1][0]) > 180) {
        if (atual.length > 1) linhas.push(atual);
        atual = [];
      }
      atual.push(linha[i]);
    }
    if (atual.length > 1) linhas.push(atual);
  }
  return { type: 'MultiLineString', coordinates: linhas };
}

function estiloMapa() {
  return {
    version: 8,
    sources: {
      terra: { type: 'geojson', data: terraFirme(), attribution: 'Natural Earth' },
      fronteiras: { type: 'geojson', data: fronteiras() },
    },
    layers: [
      { id: 'fundo', type: 'background', paint: { 'background-color': cor('--fundo') } },
      { id: 'terra', type: 'fill', source: 'terra', paint: { 'fill-color': cor('--elevado') } },
      {
        id: 'fronteiras',
        type: 'line',
        source: 'fronteiras',
        paint: { 'line-color': cor('--borda'), 'line-width': ['interpolate', ['linear'], ['zoom'], 1, 0.5, 5, 1.2] },
      },
    ],
  };
}

function aplicarCores() {
  if (!mapa?.isStyleLoaded()) return;
  mapa.setPaintProperty('fundo', 'background-color', cor('--fundo'));
  mapa.setPaintProperty('terra', 'fill-color', cor('--elevado'));
  mapa.setPaintProperty('fronteiras', 'line-color', cor('--borda'));
}

function criarMapa() {
  try {
    maplibregl.setWorkerUrl(urlTrabalhador);
    mapa = new maplibregl.Map({
      container: 'mapa',
      style: estiloMapa(),
      center: [10, 20],
      zoom: 0.9,
      minZoom: 0.5,
      maxZoom: 7,
      renderWorldCopies: false,
      attributionControl: { compact: true },
    });
  } catch (erro) {
    console.error(erro);
    document.querySelector('#mapa-erro').hidden = false;
    document.querySelector('#mapa').hidden = true;
    return;
  }
  mapa.addControl(new maplibregl.NavigationControl({ showCompass: false }), 'top-right');
  camadaRotulos = el('div', { class: 'rotulos-mapa', 'aria-hidden': 'true' });
  mapa.getContainer().append(camadaRotulos);
  mapa.on('load', () => {
    pronto = true;
    desenharMapa(false);
  });
  mapa.on('move', agendarRotulos);
  new MutationObserver(aplicarCores).observe(document.documentElement, { attributes: true, attributeFilter: ['data-tema'] });
}

function cidadesFiltradas() {
  const cidades = new Map();
  for (const c of filtrados()) {
    if (c.lat == null || c.lon == null) continue;
    const chave = `${c.pais}|${c.cidade}`;
    if (!cidades.has(chave)) cidades.set(chave, { cidade: c.cidade, pais: c.pais, lat: c.lat, lon: c.lon, coletores: [] });
    cidades.get(chave).coletores.push(c);
  }
  return [...cidades.values()];
}

function textoContagem(n) {
  return n === 1 ? t('explorar.contagem_1') : t('explorar.contagem').replace('{n}', numero(n));
}

function conteudoCidade(cid) {
  const lista = [...cid.coletores].sort(
    (a, b) => PROJETOS.indexOf(a.projeto) - PROJETOS.indexOf(b.projeto) || a.nome.localeCompare(b.nome),
  );
  return el(
    'div',
    { class: 'popup' },
    el('strong', {}, `${cid.cidade}, ${nomePais(cid.pais)}`),
    el('span', { class: 'ajuda' }, textoContagem(lista.length)),
    el(
      'ul',
      { class: 'popup-lista' },
      ...lista.map((c) =>
        el('li', {}, icone(c.projeto), el('a', { class: 'm', href: linkFicha(c) }, c.nome), el('span', { class: 'ajuda' }, t(`tipo.${c.tipo}`))),
      ),
    ),
  );
}

function desenharMarcadores() {
  for (const m of marcadores) m.remove();
  marcadores = [];
  caixasMarcadores = [];
  popupAberto?.remove();
  for (const cid of cidadesFiltradas()) {
    const n = cid.coletores.length;
    const tam = Math.round(22 + Math.min(18, Math.sqrt(n - 1) * 4));
    const botao = el(
      'button',
      { type: 'button', class: 'marcador-cidade m', 'aria-label': `${cid.cidade}, ${nomePais(cid.pais)}: ${textoContagem(n)}` },
      String(n),
    );
    caixasMarcadores.push({ lon: cid.lon, lat: cid.lat, r: tam / 2 + 2 });
    botao.style.width = `${tam}px`;
    botao.style.height = `${tam}px`;
    const popup = new maplibregl.Popup({ closeButton: true, maxWidth: '18rem', offset: tam / 2 + 4 }).setDOMContent(conteudoCidade(cid));
    popup.on('open', () => {
      popupAberto = popup;
    });
    marcadores.push(new maplibregl.Marker({ element: botao }).setLngLat([cid.lon, cid.lat]).setPopup(popup).addTo(mapa));
  }
}

function montarRotulos() {
  const lista = filtrados().filter((c) => c.lat != null && c.lon != null);
  const paises = new Map();
  const cidades = new Map();
  for (const c of lista) {
    const p = paises.get(c.pais) || { n: 0, lat: 0, lon: 0 };
    p.n += 1;
    p.lat += c.lat;
    p.lon += c.lon;
    paises.set(c.pais, p);
    const chave = `${c.pais}|${c.cidade}`;
    const q = cidades.get(chave) || { n: 0, lat: c.lat, lon: c.lon, nome: c.cidade };
    q.n += 1;
    cidades.set(chave, q);
  }
  rotulos = [
    ...[...paises.entries()]
      .sort((a, b) => b[1].n - a[1].n)
      .map(([cod, p]) => ({ chave: `p:${cod}`, texto: nomePais(cod), lon: p.lon / p.n, lat: p.lat / p.n, classe: 'rot-pais', min: 0 })),
    ...[...cidades.entries()]
      .sort((a, b) => b[1].n - a[1].n)
      .map(([ch, q]) => ({ chave: `c:${ch}`, texto: q.nome, lon: q.lon, lat: q.lat, classe: 'rot-cidade', min: 3 })),
  ];
  for (const [chave, e] of elementosRotulo) {
    e.remove();
    elementosRotulo.delete(chave);
  }
  posicionarRotulos();
}

function agendarRotulos() {
  if (quadroPendente) return;
  quadroPendente = true;
  requestAnimationFrame(() => {
    quadroPendente = false;
    posicionarRotulos();
  });
}

function posicionarRotulos() {
  if (!mapa || !camadaRotulos) return;
  const z = mapa.getZoom();
  const larg = camadaRotulos.clientWidth;
  const alt = camadaRotulos.clientHeight;
  const ocupados = caixasMarcadores.map((m) => {
    const p = mapa.project([m.lon, m.lat]);
    return [p.x - m.r, p.y - m.r, p.x + m.r, p.y + m.r];
  });
  for (const r of rotulos) {
    let e = elementosRotulo.get(r.chave);
    if (!e) {
      e = el('span', { class: r.classe }, r.texto);
      camadaRotulos.append(e);
      elementosRotulo.set(r.chave, e);
    }
    const p = mapa.project([r.lon, r.lat]);
    const w = e.offsetWidth;
    const h = e.offsetHeight;
    const x = r.classe === 'rot-pais' ? p.x - w / 2 : p.x + 22;
    const y = r.classe === 'rot-pais' ? p.y - h - 22 : p.y - h / 2;
    const caixa = [x - 4, y - 2, x + w + 4, y + h + 2];
    const cabe = z >= r.min && x >= 0 && y >= 0 && x + w <= larg && y + h <= alt;
    const livre = cabe && ocupados.every((o) => caixa[2] < o[0] || caixa[0] > o[2] || caixa[3] < o[1] || caixa[1] > o[3]);
    e.hidden = !livre;
    if (livre) {
      e.style.transform = `translate(${Math.round(x)}px, ${Math.round(y)}px)`;
      ocupados.push(caixa);
    }
  }
}

function enquadrar() {
  const lista = filtrados().filter((c) => c.lat != null && c.lon != null);
  if (!lista.length) return;
  const lons = lista.map((c) => c.lon);
  const lats = lista.map((c) => c.lat);
  mapa.fitBounds(
    [
      [Math.min(...lons), Math.min(...lats)],
      [Math.max(...lons), Math.max(...lats)],
    ],
    { padding: 60, maxZoom: 4, duration: reduzirMovimento ? 0 : 600 },
  );
}

function desenharMapa(mover = true) {
  if (!pronto) return;
  desenharMarcadores();
  montarRotulos();
  if (mover) enquadrar();
}

function desenharTabela() {
  const lista = filtrados().sort(
    (a, b) => PROJETOS.indexOf(a.projeto) - PROJETOS.indexOf(b.projeto) || a.nome.localeCompare(b.nome),
  );
  const cab = el(
    'tr',
    {},
    ...[
      [t('tab.coletor')],
      [t('tab.projeto')],
      [t('tab.local')],
      [t('tab.tipo')],
      [t('tab.sessoes'), true],
      [t('tab.volume'), true],
    ].map(([txt, num]) => el('th', { scope: 'col', class: num ? 'num' : '' }, txt)),
  );
  const corpo = el('tbody');
  for (const c of lista) {
    const sessoes = c.sessoes_v4 == null ? '–' : `${numero(c.sessoes_v4)} / ${numero(c.sessoes_v6 ?? 0)}`;
    corpo.append(
      el(
        'tr',
        {},
        el('th', { scope: 'row' }, el('a', { class: 'm', href: linkFicha(c) }, c.nome)),
        el('td', {}, el('span', { class: 'nome-projeto' }, icone(c.projeto), t(`proj.${c.projeto}`))),
        el('td', {}, `${c.cidade}, ${nomePais(c.pais)}`),
        el('td', {}, t(`tipo.${c.tipo}`)),
        el('td', { class: 'num m' }, sessoes),
        el('td', { class: 'num m' }, c.tamanho_mb == null ? '–' : gb(c.tamanho_mb)),
      ),
    );
  }
  if (!lista.length) corpo.append(el('tr', {}, el('td', { colSpan: 6 }, t('explorar.vazio'))));
  document.querySelector('#lista').replaceChildren(el('caption', { class: 'visualmente-oculto' }, t('explorar.tabela')), el('thead', {}, cab), corpo);
  const n = lista.length;
  document.querySelector('#contagem').textContent = n === 1 ? t('explorar.contagem_1') : t('explorar.contagem').replace('{n}', numero(n));
  const semLocal = lista.filter((c) => c.lat == null || c.lon == null);
  const aviso = document.querySelector('#sem-local');
  aviso.hidden = !semLocal.length;
  aviso.textContent = t('explorar.sem_local')
    .replace('{n}', numero(semLocal.length))
    .replace('{lista}', semLocal.map((c) => c.nome).join(', '));
}

function atualizar() {
  preencherForm();
  escreverUrl();
  desenharTabela();
  desenharMapa();
}

async function comecar() {
  iniciar('explorar');
  try {
    base = await carregarBase();
  } catch {
    document.querySelector('#mapa-erro').hidden = false;
    return;
  }
  document.querySelector('#aviso-exemplo').hidden = !base.meta.exemplo;
  const carimbo = () => {
    document.querySelector('#carimbo').textContent = `${t('assist.dados_de')} ${fData(base.meta.data_dos_dados)}`;
  };
  carimbo();
  for (const p of PROJETOS) document.querySelector(`[data-projeto=${p}]`).replaceChildren(icone(p));
  form.addEventListener('input', () => {
    estado = lerForm();
    atualizar();
  });
  form.addEventListener('submit', (ev) => ev.preventDefault());
  document.addEventListener('bgplens:idioma', () => {
    carimbo();
    desenharTabela();
    if (pronto) {
      desenharMarcadores();
      montarRotulos();
    }
  });
  criarMapa();
  atualizar();
}

comecar();
