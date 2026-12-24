const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { spawnSync } = require('node:child_process');

const root = path.join(__dirname, '..');
const hasPython = (() => {
  const probe = spawnSync('python3', ['--version'], { encoding: 'utf8' });
  return !probe.error && probe.status === 0;
})();

function projectCode(id) {
  const context = vm.createContext({});
  vm.runInContext(fs.readFileSync(path.join(root, 'js/lessons.js'), 'utf8'), context, { filename: 'js/lessons.js' });
  const project = vm.runInContext('PROJECTS', context).find(item => item.id === id);
  assert.ok(project, `project ${id} exists`);
  return project.code;
}

// Runs a project the way a learner would, typing `lines` at its prompts.
function play(id, lines, preamble = '') {
  const result = spawnSync('python3', ['-I', '-c', preamble + projectCode(id)], {
    input: lines.map(line => `${line}\n`).join(''),
    encoding: 'utf8',
    timeout: 10000,
  });
  assert.equal(result.status, 0, result.stderr);
  return result.stdout;
}

const options = { skip: hasPython ? false : 'python3 is not installed' };

test('to-do list: 0, negative and non-numeric task numbers mark nothing complete', options, () => {
  // Add A and B, try to complete 0, -1 and "x", then complete 2 and view.
  const output = play('todo-list', ['2', 'A', '2', 'B', '3', '0', '3', '-1', '3', 'x', '3', '2', '1', '4']);
  assert.equal(output.split('Invalid task number.').length - 1, 3);
  assert.match(output, /1\. \[ \] A\n2\. \[✓\] B\n\n1\. View/);
});

test('guessing game: guesses outside 1 to 100 are refused and not counted', options, () => {
  const fixedSecret = 'import random\nrandom.randint = lambda low, high: 42\n';
  const output = play('guessing-game', ['150', '0', '42'], fixedSecret);
  assert.equal(output.split('Pick a number from 1 to 100.').length - 1, 2);
  assert.doesNotMatch(output, /Higher!|Lower!/);
  assert.match(output, /Correct in 1 attempts!/);
});

test('calculator: an operation typed with spaces still works', options, () => {
  assert.match(play('calculator', ['6', ' + ', '2']), /Result: 8\.0/);
  assert.match(play('calculator', ['6', '/', '0']), /Result: Cannot divide by zero/);
  assert.match(play('calculator', ['6', '%', '2']), /Result: Unknown operation/);
});
