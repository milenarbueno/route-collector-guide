import * as Plot from '@observablehq/plot';
import { iniciar, t } from '../comum.js';
import { carregarBase, recomendacao } from '../dados.js';
import { data as fData, gb, numero, pct } from '../formato.js';
import { icone, PROJETOS } from '../projetos.js';

const PADRAO = { obj: 'links', cont: 'todos', proj: [...PROJETOS], tipo: 'todos', lim: 'cobertura', val: 90, unica: false };
const CASOS = {
  topologia: { ...PADRAO },
  prefixos: { ...PADRAO, obj: 'prefixos' },
};
const LIMITES = {
  cobertura: { min: 1, max: 100, step: 1, un: 'lim.un_cobertura' },
  coletores: { min: 1, max: 100, step: 1, un: 'lim.un_coletores' },
  volume: { min: 0.1, max: 1000, step: 0.1, un: 'lim.un_volume' },
};
const LINHAS_INICIAIS = 10;

const form = document.querySelector('#criterios');
let base = null;
let estado = lerUrl();
let abertas = new Set();
let ultimo = null;
let geracao = 0;
let ultimoTotais = { v4: 1, v6: 1 };

function lerUrl() {
  const q = new URLSearchParams(location.search);
  const e = { ...PADRAO };
  if (['links', 'prefixos', 'origens', 'ases'].includes(q.get('obj'))) e.obj = q.get('obj');
  if (['todos', 'AF', 'AS', 'EU', 'NA', 'OC', 'SA'].includes(q.get('cont'))) e.cont = q.get('cont');
  const proj = (q.get('proj') || '').split(',').filter((p) => PROJETOS.includes(p));
  if (proj.length) e.proj = PROJETOS.filter((p) => proj.includes(p));
  if (['todos', 'ixp', 'multihop'].includes(q.get('tipo'))) e.tipo = q.get('tipo');
  if (q.get('lim') in LIMITES) e.lim = q.get('lim');
  const val = Number(q.get('val'));
  if (q.has('val') && Number.isFinite(val)) e.val = limitar(val, e.lim);
  else if (e.lim !== PADRAO.lim) e.val = e.lim === 'coletores' ? 10 : 5;
  e.unica = q.get('unica') === '1';
  return e;
}

function limitar(v, lim) {
  const { min, max } = LIMITES[lim];
  return Math.min(max, Math.max(min, v));
}

function escreverUrl() {
  const q = new URLSearchParams(location.search);
  for (const [k, v] of Object.entries(estado)) {
    const padrao = PADRAO[k];
    const igual = Array.isArray(v) ? v.join() === padrao.join() : v === padrao;
    if (igual) q.delete(k);
    else q.set(k, Array.isArray(v) ? v.join(',') : k === 'unica' ? '1' : String(v));
  }
  const url = `${location.pathname}${q.toString() ? `?${q}` : ''}`;
  history.replaceState(null, '', url);
}

function preencherForm() {
  form.querySelector(`input[name=obj][value=${estado.obj}]`).checked = true;
  form.querySelector('#cont').value = estado.cont;
  form.querySelectorAll('input[name=proj]').forEach((i) => {
    i.checked = estado.proj.includes(i.value);
  });
  form.querySelector(`input[name=tipo][value=${estado.tipo}]`).checked = true;
  form.querySelector(`input[name=lim][value=${estado.lim}]`).checked = true;
  const val = form.querySelector('#val');
  const { min, max, step } = LIMITES[estado.lim];
  Object.assign(val, { min, max, step });
  if (Number(val.value) !== estado.val) val.value = estado.val;
  form.querySelector('#val-un').textContent = t(LIMITES[estado.lim].un);
  form.querySelector('#unica').checked = estado.unica;
  document.querySelectorAll('.caso').forEach((b) => {
    const c = b.dataset.caso === 'regiao' ? { ...PADRAO, cont: estado.cont } : CASOS[b.dataset.caso];
    const igual =
      (b.dataset.caso !== 'regiao' || estado.cont !== 'todos') &&
      Object.keys(c)
        .filter((k) => k !== 'unica')
        .every((k) => (Array.isArray(c[k]) ? c[k].join() === estado[k].join() : c[k] === estado[k]));
    b.setAttribute('aria-pressed', String(igual));
  });
}

