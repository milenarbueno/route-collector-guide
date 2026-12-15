import * as Plot from '@observablehq/plot';
import { iniciar, t } from '../comum.js';
import { carregarBase, resumoProjetos } from '../dados.js';
import { data as fData, numero, pct } from '../formato.js';
import { icone, PROJETOS } from '../projetos.js';

const OBJETIVOS = ['links', 'prefixos', 'origens', 'ases'];
const FAMILIAS = [
  ['v4', 'IPv4'],
  ['v6', 'IPv6'],
];
let base = null;
let dados = null;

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

function nomeProjeto(p) {
  return t(`proj.${p}`);
}

function cobertura(obj, fam, conjunto) {
  const r = dados[obj]?.[fam];
  if (!r) return null;
  let n = 0;
  for (const [regiao, qtd] of Object.entries(r.regioes)) {
    if (regiao.split('+').some((p) => conjunto.includes(p))) n += qtd;
  }
  return n / r.total;
}

function figura(titulo, grafico, descricao) {
  grafico.setAttribute('role', 'img');
  grafico.setAttribute('aria-label', descricao);
  return el('figure', { class: 'grafico-pequeno' }, el('figcaption', {}, titulo), grafico);
}

function desenharEntrega() {
  const s = dados.sessoes;
  const tabela = document.querySelector('#tab-entrega');
  if (!s) {
    tabela.replaceChildren(el('caption', {}, t('ficha.indisponivel')));
    return;
  }
  const cab = el(
    'tr',
    {},
    el('th', { scope: 'col' }, t('tab.projeto')),
    el('th', { scope: 'col' }, ''),
    ...[t('proj.coletores_rotas'), t('ficha.sessoes'), t('ficha.ases_peer'), t('ficha.sessoes_full')].map((x) =>
      el('th', { scope: 'col', class: 'num' }, x),
    ),
  );
  const corpo = el('tbody');
  for (const p of PROJETOS) {
    FAMILIAS.forEach(([fam, nomeFam], i) => {
      const d = s[p][fam];
      const linha = el('tr', { class: i === 0 ? 'inicio-grupo' : '' });
      if (i === 0) linha.append(el('th', { scope: 'rowgroup', rowSpan: 2 }, el('span', { class: 'nome-projeto' }, icone(p), nomeProjeto(p))));
      linha.append(
        el('td', {}, nomeFam),
        el('td', { class: 'num m' }, numero(d.coletores)),
        el('td', { class: 'num m' }, p === 'pch' ? t('proj.pch_sessao') : numero(d.sessoes)),
        el('td', { class: 'num m' }, d.ases_peer == null ? '–' : numero(d.ases_peer)),
        el('td', { class: 'num m' }, numero(d.sessoes_full)),
      );
      corpo.append(linha);
    });
  }
  tabela.replaceChildren(el('caption', { class: 'visualmente-oculto' }, t('proj.entrega')), el('thead', {}, cab), corpo);
}

function desenharSozinho() {
  const alvo = document.querySelector('#graf-sozinho');
  const largura = Math.max(300, (alvo.clientWidth || 900) / 2 - 16);
  const cores = PROJETOS.map((p) => cor(`--${p}`));
  const figs = FAMILIAS.map(([fam, nomeFam]) => {
    const linhas = [];
    for (const o of OBJETIVOS) {
      const r = dados[o]?.[fam];
      if (!r) continue;
      for (const p of PROJETOS) linhas.push({ objetivo: t(`obj.${o}`), projeto: nomeProjeto(p), chave: p, v: r.por_projeto[p] / r.total });
    }
    const g = Plot.plot({
      width: largura,
      height: 300,
      marginLeft: 130,
      marginRight: 56,
      style: { background: 'transparent', color: 'currentColor', fontFamily: 'inherit', fontSize: '12px' },
      x: { domain: [0, 1], tickFormat: (d) => `${Math.round(d * 100)}%`, label: null, grid: true },
      y: { label: null, domain: PROJETOS.map(nomeProjeto), axis: null },
      fy: { label: null, domain: OBJETIVOS.map((o) => t(`obj.${o}`)) },
      color: { domain: PROJETOS.map(nomeProjeto), range: cores },
      marks: [
        Plot.barX(linhas, { x: 'v', y: 'projeto', fy: 'objetivo', fill: 'projeto', inset: 1 }),
        Plot.text(linhas, { x: 'v', y: 'projeto', fy: 'objetivo', text: (d) => pct(d.v), textAnchor: 'start', dx: 4, fill: 'currentColor' }),
      ],
    });
    const descricao = linhas.map((d) => `${d.objetivo}, ${d.projeto}: ${pct(d.v)}`).join('; ');
    return figura(nomeFam, g, descricao);
  });
  alvo.replaceChildren(...figs);

  const cab = el('tr', {}, el('th', { scope: 'col' }, t('proj.metrica')), el('th', { scope: 'col' }, ''), ...PROJETOS.map((p) => el('th', { scope: 'col', class: 'num' }, nomeProjeto(p))));
  const corpo = el('tbody');
  for (const o of OBJETIVOS) {
    FAMILIAS.forEach(([fam, nomeFam]) => {
      const r = dados[o]?.[fam];
      if (!r) return;
      corpo.append(el('tr', {}, el('th', { scope: 'row' }, t(`obj.${o}`)), el('td', {}, nomeFam), ...PROJETOS.map((p) => el('td', { class: 'num m' }, pct(r.por_projeto[p] / r.total)))));
    });
  }
  document.querySelector('#tab-sozinho').replaceChildren(el('thead', {}, cab), corpo);
}

