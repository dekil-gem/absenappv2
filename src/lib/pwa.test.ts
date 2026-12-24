import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildInstallShareUrl,
  detectInstallPlatform,
  getInstallGuideForPlatform,
  INSTALL_GUIDE_TABS,
  isEmbeddedContext,
  isStandaloneMode,
} from './pwa';

test('detectInstallPlatform identifies iOS, Android, and desktop user agents', () => {
  assert.equal(
    detectInstallPlatform('Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X) AppleWebKit/605.1.15'),
    'ios'
  );
  assert.equal(
    detectInstallPlatform('Mozilla/5.0 (iPad; CPU OS 17_0 like Mac OS X) AppleWebKit/605.1.15'),
    'ios'
  );
  assert.equal(
    detectInstallPlatform('Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 Chrome/125.0'),
    'android'
  );
  assert.equal(
    detectInstallPlatform('Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/125.0'),
    'desktop'
  );
});

test('isStandaloneMode detects both display-mode media query and iOS navigator.standalone', () => {
  assert.equal(isStandaloneMode({ displayModeStandalone: true }), true);
  assert.equal(isStandaloneMode({ displayModeStandalone: false, navigatorStandalone: true }), true);
  assert.equal(isStandaloneMode({ displayModeStandalone: false, navigatorStandalone: false }), false);
});

test('isEmbeddedContext detects iframe contexts safely', () => {
  const same = {};
  assert.equal(isEmbeddedContext({ self: same, top: same }), false);
  assert.equal(isEmbeddedContext({ self: {}, top: {} }), true);
  assert.equal(
    isEmbeddedContext({
      get top(): unknown {
        throw new Error('cross-origin');
      },
      self: {},
    }),
    true
  );
  assert.equal(isEmbeddedContext(null), false);
});

test('INSTALL_GUIDE_TABS covers Android, iOS, and desktop with non-empty steps', () => {
  assert.equal(INSTALL_GUIDE_TABS.length, 3);
  for (const id of ['android', 'ios', 'desktop'] as const) {
    const tab = getInstallGuideForPlatform(id);
    assert.equal(tab.id, id);
    assert.ok(tab.steps.length >= 3);
  }
});

test('buildInstallShareUrl normalizes trailing slashes cleanly', () => {
  assert.equal(buildInstallShareUrl('https://absen.example.com/', '/guru'), 'https://absen.example.com/guru');
  assert.equal(buildInstallShareUrl('https://absen.example.com', 'orang-tua'), 'https://absen.example.com/orang-tua');
});
