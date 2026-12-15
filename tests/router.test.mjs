import test from 'node:test';
import assert from 'node:assert/strict';
import {
  screenFor, instanceKey, isRunning, backAction, historyDepth, historyStep, errorInfo,
  submitIntent, makeLinkSubmitHandler, retryIntent, shouldRefillLink, depthFromHistoryState, historyPlan,
} from '../src/shell-mobile/router.js';
import { ERROR_CODES } from '../src/state.js';
import en from '../src/locales/en.js';
import th from '../src/locales/th.js';

const media = { duration: 10 };
const result = { blob: {}, filename: 'a.mp3' };

test('screenFor: status -> screen mapping', () => {
  assert.equal(screenFor({ status: 'idle' }), 'home');
  assert.equal(screenFor({ status: 'fetching' }), 'loading');
  assert.equal(screenFor({ status: 'decoding' }), 'loading');
  assert.equal(screenFor({ status: 'ready', media }), 'edit');
  assert.equal(screenFor({ status: 'loading-engine', media }), 'edit');
  assert.equal(screenFor({ status: 'converting', media }), 'edit');
  assert.equal(screenFor({ status: 'done', media, result }), 'result');
});

test('screenFor: errors go where the user can act on them', () => {
  assert.equal(screenFor({ status: 'error', media: null, error: { code: 'decode', where: 'source' } }), 'home');
  assert.equal(screenFor({ status: 'error', media, error: { code: 'engine', where: 'export' } }), 'edit');
  assert.equal(screenFor({ status: 'error', media: null, error: { code: 'engine', where: 'export' } }), 'home');
});

test('screenFor: missing media / result never strands the user', () => {
  assert.equal(screenFor({ status: 'ready', media: null }), 'home');
  assert.equal(screenFor({ status: 'done', media, result: null }), 'edit');
  assert.equal(screenFor({ status: 'done', media: null, result: null }), 'home');
  assert.equal(screenFor(null), 'home');
  assert.equal(screenFor({ status: 'weird' }), 'home');
});

test('screenFor: "edit again" shows Edit while the result still exists', () => {
  assert.equal(screenFor({ status: 'done', media, result }, { editAgain: true }), 'edit');
  assert.equal(screenFor({ status: 'done', media, result }, { editAgain: false }), 'result');
});

test('instanceKey: the loading overlay lives on Home', () => {
  assert.equal(instanceKey('loading'), 'home');
  assert.equal(instanceKey('home'), 'home');
  assert.equal(instanceKey('edit'), 'edit');
  assert.equal(instanceKey('result'), 'result');
});

test('isRunning', () => {
  for (const status of ['fetching', 'decoding', 'loading-engine', 'converting']) assert.equal(isRunning({ status }), true, status);
  for (const status of ['idle', 'ready', 'done', 'error']) assert.equal(isRunning({ status }), false, status);
  assert.equal(isRunning(null), false);
});

test('backAction: order is sheet/tooltip -> cancel -> result -> edit -> home', () => {
  const idle = { status: 'idle' };
  const ready = { status: 'ready', media };
  const converting = { status: 'converting', media };
  const done = { status: 'done', media, result };

  // 1. sheet or tooltip first, whatever else is going on
  assert.equal(backAction({ sheetOpen: true, state: converting }), 'close-sheet');
  assert.equal(backAction({ sheetOpen: true, tooltipOpen: true, state: done }), 'close-sheet');
  assert.equal(backAction({ tooltipOpen: true, state: converting }), 'hide-tooltip');
  // 2. a running job is cancelled with one press
  assert.equal(backAction({ state: converting }), 'cancel');
  assert.equal(backAction({ state: { status: 'fetching' } }), 'cancel');
  assert.equal(backAction({ state: { status: 'decoding' } }), 'cancel');
  assert.equal(backAction({ state: { status: 'loading-engine', media } }), 'cancel');
  // 3. Result -> Edit
  assert.equal(backAction({ state: done }), 'result-to-edit');
  // 4. Edit -> Home
  assert.equal(backAction({ state: ready }), 'edit-to-home');
  assert.equal(backAction({ state: done, ui: { editAgain: true } }), 'edit-to-home');
  assert.equal(backAction({ state: { status: 'error', media, error: { code: 'engine', where: 'export' } } }), 'edit-to-home');
  // 5. Home -> minimize (also with a load error showing)
  assert.equal(backAction({ state: idle }), 'minimize');
  assert.equal(backAction({ state: { status: 'error', media: null, error: { code: 'decode', where: 'source' } } }), 'minimize');
});

