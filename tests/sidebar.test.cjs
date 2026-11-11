const test = require('node:test');
const assert = require('node:assert/strict');

const { createSidebarController } = require('../js/sidebar.js');

class FakeElement {
  constructor() {
    this.attributes = new Map();
    this.children = [];
    this.focusCount = 0;
    this.hidden = false;
    this.inert = false;
    this.listeners = {};
    this.classList = {
      values: new Set(),
      add: (...values) => values.forEach(value => this.classList.values.add(value)),
      remove: (...values) => values.forEach(value => this.classList.values.delete(value)),
      contains: value => this.classList.values.has(value),
    };
  }

  addEventListener(type, listener) { this.listeners[type] = listener; }
  click() { this.listeners.click(); }
  focus() { this.focusCount += 1; }
  getAttribute(name) { return this.attributes.get(name) ?? null; }
  querySelectorAll() { return this.children; }
  removeAttribute(name) { this.attributes.delete(name); }
  setAttribute(name, value) { this.attributes.set(name, String(value)); }
}

function createHarness({ mobile = true } = {}) {
  const sidebar = new FakeElement();
  const first = new FakeElement();
  const last = new FakeElement();
  sidebar.children = [first, last];
  const scrim = new FakeElement();
  const toggle = new FakeElement();
  toggle.setAttribute('aria-expanded', 'false');
  const document = new FakeElement();
  document.activeElement = null;
  const mediaQuery = new FakeElement();
  mediaQuery.matches = mobile;

  const controller = createSidebarController({ sidebar, scrim, toggle, mediaQuery, document });
  const keydown = (key, options = {}) => {
    let prevented = false;
    document.listeners.keydown({ key, preventDefault: () => { prevented = true; }, ...options });
    return prevented;
  };

  return { controller, document, first, keydown, last, mediaQuery, scrim, sidebar, toggle };
}

test('closed mobile navigation is removed from keyboard and assistive-tech access', () => {
  const { sidebar, toggle } = createHarness();

  assert.equal(sidebar.inert, true);
  assert.equal(sidebar.getAttribute('aria-hidden'), 'true');
  assert.equal(toggle.getAttribute('aria-expanded'), 'false');
});

test('opening mobile navigation exposes it and moves focus inside', () => {
  const { first, sidebar, toggle } = createHarness();

  toggle.click();

  assert.equal(sidebar.inert, false);
  assert.equal(sidebar.getAttribute('aria-hidden'), null);
  assert.equal(toggle.getAttribute('aria-expanded'), 'true');
  assert.equal(toggle.getAttribute('aria-label'), 'Close lessons menu');
  assert.equal(first.focusCount, 1);
});

test('Tab and Shift+Tab stay inside open mobile navigation', () => {
  const { document, first, keydown, last, toggle } = createHarness();
  toggle.click();

  document.activeElement = last;
  assert.equal(keydown('Tab'), true);
  assert.equal(first.focusCount, 2);

  document.activeElement = first;
  assert.equal(keydown('Tab', { shiftKey: true }), true);
  assert.equal(last.focusCount, 1);
});

test('Escape closes mobile navigation and restores focus to its toggle', () => {
  const { keydown, sidebar, toggle } = createHarness();
  toggle.click();

  assert.equal(keydown('Escape'), true);
  assert.equal(sidebar.inert, true);
  assert.equal(toggle.getAttribute('aria-expanded'), 'false');
  assert.equal(toggle.getAttribute('aria-label'), 'Open lessons menu');
  assert.equal(toggle.focusCount, 1);
});

test('desktop navigation remains exposed', () => {
  const { sidebar } = createHarness({ mobile: false });

  assert.equal(sidebar.inert, false);
  assert.equal(sidebar.getAttribute('aria-hidden'), null);
});
