import { idioma, iniciar, t } from '../comum.js';
import { carregarBase, comparacoes } from '../dados.js';
import { data as fData, numero, pct } from '../formato.js';
import { icone, PROJETOS } from '../projetos.js';

const OBJETIVOS = ['links', 'prefixos', 'origens', 'ases'];
const FAMILIAS = [
  ['v4', 'IPv4'],
  ['v6', 'IPv6'],
];
let base = null;
let a = null;
let b = null;
let inter = null;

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

function chave(c) {
  return `${c.projeto}/${c.nome}`;
}

function achar(texto) {
  return base.coletores.find((c) => chave(c) === texto);
}

function nomePais(codigo) {
  try {
    return new Intl.DisplayNames([idioma() === 'pt' ? 'pt-BR' : 'en'], { type: 'region' }).of(codigo) || codigo;
  } catch {
    return codigo;
  }
}

function linkFicha(c) {
  const q = new URLSearchParams({ c: chave(c) });
  const lang = new URLSearchParams(location.search).get('lang');
  if (lang) q.set('lang', lang);
  return `./coletor.html?${q}`;
}

function preencherSelects() {
  for (const id of ['#sel-a', '#sel-b']) {
    const sel = document.querySelector(id);
    sel.replaceChildren(
      ...PROJETOS.map((p) =>
        el(
          'optgroup',
          { label: t(`proj.${p}`) },
          ...base.coletores
            .filter((c) => c.projeto === p)
            .sort((x, y) => x.nome.localeCompare(y.nome))
            .map((c) => el('option', { value: chave(c) }, c.nome)),
        ),
      ),
    );
  }
}

function lerUrl() {
  const q = new URLSearchParams(location.search);
  a = achar(q.get('a') || '') || base.coletores.find((c) => c.projeto === 'ris');
  b = achar(q.get('b') || '') || base.coletores.find((c) => c.projeto === 'routeviews');
}

function escreverUrl() {
  const q = new URLSearchParams(location.search);
  q.set('a', chave(a));
  q.set('b', chave(b));
  history.replaceState(null, '', `${location.pathname}?${q}`);
}

function identidade(c) {
  return [
    el('span', { class: 'nome-projeto' }, icone(c.projeto), t(`proj.${c.projeto}`)),
    el('span', {}, `${c.cidade}, ${nomePais(c.pais)}`),
    el('span', {}, t(`tipo.${c.tipo}`)),
    el('a', { href: linkFicha(c) }, t('comp.abrir_ficha')),
  ];
}

function valores(obj, fam) {
  const na = a.filtrado?.[obj]?.[fam];
  const nb = b.filtrado?.[obj]?.[fam];
  const ambos = inter?.[obj]?.[fam]?.[b.id];
  if (na == null || nb == null || ambos == null) return null;
  const uniao = na + nb - ambos;
  return { na, nb, ambos, soA: na - ambos, soB: nb - ambos, semelhanca: uniao ? ambos / uniao : 0, acrescenta: nb - ambos };
}

function barra(v, nomeFam) {
  const total = v.soA + v.ambos + v.soB || 1;
  const partes = [
    ['parte-a', t('comp.so_a'), v.soA],
    ['parte-ambos', t('comp.os_dois'), v.ambos],
    ['parte-b', t('comp.so_b'), v.soB],
  ];
  const faixa = el('div', { class: 'faixa', 'aria-hidden': 'true' });
  for (const [classe, , n] of partes) {
    const p = el('span', { class: classe });
    p.style.flexGrow = String(n / total);
    faixa.append(p);
  }
  const legenda = el(
    'ul',
    { class: 'faixa-legenda' },
    ...partes.map(([classe, nome, n]) => el('li', {}, el('span', { class: `amostra ${classe}` }), `${nome}: `, el('span', { class: 'm' }, numero(n)))),
    el('li', { class: 'semelhanca' }, `${t('comp.semelhanca')}: `, el('strong', { class: 'm' }, pct(v.semelhanca))),
  );
  return el('div', { class: 'linha-comparacao' }, el('p', { class: 'familia' }, nomeFam), faixa, legenda);
}