test('backAction: an explicit screen overrides the derived one', () => {
  assert.equal(backAction({ state: { status: 'ready', media }, screen: 'home' }), 'minimize');
});

test('historyDepth / historyStep', () => {
  assert.equal(historyDepth('home'), 0);
  assert.equal(historyDepth('loading'), 1);
  assert.equal(historyDepth('edit'), 1);
  assert.equal(historyDepth('result'), 2);
  assert.equal(historyDepth('edit', true), 2);
  assert.equal(historyDepth('home', true), 1);
  assert.deepEqual(historyStep(0, 2), { op: 'push', count: 2 });
  assert.deepEqual(historyStep(2, 0), { op: 'pop', count: 2 });
  assert.deepEqual(historyStep(1, 1), { op: 'none', count: 0 });
});

test('errorInfo: every error code has a message and ONE action', () => {
  const actions = new Set(['retry', 'paste-again', 'choose-file', 'update-engine', 'open-settings', 'shorter']);
  for (const code of ERROR_CODES.filter((c) => c !== 'aborted')) {
    for (const app of [false, true]) {
      const info = errorInfo({ code, where: 'source' }, { app });
      assert.ok(en[info.msg] && th[info.msg], `${code}: message key ${info.msg} exists in both locales`);
      if (info.full) assert.ok(en[info.full] && th[info.full], `${code}: full key ${info.full}`);
      assert.ok(actions.has(info.action), `${code}: action ${info.action}`);
    }
  }
});

test('errorInfo: spec mapping (plan 3.7)', () => {
  assert.equal(errorInfo({ code: 'unsupported-url' }).action, 'paste-again');
  assert.equal(errorInfo({ code: 'no-backend' }).card, true);
  assert.equal(errorInfo({ code: 'app-ytdlp' }, { app: true }).action, 'update-engine');
  assert.equal(errorInfo({ code: 'app-ytdlp' }, { app: false }).action, 'retry');
  assert.equal(errorInfo({ code: 'app-offline' }).action, 'retry');
  assert.equal(errorInfo({ code: 'decode' }).action, 'choose-file');
  assert.equal(errorInfo({ code: 'memory' }).action, 'shorter');
  assert.equal(errorInfo({ code: 'write-settings-denied' }).action, 'open-settings');
  assert.equal(errorInfo({ code: 'nonsense' }).code, 'generic');
  assert.equal(errorInfo(null).msg, 'm.error.generic');
});

test('errorInfo: export errors always offer retry, never a file picker', () => {
  assert.equal(errorInfo({ code: 'decode', where: 'export' }).action, 'retry');
  assert.equal(errorInfo({ code: 'engine', where: 'export' }).action, 'retry');
  assert.equal(errorInfo({ code: 'memory', where: 'export' }).action, 'shorter');
});

test('errorInfo: http status is passed through for the sentence', () => {
  assert.equal(errorInfo({ code: 'http', detail: '404' }).vars.status, '404');
});

// ---------------------------------------------------------------- link field
test('go arrow / Enter: submitting a link starts actions.loadUrl (and remembers it)', () => {
  const calls = [];
  let prevented = 0;
  const handler = makeLinkSubmitHandler({
    getValue: () => '  https://youtu.be/abc  ',
    loadUrl: (u) => calls.push(['load', u]),
    paste: () => calls.push(['paste']),
    remember: (u) => calls.push(['remember', u]),
  });
  const intent = handler({ preventDefault: () => prevented++ });
  assert.equal(prevented, 1, 'the form must not navigate');
  assert.deepEqual(intent, { type: 'load', url: 'https://youtu.be/abc' });
  assert.deepEqual(calls, [['remember', 'https://youtu.be/abc'], ['load', 'https://youtu.be/abc']]);
});

test('submitting an empty field pastes instead of loading', () => {
  const calls = [];
  const handler = makeLinkSubmitHandler({ getValue: () => '   ', loadUrl: () => calls.push('load'), paste: () => calls.push('paste') });
  assert.deepEqual(handler(), { type: 'paste' });
  assert.deepEqual(calls, ['paste']);
  assert.deepEqual(submitIntent(undefined), { type: 'paste' });
});

