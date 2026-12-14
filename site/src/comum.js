import en from '../textos/en.json';
import pt from '../textos/pt.json';

const TEXTOS = { pt, en };
const raiz = document.documentElement;
let paginaAtual = 'index';

function guardar(chave, valor) {
  try {
    localStorage.setItem(chave, valor);
  } catch {
    return;
  }
}

export function idioma() {
  return raiz.dataset.idioma === 'en' ? 'en' : 'pt';
}

export function t(chave) {
  return TEXTOS[idioma()][chave] ?? TEXTOS.pt[chave] ?? chave;
}

export function traduzir() {
  document.querySelectorAll('[data-t]').forEach((el) => {
    el.textContent = t(el.dataset.t);
  });
  document.querySelectorAll('[data-t-aria]').forEach((el) => {
    el.setAttribute('aria-label', t(el.dataset.tAria));
  });
  document.title = `${t(`pagina.${paginaAtual}.titulo`)} · ${t('site.nome')}`;
  document.querySelectorAll('.idioma button').forEach((b) => {
    b.setAttribute('aria-pressed', String(b.dataset.lang === idioma()));
  });
  document.querySelectorAll('#nav a, .marca').forEach((a) => {
    const url = new URL(a.getAttribute('href'), location.href);
    url.searchParams.set('lang', idioma());
    a.href = url.pathname + url.search;
  });
  atualizarBotaoTema();
  raiz.classList.remove('traduzindo');
}

function mudarIdioma(lang) {
  raiz.dataset.idioma = lang;
  raiz.lang = lang === 'pt' ? 'pt-BR' : 'en';
  guardar('bgplens.idioma', lang);
  const url = new URL(location.href);
  url.searchParams.set('lang', lang);
  history.replaceState(null, '', url);
  traduzir();
  document.dispatchEvent(new CustomEvent('bgplens:idioma'));
}

function atualizarBotaoTema() {
  const botao = document.querySelector('#tema');
  const escuro = raiz.dataset.tema !== 'claro';
  botao.textContent = t(escuro ? 'tema.claro' : 'tema.escuro');
  botao.setAttribute('aria-pressed', String(!escuro));
}

export function iniciar(pagina) {
  paginaAtual = pagina;
  document.querySelectorAll('.idioma button').forEach((b) => {
    b.addEventListener('click', () => mudarIdioma(b.dataset.lang));
  });
  document.querySelector('#tema').addEventListener('click', () => {
    raiz.dataset.tema = raiz.dataset.tema === 'claro' ? 'escuro' : 'claro';
    guardar('bgplens.tema', raiz.dataset.tema);
    atualizarBotaoTema();
  });
  traduzir();
}
