/**
 * notify.test.ts — teste pentru logica notificărilor (functions/src/notify.ts).
 * Rulare: `npm test` în folderul functions.
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { budgetAlert, dueToday, monthlySummary, previousMonth, reachedThresholds, recurringReminder, todayInRomania } from '../src/notify';

test('pragurile de buget: 85% și 100%', () => {
  assert.deepEqual(reachedThresholds(800, 1000), []);
  assert.deepEqual(reachedThresholds(850, 1000), [85]);
  assert.deepEqual(reachedThresholds(1200, 1000), [85, 100]);
  assert.deepEqual(reachedThresholds(500, 0), []); // fără buget, fără alertă
});

test('textul alertei spune cât a mai rămas sau cu cât s-a depășit', () => {
  const near = budgetAlert('Alimente', 870, 1000, 85, '2026-12-22');
  assert.equal(near.title, 'Alimente: 87% din buget');
  assert.match(near.body, /mai sunt 9 zile/);
  assert.match(near.body, /Mai aveți 130 lei/);
  const over = budgetAlert('Restaurante', 2150, 2000, 100, '2026-12-22');
  assert.equal(over.title, 'Restaurante: buget depășit');
  assert.match(over.body, /150 lei peste limită/);
});

test('recurentele de azi: ziua 31 cade în ultima zi a lunilor scurte', () => {
  const items = [
    { amount: 2000, day: 30, description: 'Chirie', active: true, last_generated_month: null },
    { amount: 60, day: 31, description: 'Netflix', active: true, last_generated_month: null },
    { amount: 100, day: 30, description: 'Oprită', active: false, last_generated_month: null },
    { amount: 50, day: 30, description: 'Deja trecută', active: true, last_generated_month: '2026-11' },
  ];
  assert.deepEqual(dueToday(items, '2026-11-30').map((r) => r.description), ['Chirie', 'Netflix']);
  assert.deepEqual(dueToday(items, '2026-12-30').map((r) => r.description), ['Chirie', 'Deja trecută']);
});

test('mementoul grupează mai multe plăți într-o notificare', () => {
  assert.equal(recurringReminder([{ amount: 2000, description: 'Chirie', category: 'Locuință' }]).title, 'Azi: Chirie');
  const two = recurringReminder([{ amount: 2000, description: '', category: 'Locuință' }, { amount: 60, description: 'Netflix', category: 'Abonamente' }]);
  assert.equal(two.title, 'Azi aveți 2 plăți recurente (2.060 lei)');
  assert.match(two.body, /^Locuință, Netflix\./);
});

test('rezumatul lunii și calculul datelor', () => {
  assert.equal(previousMonth('2027-01'), '2026-12');
  assert.equal(todayInRomania(new Date('2026-12-31T23:30:00Z')), '2027-01-01'); // România e la UTC+2
  const s = monthlySummary('2026-11', 10000, 7500, 1000);
  assert.equal(s.title, 'Noiembrie 2026: ați economisit 25%');
  assert.match(s.body, /Bravo/);
});
