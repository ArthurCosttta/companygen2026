import { ACOLHEDOR_GREETINGS } from './acolhedor_greetings.mjs';

export function getRandomGreeting() {
  return ACOLHEDOR_GREETINGS[Math.floor(Math.random() * ACOLHEDOR_GREETINGS.length)];
}