function lerForm(alvo) {
  const novo = { ...estado };
  novo.obj = form.querySelector('input[name=obj]:checked').value;
  novo.cont = form.querySelector('#cont').value;
  const proj = [...form.querySelectorAll('input[name=proj]:checked')].map((i) => i.value);
  const aviso = form.querySelector('#proj-aviso');
  if (proj.length) {
    novo.proj = proj;
    aviso.hidden = true;
  } else {
    aviso.hidden = false;
  }
  novo.tipo = form.querySelector('input[name=tipo]:checked').value;
  const lim = form.querySelector('input[name=lim]:checked').value;
  if (lim !== estado.lim) {
    novo.lim = lim;
    novo.val = lim === 'cobertura' ? 90 : lim === 'coletores' ? 10 : 5;
  } else if (alvo?.id === 'val') {
    const v = Number(form.querySelector('#val').value);
    if (Number.isFinite(v) && v > 0) novo.val = limitar(v, lim);
  }
  novo.unica = form.querySelector('#unica').checked;
  return novo;
}

function cortar(passos, coletores, fracao) {
  const sel = [];
  let volume = 0;
  for (const p of passos) {
    if (estado.lim === 'coletores' && sel.length >= estado.val) break;
    if (estado.lim === 'volume') {
      const mb = coletores[p[0]].tamanho_mb || 0;
      if (sel.length && volume + mb > estado.val * 1000) break;
      volume += mb;
    }
    sel.push(p);
    if (estado.lim === 'cobertura' && fracao(p) * 100 >= estado.val) break;
  }
  return sel;
}

async function calcular() {
  const chave = `${estado.cont}|${PROJETOS.filter((p) => estado.proj.includes(p)).join('+')}|${estado.tipo}`;
  const { pasta, coletores } = base;
  if (estado.unica) {
    const r = await recomendacao(pasta, estado.obj, 'ambas');
    const passos = r.listas[chave] || [];
    const f4 = (p) => p[3] / r.total_v4;
    const f6 = (p) => p[4] / r.total_v6;
    const sel = cortar(passos, coletores, (p) => Math.min(f4(p), f6(p)));
    return {
      unica: true,
      passos,
      sel,
      cob: { v4: sel.length ? f4(sel.at(-1)) : 0, v6: sel.length ? f6(sel.at(-1)) : 0 },
      max: { v4: passos.length ? f4(passos.at(-1)) : 0, v6: passos.length ? f6(passos.at(-1)) : 0 },
      serie: passos.map((p, i) => ({ n: i + 1, v4: f4(p) * 100, v6: f6(p) * 100 })),
    };
  }
  const [r4, r6] = await Promise.all([recomendacao(pasta, estado.obj, 'v4'), recomendacao(pasta, estado.obj, 'v6')]);
  const saida = { unica: false, listas: {}, cob: {}, max: {}, serie: [] };
  for (const [fam, r] of [
    ['v4', r4],
    ['v6', r6],
  ]) {
    const passos = r.listas[chave] || [];
    const f = (p) => p[2] / r.total;
    const sel = cortar(passos, coletores, f);
    saida.listas[fam] = { passos, sel, total: r.total };
    saida.cob[fam] = sel.length ? f(sel.at(-1)) : 0;
    saida.max[fam] = passos.length ? f(passos.at(-1)) : 0;
  }
  const n = Math.max(saida.listas.v4.passos.length, saida.listas.v6.passos.length);
  for (let i = 0; i < n; i++) {
    const p4 = saida.listas.v4.passos[i];
    const p6 = saida.listas.v6.passos[i];
    saida.serie.push({ n: i + 1, v4: p4 ? (p4[2] / r4.total) * 100 : null, v6: p6 ? (p6[2] / r6.total) * 100 : null });
  }
  return saida;
}