function desenhar() {
  document.querySelector('#id-a').replaceChildren(...identidade(a));
  document.querySelector('#id-b').replaceChildren(...identidade(b));
  const mesmo = a.id === b.id;
  document.querySelector('#aviso-mesmo').hidden = !mesmo;
  document.querySelector('#resultado').hidden = mesmo;
  if (mesmo) return;
  const obj = document.querySelector('#metrica').value;
  const linhas = FAMILIAS.map(([fam, nome]) => [fam, nome, valores(obj, fam)]);
  if (linhas.some(([, , v]) => !v)) {
    document.querySelector('#erro-dados').hidden = false;
    document.querySelector('#resultado').hidden = true;
    return;
  }
  document.querySelector('#erro-dados').hidden = true;
  document.querySelector('#barras').replaceChildren(...linhas.map(([, nome, v]) => barra(v, nome)));
  const [, , v4] = linhas[0];
  const [, , v6] = linhas[1];
  document.querySelector('#frase').textContent = t('comp.frase')
    .replace('{a}', a.nome)
    .replace('{b}', b.nome)
    .replace('{x4}', numero(v4.acrescenta))
    .replace('{x6}', numero(v6.acrescenta))
    .replace('{p4}', pct(v4.na ? v4.acrescenta / v4.na : 0))
    .replace('{p6}', pct(v6.na ? v6.acrescenta / v6.na : 0))
    .replace('{m}', t(`obj.${obj}_curto`));

  const cab = el(
    'tr',
    {},
    el('th', { scope: 'col' }, t('proj.metrica')),
    el('th', { scope: 'col' }, ''),
    ...['A', 'B', t('comp.os_dois'), t('comp.so_a'), t('comp.so_b'), t('comp.semelhanca')].map((x) => el('th', { scope: 'col', class: 'num' }, x)),
  );
  const corpo = el('tbody');
  for (const o of OBJETIVOS) {
    FAMILIAS.forEach(([fam, nome], i) => {
      const v = valores(o, fam);
      const linha = el('tr', { class: i === 0 ? 'inicio-grupo' : '' });
      if (i === 0) linha.append(el('th', { scope: 'rowgroup', rowSpan: 2 }, t(`obj.${o}`)));
      linha.append(el('td', {}, nome));
      if (!v) {
        linha.append(el('td', { colSpan: 6, class: 'indisponivel' }, t('ficha.indisponivel')));
      } else {
        linha.append(
          ...[v.na, v.nb, v.ambos, v.soA, v.soB].map((n) => el('td', { class: 'num m' }, numero(n))),
          el('td', { class: 'num m' }, pct(v.semelhanca)),
        );
      }
      corpo.append(linha);
    });
  }
  document.querySelector('#tab-comp').replaceChildren(
    el('caption', { class: 'visualmente-oculto' }, `${a.nome} × ${b.nome}`),
    el('thead', {}, cab),
    corpo,
  );
}

async function atualizar() {
  document.querySelector('#sel-a').value = chave(a);
  document.querySelector('#sel-b').value = chave(b);
  escreverUrl();
  try {
    inter = await comparacoes(base.pasta, a.id);
  } catch {
    inter = null;
  }
  desenhar();
}

async function comecar() {
  iniciar('comparar');
  try {
    base = await carregarBase();
  } catch {
    document.querySelector('#erro-dados').hidden = false;
    return;
  }
  document.querySelector('#aviso-exemplo').hidden = !base.meta.exemplo;
  const carimbo = () => {
    document.querySelector('#carimbo').textContent = `${t('assist.dados_de')} ${fData(base.meta.data_dos_dados)}, ${t('assist.versao_filtrada')}`;
  };
  carimbo();
  preencherSelects();
  lerUrl();
  document.querySelector('#sel-a').addEventListener('change', (ev) => {
    a = achar(ev.target.value);
    atualizar();
  });
  document.querySelector('#sel-b').addEventListener('change', (ev) => {
    b = achar(ev.target.value);
    atualizar();
  });
  document.querySelector('#trocar').addEventListener('click', () => {
    [a, b] = [b, a];
    atualizar();
  });
  document.querySelector('#metrica').addEventListener('input', desenhar);
  document.querySelector('#escolha').addEventListener('submit', (ev) => ev.preventDefault());
  document.addEventListener('bgplens:idioma', () => {
    carimbo();
    preencherSelects();
    document.querySelector('#sel-a').value = chave(a);
    document.querySelector('#sel-b').value = chave(b);
    desenhar();
  });
  atualizar();
}

comecar();
