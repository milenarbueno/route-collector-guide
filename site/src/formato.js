import { idioma } from './comum.js';

function local() {
  return idioma() === 'pt' ? 'pt-BR' : 'en';
}

export function numero(n) {
  return new Intl.NumberFormat(local()).format(n);
}

export function pct(fracao) {
  return new Intl.NumberFormat(local(), { minimumFractionDigits: 1, maximumFractionDigits: 1 }).format(fracao * 100) + '%';
}

export function gb(mb) {
  return new Intl.NumberFormat(local(), { maximumFractionDigits: 1 }).format(mb / 1000) + ' GB';
}

export function data(aaaammdd) {
  const d = new Date(Date.UTC(+aaaammdd.slice(0, 4), +aaaammdd.slice(4, 6) - 1, +aaaammdd.slice(6, 8)));
  return new Intl.DateTimeFormat(local(), { dateStyle: 'medium', timeZone: 'UTC' }).format(d);
}
