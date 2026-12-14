(function () {
  var r = document.documentElement;
  function ler(c) {
    try {
      return localStorage.getItem(c);
    } catch (e) {
      return null;
    }
  }
  var lang = new URLSearchParams(location.search).get('lang');
  if (lang !== 'pt' && lang !== 'en') lang = ler('bgplens.idioma');
  if (lang !== 'pt' && lang !== 'en') lang = (navigator.language || '').toLowerCase().indexOf('pt') === 0 ? 'pt' : 'en';
  r.dataset.idioma = lang;
  r.lang = lang === 'pt' ? 'pt-BR' : 'en';
  r.dataset.tema = ler('bgplens.tema') === 'claro' ? 'claro' : 'escuro';
  if (lang !== 'pt') r.classList.add('traduzindo');
})();
