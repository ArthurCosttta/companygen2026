import { normalizeText } from './normalize-text.mjs';
import { readVisualDescription } from './media/read-visual-description.mjs';

export function composeLocalVisionReply({ messageText = '' } = {}) {
  const visual = readVisualDescription(messageText);
  if (!visual) return '';
  const captions = visual.split('|').map((part) => part.trim()).filter((part) => part && !/^(?:pergunta_cliente|imagem)=/i.test(part));
  const caption = normalizeText(captions[1] || captions[0] || '');
  const categories = [
    [/\b(charger|adapter|charging brick)\b/, 'um carregador'],
    [/\b(cable|cord|wire)\b/, /\busb\b/.test(caption) ? 'um cabo USB' : 'um cabo'],
    [/\b(mug|cup)\b/, 'uma caneca'],
    [/\b(fan|ventilator)\b/, 'um ventilador'],
    [/\b(bottle)\b/, 'uma garrafa'],
    [/\b(shirt|blouse|t-shirt)\b/, 'uma camisa'],
    [/\b(dress)\b/, 'um vestido'],
    [/\b(shoe|sneaker|boot)\b/, 'um calçado'],
    [/\b(bag|purse|handbag)\b/, 'uma bolsa'],
    [/\b(car|vehicle|automobile)\b/, 'um carro'],
    [/\b(motorcycle|motorbike)\b/, 'uma moto'],
    [/\b(dog|puppy)\b/, 'um cachorro'],
    [/\b(cat|kitten)\b/, 'um gato'],
    [/\b(medicine|medication|pill|tablets)\b/, 'um medicamento'],
    [/\b(phone|smartphone|iphone)\b/, 'um celular'],
    [/\b(laptop|notebook computer)\b/, 'um notebook'],
    [/\b(book)\b/, 'um livro'],
    [/\b(chair)\b/, 'uma cadeira'],
    [/\b(table|desk)\b/, 'uma mesa'],
  ];
  const objects = categories.filter(([pattern]) => pattern.test(caption)).map(([, label]) => label).slice(0, 3);
  if (!objects.length) return '';
  const visible = objects.length === 1 ? objects[0] : `${objects.slice(0, -1).join(', ')} e ${objects.at(-1)}`;
  const query = normalizeText(String(messageText).replace(/\[(?:Descrição visual da foto enviada|Imagem identificada)\]:[^\n]*/i, ''));
  const caveat = /\b(preco|valor|quanto custa|estoque|disponivel|original|marca|modelo)\b/.test(query)
    ? '\n\nNão consigo confirmar preço, estoque, marca ou modelo só pela foto. Se tiver o nome ou código do item, posso conferir no catálogo.'
    : '';
  return `Pela foto, parece ser ${visible}.${caveat}`;
}
