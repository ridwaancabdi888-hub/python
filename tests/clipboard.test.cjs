const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const { copyText } = require('../js/clipboard.js');
const appSource = fs.readFileSync(path.join(__dirname, '../js/app.js'), 'utf8');

test('copies text through an available clipboard', async () => {
  let received;
  const clipboard = {
    async writeText(value) { received = value; }
  };

  assert.equal(await copyText(clipboard, 'print("Hello")'), true);
  assert.equal(received, 'print("Hello")');
});

test('normalizes non-string values before copying', async () => {
  let received;

  assert.equal(await copyText({ writeText: async value => { received = value; } }, 42), true);
  assert.equal(received, '42');
});

test('reports unavailable and rejected clipboard access without throwing', async () => {
  assert.equal(await copyText(undefined, 'code'), false);
  assert.equal(await copyText({}, 'code'), false);
  assert.equal(await copyText({ writeText: async () => { throw new Error('Permission denied'); } }, 'code'), false);
});

test('the app routes copy actions through the safe clipboard adapter', () => {
  assert.match(appSource, /LearnPythonClipboard\.copyText\(navigator\.clipboard, code\)/);
  assert.doesNotMatch(appSource, /navigator\.clipboard\.writeText/);
  assert.match(appSource, /Copy failed — select the code and copy it manually/);
});