function categoriasConcordam() {
  return [
    { chave: 'tres', nome: t('proj.tres'), cor: '#A7B0BC' },
    { chave: 'dois', nome: t('proj.dois'), cor: '#5E6773', claro: true },
    ...PROJETOS.map((p) => ({ chave: p, nome: t('proj.so').replace('{p}', nomeProjeto(p).replace('RIPE ', '')), cor: cor(`--${p}`) })),
  ];
}

function legenda(alvo, categorias) {
  alvo.replaceChildren(
    ...categorias.map((c) => {
      const marca = el('span', { class: 'amostra' });
      marca.style.background = c.cor;
      return el('span', {}, marca, c.nome);
    }),
  );
}

function desenharConcordam() {
  const cats = categoriasConcordam();
  legenda(document.querySelector('#leg-concordam'), cats);
  const alvo = document.querySelector('#graf-concordam');
  const largura = Math.max(300, (alvo.clientWidth || 900) / 2 - 16);
  const figs = FAMILIAS.map(([fam, nomeFam]) => {
    const linhas = [];
    for (const o of OBJETIVOS) {
      const r = dados[o]?.[fam];
      if (!r) continue;
      const soma = { tres: 0, dois: 0, ris: 0, routeviews: 0, pch: 0 };
      for (const [regiao, qtd] of Object.entries(r.regioes)) {
        const partes = regiao.split('+');
        if (partes.length === 3) soma.tres += qtd;
        else if (partes.length === 2) soma.dois += qtd;
        else soma[partes[0]] += qtd;
      }
      for (const c of cats) linhas.push({ objetivo: t(`obj.${o}`), categoria: c.nome, v: soma[c.chave] / r.total });
    }
    const g = Plot.plot({
      width: largura,
      height: 220,
      marginLeft: 130,
      style: { background: 'transparent', color: 'currentColor', fontFamily: 'inherit', fontSize: '12px' },
      x: { domain: [0, 1], tickFormat: (d) => `${Math.round(d * 100)}%`, label: null },
      y: { label: null, domain: OBJETIVOS.map((o) => t(`obj.${o}`)) },
      color: { domain: cats.map((c) => c.nome), range: cats.map((c) => c.cor) },
      marks: [
        Plot.barX(linhas, Plot.stackX({ x: 'v', y: 'objetivo', fill: 'categoria', order: cats.map((c) => c.nome), inset: 0.5 })),
        ...[false, true].map((claro) =>
          Plot.text(
            linhas.map((d) => ({ ...d, mostrar: d.v >= 0.08 && !!cats.find((c) => c.nome === d.categoria).claro === claro })),
            Plot.stackX({
              x: 'v',
              y: 'objetivo',
              z: 'categoria',
              order: cats.map((c) => c.nome),
              text: (d) => (d.mostrar ? pct(d.v) : ''),
              fill: claro ? '#F2F4F7' : '#0c0e10',
            }),
          ),
        ),
      ],
    });
    const descricao = linhas.map((d) => `${d.objetivo}, ${d.categoria}: ${pct(d.v)}`).join('; ');
    return figura(nomeFam, g, descricao);
  });
  alvo.replaceChildren(...figs);
}

function desenharPeers() {
  const r = dados.sessoes?.peers_ris_routeviews;
  const alvo = document.querySelector('#graf-peers');
  if (!r) {
    alvo.replaceChildren(el('p', { class: 'indisponivel' }, t('ficha.indisponivel')));
    return;
  }
  const cats = [
    { chave: 'so_ris', nome: t('proj.so_ris'), cor: cor('--ris') },
    { chave: 'ambos', nome: t('proj.ambos'), cor: '#A7B0BC' },
    { chave: 'so_routeviews', nome: t('proj.so_rv'), cor: cor('--routeviews') },
  ];
  legenda(document.querySelector('#leg-peers'), cats);
  const linhas = [];
  for (const [fam, nomeFam] of FAMILIAS) {
    const total = cats.reduce((s, c) => s + r[fam][c.chave], 0) || 1;
    for (const c of cats) linhas.push({ familia: nomeFam, categoria: c.nome, n: r[fam][c.chave], v: r[fam][c.chave] / total });
  }
  const g = Plot.plot({
    width: Math.max(320, alvo.clientWidth || 900),
    height: 110,
    marginLeft: 50,
    style: { background: 'transparent', color: 'currentColor', fontFamily: 'inherit', fontSize: '12px' },
    x: { domain: [0, 1], tickFormat: (d) => `${Math.round(d * 100)}%`, label: null },
    y: { label: null, domain: FAMILIAS.map((f) => f[1]) },
    color: { domain: cats.map((c) => c.nome), range: cats.map((c) => c.cor) },
    marks: [
      Plot.barX(linhas, Plot.stackX({ x: 'v', y: 'familia', fill: 'categoria', order: cats.map((c) => c.nome), inset: 0.5 })),
      Plot.text(
        linhas.filter((d) => d.v >= 0.1),
        Plot.stackX({ x: 'v', y: 'familia', z: 'categoria', order: cats.map((c) => c.nome), text: (d) => `${numero(d.n)} (${pct(d.v)})`, fill: '#0c0e10' }),
      ),
    ],
  });
  g.setAttribute('role', 'img');
  g.setAttribute('aria-label', linhas.map((d) => `${d.familia}, ${d.categoria}: ${numero(d.n)} (${pct(d.v)})`).join('; '));
  alvo.replaceChildren(g);
}