function escolhidos(res) {
  const ids = res.unica ? res.sel.map((p) => p[0]) : [...res.listas.v4.sel, ...res.listas.v6.sel].map((p) => p[0]);
  return [...new Set(ids)].map((id) => base.coletores[id]);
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

function nomeProjeto(projeto) {
  return el('span', { class: 'nome-projeto' }, icone(projeto), t(`proj.${projeto}`));
}

function cartao(titulo, valor, detalhe) {
  return el('div', { class: 'cartao painel' }, el('p', { class: 'rotulo' }, titulo), valor, detalhe);
}

function desenharCartoes(res, sel) {
  const volume = sel.reduce((s, c) => s + (c.tamanho_mb || 0), 0);
  const comp = el('ul', { class: 'composicao' });
  for (const p of PROJETOS) {
    const n4 = res.unica ? null : res.listas.v4.sel.filter((x) => base.coletores[x[0]].projeto === p).length;
    const n6 = res.unica ? null : res.listas.v6.sel.filter((x) => base.coletores[x[0]].projeto === p).length;
    const nu = res.unica ? res.sel.filter((x) => base.coletores[x[0]].projeto === p).length : null;
    comp.append(el('li', {}, nomeProjeto(p), el('span', { class: 'm' }, res.unica ? numero(nu) : `${numero(n4)} / ${numero(n6)}`)));
  }
  document.querySelector('#cartoes').replaceChildren(
    cartao(
      t('res.cobertura'),
      el(
        'p',
        { class: 'valores' },
        el('span', {}, el('small', {}, 'IPv4 '), el('strong', { class: 'm' }, pct(res.cob.v4))),
        el('span', {}, el('small', {}, 'IPv6 '), el('strong', { class: 'm' }, pct(res.cob.v6))),
      ),
      el('p', { class: 'ajuda' }, `${t(`obj.${estado.obj}_curto`)}, ${t('res.de_tudo')}`),
    ),
    cartao(t('res.volume'), el('p', { class: 'valores' }, el('strong', { class: 'm' }, gb(volume))), el('p', { class: 'ajuda' }, t('res.volume_d'))),
    cartao(t('res.coletores'), el('p', { class: 'valores' }, el('strong', { class: 'm' }, numero(sel.length))), null),
    cartao(`${t('res.composicao')}${res.unica ? '' : ' (IPv4 / IPv6)'}`, comp, null),
  );
}

function desenharGrafico(res) {
  const alvo = document.querySelector('#grafico');
  const largura = Math.max(320, alvo.clientWidth || 640);
  const corte = res.unica ? { v4: res.sel.length, v6: res.sel.length } : { v4: res.listas.v4.sel.length, v6: res.listas.v6.sel.length };
  const pontos = ['v4', 'v6']
    .filter((f) => corte[f] > 0)
    .map((f) => ({ fam: f, n: corte[f], y: res.serie[corte[f] - 1][f] }));
  const grafico = Plot.plot({
    width: largura,
    height: 260,
    marginLeft: 44,
    style: { background: 'transparent', color: 'currentColor', fontFamily: 'inherit', fontSize: '12px' },
    x: { label: t('res.grafico_x'), labelAnchor: 'right', grid: false },
    y: { label: t('res.grafico_y'), domain: [0, 100], grid: true },
    marks: [
      Plot.ruleY([0]),
      Plot.line(res.serie.filter((d) => d.v4 !== null), { x: 'n', y: 'v4', stroke: 'currentColor', strokeWidth: 2 }),
      Plot.line(res.serie.filter((d) => d.v6 !== null), {
        x: 'n',
        y: 'v6',
        stroke: 'currentColor',
        strokeOpacity: 0.65,
        strokeWidth: 2,
        strokeDasharray: '6,4',
      }),
      Plot.dot(pontos, { x: 'n', y: 'y', r: 4, fill: 'currentColor' }),
      Plot.ruleX(pontos, { x: 'n', stroke: 'currentColor', strokeOpacity: 0.3 }),
    ],
  });
  grafico.setAttribute('role', 'img');
  grafico.setAttribute('aria-label', document.querySelector('#resumo').textContent);
  alvo.replaceChildren(grafico);
}

function tabela(titulo, sel, colunas, chave) {
  const aberta = abertas.has(chave);
  const visiveis = aberta ? sel : sel.slice(0, LINHAS_INICIAIS);
  const cab = el('tr', {}, ...colunas.map((c) => el('th', { scope: 'col', class: c.num ? 'num' : '' }, c.titulo)));
  const corpo = el('tbody');
  visiveis.forEach((p, i) => {
    const c = base.coletores[p[0]];
    corpo.append(
      el(
        'tr',
        {},
        el('td', { class: 'num m' }, String(i + 1)),
        el('th', { scope: 'row', class: 'm' }, c.nome),
        el('td', {}, nomeProjeto(c.projeto)),
        el('td', {}, `${c.cidade}, ${c.pais}`),
        el('td', {}, t(`tipo.${c.tipo}`)),
        ...colunas.slice(5).map((col) => el('td', { class: 'num m' }, col.valor(p))),
      ),
    );
  });
  const t1 = el('table', {}, el('caption', {}, titulo), el('thead', {}, cab), corpo);
  const caixa = el('div', { class: 'painel tabela' }, el('div', { class: 'rolagem', tabIndex: 0, 'aria-label': titulo }, t1));
  if (sel.length > LINHAS_INICIAIS) {
    const b = el('button', { type: 'button', class: 'secundario', 'aria-expanded': String(aberta) }, aberta ? t('res.mostrar_menos') : t('res.mostrar_todos').replace('{n}', numero(sel.length)));
    b.addEventListener('click', () => {
      if (aberta) abertas.delete(chave);
      else abertas.add(chave);
      desenharTabelas(ultimo);
    });
    caixa.append(b);
  }
  return caixa;
}

function colunasBase() {
  return [
    { titulo: t('tab.pos'), num: true },
    { titulo: t('tab.coletor') },
    { titulo: t('tab.projeto') },
    { titulo: t('tab.local') },
    { titulo: t('tab.tipo') },
  ];
}

function desenharTabelas(res) {
  const alvo = document.querySelector('#tabelas');
  if (res.unica) {
    const colunas = [
      ...colunasBase(),
      { titulo: t('tab.ganho'), num: true, valor: (p) => numero(p[1]) },
      { titulo: 'IPv4', num: true, valor: (p) => pct(p[3] / ultimoTotais.v4) },
      { titulo: 'IPv6', num: true, valor: (p) => pct(p[4] / ultimoTotais.v6) },
    ];
    const titulo = `${t('res.unica')}: ${numero(res.sel.length)}, IPv4 ${pct(res.cob.v4)}, IPv6 ${pct(res.cob.v6)}`;
    alvo.replaceChildren(tabela(titulo, res.sel, colunas, 'unica'));
    return;
  }
  alvo.replaceChildren(
    ...['v4', 'v6'].map((fam) => {
      const l = res.listas[fam];
      const colunas = [
        ...colunasBase(),
        { titulo: t('tab.ganho'), num: true, valor: (p) => numero(p[1]) },
        { titulo: t('tab.total'), num: true, valor: (p) => pct(p[2] / l.total) },
      ];
      const nomeFam = fam === 'v4' ? 'IPv4' : 'IPv6';
      const titulo = t('tab.legenda').replace('{fam}', nomeFam).replace('{n}', numero(l.sel.length)).replace('{p}', pct(res.cob[fam]));
      return tabela(titulo, l.sel, colunas, fam);
    }),
  );
}

function textoUrls(sel) {
  return sel.flatMap((c) => c.ribs || []).join('\n');
}

function desenharBaixar(sel) {
  document.querySelector('#urls').textContent = textoUrls(sel);
}

function desenharResumo(res, sel) {
  const resumo = t('res.resumo').replace('{n}', numero(sel.length)).replace('{a}', pct(res.cob.v4)).replace('{b}', pct(res.cob.v6));
  document.querySelector('#resumo').textContent = sel.length ? resumo : t('res.vazio');
  const aviso = document.querySelector('#aviso-max');
  const naoAtingiu = estado.lim === 'cobertura' && sel.length && Math.min(res.cob.v4, res.cob.v6) * 100 < estado.val;
  aviso.hidden = !naoAtingiu;
  if (naoAtingiu) {
    aviso.textContent = t('res.max_atingido').replace('{v}', `IPv4 ${pct(res.max.v4)}, IPv6 ${pct(res.max.v6)}`);
  }
}

async function atualizar() {
  const minha = ++geracao;
  preencherForm();
  escreverUrl();
  const res = await calcular();
  if (minha !== geracao) return;
  if (res.unica) {
    const r = await recomendacao(base.pasta, estado.obj, 'ambas');
    ultimoTotais = { v4: r.total_v4, v6: r.total_v6 };
  }
  ultimo = res;
  const sel = escolhidos(res);
  desenharResumo(res, sel);
  desenharCartoes(res, sel);
  desenharGrafico(res);
  desenharTabelas(res);
  desenharBaixar(sel);
}

function baixarCsv() {
  const sel = escolhidos(ultimo);
  const linhas = [['projeto', 'coletor', 'cidade', 'pais', 'tipo', 'url']];
  for (const c of sel) for (const u of c.ribs || []) linhas.push([c.projeto, c.nome, c.cidade, c.pais, c.tipo, u]);
  const csv = linhas.map((l) => l.map((x) => `"${String(x).replaceAll('"', '""')}"`).join(',')).join('\n');
  const a = el('a', { href: URL.createObjectURL(new Blob([csv], { type: 'text/csv' })), download: `bgplens_${base.meta.data_dos_dados}_${estado.obj}.csv` });
  document.body.append(a);
  a.click();
  setTimeout(() => {
    URL.revokeObjectURL(a.href);
    a.remove();
  }, 0);
}

async function copiarWget() {
  const urls = textoUrls(escolhidos(ultimo)).split('\n').filter(Boolean);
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

async function comecar() {
  iniciar('assistente');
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
  for (const p of PROJETOS) {
    document.querySelector(`[data-projeto=${p}]`).replaceChildren(icone(p));
    document.querySelector(`[data-contagem=${p}]`).textContent = numero(base.coletores.filter((c) => c.projeto === p).length);
  }
  form.addEventListener('input', (ev) => {
    estado = lerForm(ev.target);
    atualizar();
  });
  form.addEventListener('submit', (ev) => ev.preventDefault());
  document.querySelector('#restaurar').addEventListener('click', () => {
    estado = { ...PADRAO };
    form.querySelector('#proj-aviso').hidden = true;
    atualizar();
  });
  document.querySelectorAll('.caso').forEach((b) =>
    b.addEventListener('click', () => {
      if (b.dataset.caso === 'regiao') {
        estado = { ...PADRAO, cont: estado.cont, unica: estado.unica };
        atualizar();
        form.querySelector('#cont').focus();
        return;
      }
      estado = { ...CASOS[b.dataset.caso], unica: estado.unica };
      atualizar();
    }),
  );
  document.querySelector('#baixar-csv').addEventListener('click', baixarCsv);
  document.querySelector('#copiar-wget').addEventListener('click', copiarWget);
  document.addEventListener('bgplens:idioma', () => {
    carimbo();
    atualizar();
  });
  let espera;
  new ResizeObserver(() => {
    clearTimeout(espera);
    espera = setTimeout(() => ultimo && desenharGrafico(ultimo), 150);
  }).observe(document.querySelector('#grafico'));
  atualizar();
}

comecar();
