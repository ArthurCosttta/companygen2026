import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { inspectEditorialHtmlQuality, repairEditorialHeroReadability } from '../server/lib/editorial-html-quality.mjs';

test('referência editorial do pet shop passa na revisão estrutural', () => {
  const html = readFileSync(new URL('./fixtures/editorial-pet-reference.html', import.meta.url), 'utf8');
  const result = inspectEditorialHtmlQuality(html);
  assert.deepEqual(result.issues, []);
  assert.ok(result.cssLength > 10_000);
});

test('corrige empilhamento de todos os filhos do hero sem trocar o HTML editorial', () => {
  const source = '<html><style>.hero-stack>*{grid-area:1/1}</style><div class="hero-stack"><h1 class="hero-title">Linho</h1><img class="hero-photo" src="foto.jpg"><p>Detalhes</p></div></html>';
  const fixed = repairEditorialHeroReadability(source);
  assert.deepEqual(fixed.repairs, ['hero_stack_all_children_overlap']);
  assert.match(fixed.html, /\.hero-stack>\*\{grid-area:auto\}/);
  assert.match(fixed.html, /<h1 class="hero-title">Linho<\/h1>/);
  assert.deepEqual(repairEditorialHeroReadability('<html><style>body{}</style></html>').repairs, []);
});

test('vitrine genérica com CSS e WhatsApp mínimos não passa por editorial', () => {
  const html = '<!doctype html><html><head><style>body{color:#111}</style></head><body><h1>Loja</h1><p>Um começo concreto para comprar.</p><a href="https://wa.me/5511999999999">Comprar</a><script>document.body.addEventListener("click",()=>{})</script></body></html>';
  const result = inspectEditorialHtmlQuality(html);
  assert.equal(result.ok, false);
  assert.ok(result.issues.some((issue) => issue.includes('CSS editorial')));
  assert.ok(result.issues.some((issue) => issue.includes('genérico')));
});