function desenharJuntar() {
  const o = document.querySelector('#metrica').value;
  const grupos = [
    { nome: nomeProjeto('ris'), conj: ['ris'] },
    { nome: nomeProjeto('routeviews'), conj: ['routeviews'] },
    { nome: nomeProjeto('pch'), conj: ['pch'] },
    { nome: t('proj.ris_rv'), conj: ['ris', 'routeviews'] },
    { nome: t('proj.os_tres'), conj: [...PROJETOS] },
  ];
  const alvo = document.querySelector('#graf-juntar');
  const largura = Math.max(300, (alvo.clientWidth || 900) / 2 - 16);
  const figs = FAMILIAS.map(([fam, nomeFam]) => {
    const linhas = grupos.map((gr) => ({ grupo: gr.nome, v: cobertura(o, fam, gr.conj) ?? 0 }));
    const g = Plot.plot({
      width: largura,
      height: 200,
      marginLeft: 130,
      marginRight: 56,
      style: { background: 'transparent', color: 'currentColor', fontFamily: 'inherit', fontSize: '12px' },
      x: { domain: [0, 1], tickFormat: (d) => `${Math.round(d * 100)}%`, label: null, grid: true },
      y: { label: null, domain: grupos.map((gr) => gr.nome) },
      marks: [
        Plot.barX(linhas, { x: 'v', y: 'grupo', fill: 'currentColor', fillOpacity: 0.55, inset: 2 }),
        Plot.text(linhas, { x: 'v', y: 'grupo', text: (d) => pct(d.v), textAnchor: 'start', dx: 4, fill: 'currentColor' }),
      ],
    });
    return figura(nomeFam, g, linhas.map((d) => `${d.grupo}: ${pct(d.v)}`).join('; '));
  });
  alvo.replaceChildren(...figs);
  const v = (fam, conj) => cobertura(o, fam, conj) ?? 0;
  const melhor = (fam) => Math.max(v(fam, ['ris']), v(fam, ['routeviews']));
  const pontos = (a, b) => `${new Intl.NumberFormat(document.documentElement.lang, { maximumFractionDigits: 1 }).format((b - a) * 100)} p.p.`;
  document.querySelector('#resumo-juntar').textContent = t('proj.resumo_juntar')
    .replace('{a}', pct(melhor('v4')))
    .replace('{b}', pct(v('v4', ['ris', 'routeviews'])))
    .replace('{c}', pct(melhor('v6')))
    .replace('{d}', pct(v('v6', ['ris', 'routeviews'])))
    .replace('{m}', t(`obj.${o}_curto`))
    .replace('{e}', pontos(v('v4', ['ris', 'routeviews']), v('v4', PROJETOS)))
    .replace('{f}', pontos(v('v6', ['ris', 'routeviews']), v('v6', PROJETOS)));
}

function desenharTudo() {
  document.querySelector('#carimbo').textContent = `${t('assist.dados_de')} ${fData(base.meta.data_dos_dados)}, ${t('assist.versao_filtrada')}`;
  desenharEntrega();
  desenharSozinho();
  desenharConcordam();
  desenharPeers();
  desenharJuntar();
}

async function comecar() {
  iniciar('projetos');
  try {
    base = await carregarBase();
    dados = await resumoProjetos(base.pasta);
  } catch {
    document.querySelector('#erro-dados').hidden = false;
    return;
  }
  document.querySelector('#aviso-exemplo').hidden = !base.meta.exemplo;
  desenharTudo();
  document.querySelector('#metrica').addEventListener('input', desenharJuntar);
  document.addEventListener('bgplens:idioma', desenharTudo);
  new MutationObserver(desenharTudo).observe(document.documentElement, { attributes: true, attributeFilter: ['data-tema'] });
  let espera;
  new ResizeObserver(() => {
    clearTimeout(espera);
    espera = setTimeout(desenharTudo, 200);
  }).observe(document.querySelector('#graf-sozinho'));
}

comecar();
