export const PROJETOS = ['ris', 'routeviews', 'pch'];

const NS = 'http://www.w3.org/2000/svg';
const FORMAS = {
  ris: () => {
    const c = document.createElementNS(NS, 'circle');
    c.setAttribute('cx', '6');
    c.setAttribute('cy', '6');
    c.setAttribute('r', '5');
    return c;
  },
  routeviews: () => {
    const r = document.createElementNS(NS, 'rect');
    r.setAttribute('x', '1.5');
    r.setAttribute('y', '1.5');
    r.setAttribute('width', '9');
    r.setAttribute('height', '9');
    return r;
  },
  pch: () => {
    const p = document.createElementNS(NS, 'path');
    p.setAttribute('d', 'M6 1 L11 11 L1 11 Z');
    return p;
  },
};

export function icone(projeto) {
  const svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('viewBox', '0 0 12 12');
  svg.setAttribute('width', '12');
  svg.setAttribute('height', '12');
  svg.setAttribute('aria-hidden', 'true');
  svg.classList.add('icone-projeto', `p-${projeto}`);
  svg.append(FORMAS[projeto]());
  return svg;
}
