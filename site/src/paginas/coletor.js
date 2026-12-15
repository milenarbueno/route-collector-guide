import * as Plot from '@observablehq/plot';
import { feature } from 'topojson-client';
import mundo from 'world-atlas/countries-110m.json';
import { idioma, iniciar, t } from '../comum.js';
import { carregarBase, peersDoColetor, resumoProjetos } from '../dados.js';
import { data as fData, numero, pct } from '../formato.js';
import { icone } from '../projetos.js';

const terra = feature(mundo, mundo.objects.land);
let base = null;
let coletor = null;
let totais = null;
let peers = [];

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

function nomePais(codigo) {
  try {
    return new Intl.DisplayNames([idioma() === 'pt' ? 'pt-BR' : 'en'], { type: 'region' }).of(codigo) || codigo;
  } catch {
    return codigo;
  }
}

function desenharIdentidade() {
  const c = coletor;
  document.querySelector('#nome').textContent = c.nome;
  const itens = [
    el('li', {}, el('span', { class: 'nome-projeto' }, icone(c.projeto), t(`proj.${c.projeto}`))),
    el('li', {}, `${c.cidade}, ${nomePais(c.pais)}`),
    el('li', {}, t(`tipo.${c.tipo}`)),
  ];
  if (c.ixp) itens.push(el('li', {}, `${t('ficha.ixp')}: ${c.ixp}`));
  document.querySelector('#identidade').replaceChildren(...itens);
  document.querySelector('#carimbo').textContent = `${t('assist.dados_de')} ${fData(base.meta.data_dos_dados)}`;
  document.title = `${c.nome} · BGPLens`;
}

function desenharMiniMapa() {
  const alvo = document.querySelector('#mini-mapa');
  if (coletor.lat == null || coletor.lon == null) {
    alvo.replaceChildren();
    return;
  }
  const mapa = Plot.plot({
    width: 320,
    height: 170,
    margin: 0,
    projection: { type: 'equal-earth', rotate: [-coletor.lon, 0] },
    style: { background: 'transparent' },
    marks: [
      Plot.geo(terra, { fill: 'currentColor', fillOpacity: 0.12, stroke: 'currentColor', strokeOpacity: 0.25 }),
      Plot.dot([[coletor.lon, coletor.lat]], { r: 9, stroke: 'currentColor', strokeOpacity: 0.4 }),
      Plot.dot([[coletor.lon, coletor.lat]], { r: 4, fill: 'currentColor' }),
    ],
  });
  alvo.replaceChildren(mapa);
}

function celula(valor, total) {
  if (valor == null) return el('td', { class: 'num indisponivel' }, t('ficha.indisponivel'));
  const filhos = [el('span', { class: 'm' }, numero(valor))];
  if (total) filhos.push(el('small', {}, ` ${pct(valor / total)} ${t('ficha.do_total')}`));
  return el('td', { class: 'num' }, ...filhos);
}

function linha(rotulo, v4, v6, t4, t6) {
  return el('tr', {}, el('th', { scope: 'row' }, rotulo), celula(v4, t4), celula(v6, t6));
}

function desenharNumeros() {
  const c = coletor;
  const f = c.filtrado || {};
  const tot = (obj, fam) => totais?.[obj]?.[fam]?.total;
  const obj = (o, fam) => f[o]?.[fam];
  const corpo = el(
    'tbody',
    {},
    linha(t('ficha.sessoes'), c.sessoes_v4, c.sessoes_v6),
    linha(t('ficha.sessoes_full'), c.sessoes_full_v4, c.sessoes_full_v6),
    linha(t('ficha.ases_peer'), c.ases_peer_v4, c.ases_peer_v6),
    ...['prefixos', 'links', 'origens', 'ases'].map((o) =>
      linha(t(`obj.${o}`), obj(o, 'v4'), obj(o, 'v6'), tot(o, 'v4'), tot(o, 'v6')),
    ),
  );
  const exclusivos = el(
    'tbody',
    { class: 'grupo-exclusivos' },
    el('tr', {}, el('th', { scope: 'rowgroup', colSpan: 3, class: 'subtitulo' }, t('ficha.so_ele'))),
    ...['links', 'prefixos'].map((o) => linha(t(`obj.${o}`), f[o]?.exclusivos_v4, f[o]?.exclusivos_v6)),
  );
  document.querySelector('#numeros').replaceChildren(
    el('caption', { class: 'visualmente-oculto' }, t('ficha.numeros')),
    el('thead', {}, el('tr', {}, el('td', {}), el('th', { scope: 'col', class: 'num' }, 'IPv4'), el('th', { scope: 'col', class: 'num' }, 'IPv6'))),
    corpo,
    exclusivos,
  );
}

