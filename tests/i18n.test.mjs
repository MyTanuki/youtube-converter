import test from 'node:test';
import assert from 'node:assert/strict';
import th from '../src/locales/th.js';
import en from '../src/locales/en.js';
import { initI18n, t, setLang, getLang, applyTranslations } from '../src/i18n.js';

const REQUIRED = `
app.title app.tagline app.privacy skip.link nav.settings nav.lang nav.theme nav.theme.system nav.theme.light nav.theme.dark
steps.source steps.trim steps.format steps.export steps.locked steps.unlocked
source.urlPlaceholder source.paste source.go source.or source.dropTitle source.dropHint source.browse source.supported source.fetching source.decoding source.change
source.noBackend.configure source.noBackend.upload
source.helper.title source.helper.body source.helper.guide source.helper.step1 source.helper.step2 source.helper.step3 source.helper.download source.helper.dev.title source.helper.dev.install source.helper.dev.run source.helper.connect source.helper.titleSeen source.helper.bodySeen source.helper.start source.helper.setupAgain source.helper.starting source.helper.copy source.helper.copied source.helper.working source.helper.browserNote source.helper.legal
trim.start trim.end trim.duration trim.play trim.pause trim.fadeIn trim.fadeOut trim.reset trim.handleStart trim.handleEnd trim.overLimitSoft trim.overLimitHard
format.presets preset.iphone preset.iphone.hint preset.android preset.android.hint preset.notify preset.notify.hint preset.full preset.full.hint
format.type format.quality format.lossless format.normalize format.normalizeHint format.filename format.mp3 format.m4a format.m4r format.wav format.flac format.ogg format.opus
export.convert export.engine export.engineSize export.encoding export.cancel export.done export.download export.again export.startOver export.size export.help.title export.help.iphone export.help.android
settings.title settings.intro settings.backendUrl settings.backendHint settings.helperHint settings.useHelper settings.apiKey settings.apiKeyHint settings.test settings.testOk settings.testFail settings.save settings.clear settings.close
errors.cors errors.http errors.notMedia errors.unsupportedUrl errors.noBackend errors.backend errors.backendAuth errors.helperYtdlp errors.helperNotFound errors.helperBlocked errors.picker errors.decode errors.engine errors.memory errors.tooLarge errors.aborted errors.generic
disclaimer.short footer.source footer.privacy footer.privacyBody
`.split(/\s+/).filter(Boolean);

const placeholders = (s) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();

test('th and en have identical key sets', () => {
  const thKeys = Object.keys(th).sort();
  const enKeys = Object.keys(en).sort();
  assert.deepEqual(
    thKeys.filter((k) => !(k in en)),
    [],
    'keys in th but missing from en'
  );
  assert.deepEqual(
    enKeys.filter((k) => !(k in th)),
    [],
    'keys in en but missing from th'
  );
  assert.deepEqual(thKeys, enKeys);
});

test('every required key exists and is non-empty in both locales', () => {
  assert.ok(REQUIRED.length > 100, 'required list parsed');
  for (const [name, dict] of [['th', th], ['en', en]]) {
    for (const key of REQUIRED) {
      assert.ok(key in dict, `${name}: missing ${key}`);
      assert.equal(typeof dict[key], 'string', `${name}: ${key} not a string`);
      assert.ok(dict[key].trim().length > 0, `${name}: ${key} is empty`);
    }
  }
});

test('placeholders match between th and en for each key', () => {
  for (const key of Object.keys(en)) {
    assert.deepEqual(placeholders(th[key]), placeholders(en[key]), `placeholder mismatch: ${key}`);
  }
});

test('app.title and privacy copy match the spec', () => {
  setLang('th');
  assert.equal(t('app.title'), 'แปลงวิดีโอเป็นไฟล์เสียง & ริงโทน');
  assert.equal(t('app.privacy'), 'ประมวลผลบนเครื่องของคุณ ไม่มีการอัปโหลดไฟล์');
  setLang('en');
  assert.equal(t('app.privacy'), 'Processed on your device — files never leave your browser');
});

test('initI18n picks a supported language and getLang reflects it', () => {
  assert.equal(initI18n('en'), 'en');
  assert.equal(getLang(), 'en');
  assert.equal(initI18n('th'), 'th');
  assert.equal(getLang(), 'th');
  // unsupported explicit value falls back to detection (no navigator/localStorage guaranteed) -> still valid
  assert.ok(['th', 'en'].includes(initI18n('xx')));
});

test('setLang switches dictionaries and ignores unsupported languages', () => {
  setLang('th');
  assert.equal(t('settings.save'), th['settings.save']);
  setLang('en');
  assert.equal(getLang(), 'en');
  assert.equal(t('settings.save'), en['settings.save']);
  setLang('fr');
  assert.equal(getLang(), 'en');
});

test('interpolation replaces {name} tokens', () => {
  setLang('en');
  assert.match(t('export.engineSize', { size: '2.4 MB' }), /2\.4 MB/);
  assert.ok(!t('export.engineSize', { size: '2.4 MB' }).includes('{size}'));
  assert.match(t('errors.http', { status: 404 }), /404/);
  setLang('th');
  assert.match(t('export.engineSize', { size: '31 MB' }), /31 MB/);
  // unknown placeholder is left intact when var is not supplied
  assert.ok(t('export.engineSize').includes('{size}'));
  // export.size is a pure row label (the value is rendered separately)
  assert.ok(!th['export.size'].includes('{') && !en['export.size'].includes('{'));
});

test('missing key returns the key itself and warns', () => {
  const original = console.warn;
  const calls = [];
  console.warn = (...args) => calls.push(args.join(' '));
  try {
    assert.equal(t('no.such.key'), 'no.such.key');
  } finally {
    console.warn = original;
  }
  assert.equal(calls.length, 1);
  assert.match(calls[0], /no\.such\.key/);
});

test('applyTranslations handles data-i18n and data-i18n-attr', () => {
  setLang('en');
  const attrs = {};
  const el1 = { getAttribute: (n) => (n === 'data-i18n' ? 'source.paste' : null), textContent: '' };
  const el2 = {
    getAttribute: (n) => (n === 'data-i18n-attr' ? 'placeholder:source.urlPlaceholder; aria-label:nav.settings' : null),
    setAttribute: (n, v) => { attrs[n] = v; },
  };
  const root = {
    querySelectorAll: (sel) => (sel === '[data-i18n]' ? [el1] : sel === '[data-i18n-attr]' ? [el2] : []),
  };
  applyTranslations(root);
  assert.equal(el1.textContent, en['source.paste']);
  assert.equal(attrs.placeholder, en['source.urlPlaceholder']);
  assert.equal(attrs['aria-label'], en['nav.settings']);
});
