import { animar } from '../animacao.js';
import { iniciar, t } from '../comum.js';

iniciar('index');
const titulo = () => {
  document.title = `BGPLens: ${t('capa.slogan')}`;
};
titulo();
document.addEventListener('bgplens:idioma', titulo);

animar({
  palco: document.querySelector('#palco'),
  pausa: document.querySelector('#pausa'),
  textos: { pausar: () => t('capa.pausar'), retomar: () => t('capa.retomar') },
});
