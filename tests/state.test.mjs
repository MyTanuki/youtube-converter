import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createStore, initialState } from '../src/state.js';

test('set shallow-merges the patch into state', () => {
  const store = createStore({ a: 1, b: 2 });
  store.set({ b: 3 });
  assert.deepEqual(store.get(), { a: 1, b: 3 });
});

test('update applies the patch returned by fn', () => {
  const store = createStore({ count: 1 });
  store.update((s) => ({ count: s.count + 1 }));
  assert.equal(store.get().count, 2);
});

test('subscribers receive (state, prev) on set', () => {
  const store = createStore({ a: 1 });
  const calls = [];
  store.subscribe((state, prev) => calls.push({ state, prev }));
  store.set({ a: 2 });
  assert.equal(calls.length, 1);
  assert.equal(calls[0].state.a, 2);
  assert.equal(calls[0].prev.a, 1);
});

test('unsubscribe stops further notifications', () => {
  const store = createStore({ a: 1 });
  let count = 0;
  const unsubscribe = store.subscribe(() => count++);
  store.set({ a: 2 });
  unsubscribe();
  store.set({ a: 3 });
  assert.equal(count, 1);
});

test('createStore defaults to initialState', () => {
  const store = createStore();
  assert.equal(store.get().lang, initialState.lang);
  assert.equal(store.get().step, 'source');
  assert.deepEqual(store.get().trim, { start: 0, end: 0, fadeIn: 0, fadeOut: 0 });
});
