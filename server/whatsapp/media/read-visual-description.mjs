export function readVisualDescription(messageText = '') {
  return String(messageText).match(/\[(?:Descrição visual da foto enviada|Imagem identificada)\]:\s*"([^"]+)"/i)?.[1]?.trim() || '';
}