test('retry / refill follow what failed: a failed file never brings the old link back', () => {
  // link failed: refill the empty field, retry the link
  assert.equal(shouldRefillLink({ lastKind: 'url', typed: '', lastUrl: 'https://youtu.be/x' }), true);
  assert.deepEqual(retryIntent({ lastKind: 'url', typed: '', lastUrl: 'https://youtu.be/x' }), { type: 'url', url: 'https://youtu.be/x' });
  // the link that was actually started wins over whatever is typed now (typed X, shared Y failed: retry Y)
  assert.deepEqual(retryIntent({ lastKind: 'url', typed: 'https://youtu.be/x', lastUrl: 'https://youtu.be/y' }), { type: 'url', url: 'https://youtu.be/y' });
  assert.deepEqual(retryIntent({ lastKind: '', typed: ' https://youtu.be/t ', lastUrl: '' }), { type: 'url', url: 'https://youtu.be/t' });
  // then a file failed: no refill, Retry reopens the picker even when the field still holds text
  assert.equal(shouldRefillLink({ lastKind: 'file', typed: '', lastUrl: 'https://youtu.be/x' }), false);
  assert.deepEqual(retryIntent({ lastKind: 'file', typed: 'https://youtu.be/x', lastUrl: 'https://youtu.be/x' }), { type: 'file' });
  // nothing started yet
  assert.equal(shouldRefillLink({ lastKind: '', typed: '', lastUrl: '' }), false);
  assert.deepEqual(retryIntent({ lastKind: '', typed: '', lastUrl: '' }), { type: 'focus' });
  assert.equal(shouldRefillLink({ lastKind: 'url', typed: 'something', lastUrl: 'x' }), false, 'never overwrite typing');
});

test('app-busy is a plain retry (never Update engine) in the app', () => {
  const i = errorInfo({ code: 'app-busy', where: 'source' }, { app: true });
  assert.equal(i.action, 'retry');
  assert.equal(i.code, 'app-busy');
  assert.equal(errorInfo({ code: 'unsupported-url', where: 'source' }, { app: true }).msg, 'm.error.unsupportedUrl');
});

// ---------------------------------------------------------------- web history (depth from history.state)
test('depthFromHistoryState: only a positive {tonecut:n} counts', () => {
  assert.equal(depthFromHistoryState(null), 0);
  assert.equal(depthFromHistoryState({}), 0);
  assert.equal(depthFromHistoryState({ tonecut: 2 }), 2);
  assert.equal(depthFromHistoryState({ tonecut: -1 }), 0);
  assert.equal(depthFromHistoryState({ tonecut: 'x' }), 0);
  assert.equal(depthFromHistoryState('str'), 0);
});

test('historyPlan: derives the step from the browser state and waits for its own pop', () => {
  assert.deepEqual(historyPlan({ state: null, want: 1 }), { op: 'push', count: 1 });
  assert.deepEqual(historyPlan({ state: { tonecut: 1 }, want: 2 }), { op: 'push', count: 1 });
  assert.deepEqual(historyPlan({ state: { tonecut: 2 }, want: 0 }), { op: 'pop', count: 2 });
  assert.deepEqual(historyPlan({ state: { tonecut: 1 }, want: 1 }), { op: 'none', count: 0 });
  // a pop that is still on its way must not be doubled by a second sync
  assert.deepEqual(historyPlan({ state: { tonecut: 2 }, want: 0, popping: true }), { op: 'wait', count: 0 });
  // a stale state left by a reload cannot make us pop out of the app: state 0 + want 0 is a no-op
  assert.deepEqual(historyPlan({ state: { tonecut: 0 }, want: 0 }), { op: 'none', count: 0 });
});

test('errorInfo: the app gets app wording (no "refresh the page") for generic and memory', () => {
  assert.equal(errorInfo({ code: 'generic', where: 'export' }).full, 'errors.generic');
  assert.equal(errorInfo({ code: 'generic', where: 'export' }, { native: true }).full, 'errors.genericApp');
  assert.equal(errorInfo({ code: 'memory', where: 'export' }, { app: true }).full, 'errors.memoryApp');
  assert.equal(errorInfo({ code: 'app-ytdlp', where: 'source' }, { native: true }).action, 'retry'); // app (engine) flag drives the action
  for (const k of ['errors.genericApp', 'errors.memoryApp']) {
    assert.ok(en[k] && th[k], k);
    assert.ok(!/page|tab|หน้าเว็บ|แท็บ/i.test(en[k] + th[k]), k + ' must not use web wording');
  }
});