function desenharPeers() {
  const termo = document.querySelector('#busca').value.trim().toLowerCase();
  const lista = termo
    ? peers.filter((p) => [String(p[1]), p[2], p[3], nomePais(p[3] || 'ZZ')].some((x) => String(x).toLowerCase().includes(termo)))
    : peers;
  const cab = el(
    'tr',
    {},
    ...[
      [t('tab.as'), true],
      [t('tab.nome')],
      [t('tab.pais')],
      [t('tab.tipo_rede')],
      [t('tab.pref4'), true],
      [t('tab.pref6'), true],
      [t('tab.completa')],
      [t('tab.ip')],
    ].map(([txt, num]) => el('th', { scope: 'col', class: num ? 'num' : '' }, txt)),
  );
  const corpo = el('tbody');
  for (const [ip, asn, nome, pais, grupo, p4, p6, f4, f6] of lista) {
    const completa = [f4 ? 'IPv4' : null, f6 ? 'IPv6' : null].filter(Boolean).join(', ') || t('nao');
    corpo.append(
      el(
        'tr',
        {},
        el('th', { scope: 'row', class: 'num m' }, String(asn)),
        el('td', {}, nome || '–'),
        el('td', {}, pais ? nomePais(pais) : '–'),
        el('td', {}, grupo ? t(`grupo.${grupo}`) : '–'),
        el('td', { class: 'num m' }, numero(p4)),
        el('td', { class: 'num m' }, numero(p6)),
        el('td', {}, completa),
        el('td', { class: 'm' }, ip),
      ),
    );
  }
  if (!lista.length) corpo.append(el('tr', {}, el('td', { colSpan: 8 }, t('ficha.peers_vazio'))));
  document.querySelector('#peers').replaceChildren(el('caption', { class: 'visualmente-oculto' }, t('ficha.peers')), el('thead', {}, cab), corpo);
  document.querySelector('#peers-contagem').textContent = t('ficha.peers_contagem').replace('{n}', numero(lista.length));
}

function desenharBaixar() {
  document.querySelector('#urls').textContent = (coletor.ribs || []).join('\n');
}

async function copiarWget() {
  const urls = coletor.ribs || [];
  const comando = `wget -c \\\n  ${urls.join(' \\\n  ')}`;
  const status = document.querySelector('#copiar-status');
  try {
    await navigator.clipboard.writeText(comando);
    status.textContent = t('baixar.copiado');
  } catch {
    status.textContent = t('baixar.falhou');
    const pre = document.querySelector('#urls');
    pre.textContent = comando;
    getSelection().selectAllChildren(pre);
  }
}

function desenharTudo() {
  desenharIdentidade();
  desenharNumeros();
  desenharPeers();
}

async function comecar() {
  iniciar('coletor');
  try {
    base = await carregarBase();
  } catch {
    document.querySelector('#nao-encontrado').hidden = false;
    return;
  }
  document.querySelector('#aviso-exemplo').hidden = !base.meta.exemplo;
  const pedido = new URLSearchParams(location.search).get('c') || '';
  const [projeto, ...resto] = pedido.split('/');
  const nome = resto.join('/');
  coletor = base.coletores.find((c) => c.projeto === projeto && c.nome === nome);
  if (!coletor) {
    document.querySelector('#nao-encontrado').hidden = false;
    return;
  }
  document.querySelector('#ficha').hidden = false;
  document.querySelector('#nota-pch').hidden = coletor.projeto !== 'pch';
  try {
    totais = await resumoProjetos(base.pasta);
  } catch {
    totais = null;
  }
  try {
    peers = await peersDoColetor(base.pasta, coletor.id);
  } catch {
    peers = [];
  }
  desenharTudo();
  desenharMiniMapa();
  desenharBaixar();
  document.querySelector('#busca').addEventListener('input', desenharPeers);
  document.querySelector('#copiar-wget').addEventListener('click', copiarWget);
  document.addEventListener('bgplens:idioma', desenharTudo);
}

comecar();
