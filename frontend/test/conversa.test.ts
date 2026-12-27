import assert from 'node:assert/strict';
import { test } from 'node:test';
import dayjs from 'dayjs';
import { emOrdem, lugarDasVencidas } from '../src/lib/conversa.ts';

const agora = dayjs('2026-05-20T15:00:00');
const hoje = agora.format('YYYY-MM-DD');
const quando = (dias: number, hora = 0) => agora.add(dias, 'day').add(hora, 'hour').toISOString();
const gasto = (id: string, date: string, createdAt?: string) => ({ id, date, createdAt });
const recado = (id: string, createdAt: string) => ({ id, createdAt });
const ids = (itens: { id: string }[]) => itens.map((i) => i.id);

test('recado que acabou de sair fica embaixo de gasto com data mais pra frente', () => {
  const parcelas = Array.from({ length: 45 }, (_, i) => gasto(`parcela ${i}`, quando(1 + (i % 5)), quando(-3)));
  const itens = emOrdem(parcelas, [recado('oi', quando(0))], hoje);
  assert.equal(itens.at(-1)?.id, 'oi');
});

test('gasto com data mais pra frente e sem hora de anotação não passa de hoje', () => {
  const itens = emOrdem([gasto('sem hora', quando(4))], [], hoje);
  assert.equal(itens[0].dia, hoje);
});

test('dentro do dia vale a hora em que cada um foi escrito', () => {
  const itens = emOrdem([gasto('almoço', quando(0), quando(0, -3)), gasto('ontem', quando(-1), quando(0, -1))], [recado('oi', quando(0, -2)), recado('tchau', quando(0))], hoje);
  assert.deepEqual(ids(itens), ['ontem', 'almoço', 'oi', 'tchau']);
});

test('conta vencida entra antes do recado de hoje', () => {
  const itens = emOrdem([gasto('ontem', quando(-1), quando(-1))], [recado('oi', quando(0))], hoje);
  assert.equal(lugarDasVencidas(itens, hoje, ''), 1);
});

test('conta vencida entra antes do recado de ontem que ainda não foi lido', () => {
  const itens = emOrdem([], [recado('lido', quando(-1, -2)), recado('novo', quando(-1))], hoje);
  assert.equal(lugarDasVencidas(itens, hoje, 'novo'), 1);
});

test('sem nada novo, conta vencida continua no fim', () => {
  const itens = emOrdem([gasto('ontem', quando(-1), quando(-1))], [], hoje);
  assert.equal(lugarDasVencidas(itens, hoje, ''), 1);
});
