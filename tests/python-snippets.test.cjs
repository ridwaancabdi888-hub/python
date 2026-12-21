const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const vm = require('node:vm');
const { spawnSync } = require('node:child_process');

const root = path.join(__dirname, '..');

// Snippets that are deliberately not Python (shown as terminal commands).
const NOT_PYTHON = new Set(['lesson:installing-python:code']);

function loadSnippets() {
  const context = vm.createContext({});
  vm.runInContext(fs.readFileSync(path.join(root, 'js/lessons.js'), 'utf8'), context, { filename: 'js/lessons.js' });
  const { lessons, projects } = vm.runInContext('({ lessons: LESSONS, projects: PROJECTS })', context);
  const snippets = [];
  for (const lesson of lessons) {
    snippets.push({ name: `lesson:${lesson.id}:code`, code: lesson.code });
    snippets.push({ name: `lesson:${lesson.id}:solution`, code: lesson.solution });
  }
  for (const project of projects) snippets.push({ name: `project:${project.id}`, code: project.code });
  return snippets.filter(snippet => !NOT_PYTHON.has(snippet.name));
}

/**
 * Line numbers where a single-line Python string ('...' or "...") runs into a
 * line break. Inside a JS template literal, a "\n" written in lessons.js
 * becomes a real newline, which turns `print("a\nb")` into a SyntaxError.
 */
function unterminatedStringLines(code) {
  const lines = [];
  let line = 1;
  for (let i = 0; i < code.length; i += 1) {
    const char = code[i];
    if (char === '\n') { line += 1; continue; }
    if (char === '#') { while (i + 1 < code.length && code[i + 1] !== '\n') i += 1; continue; }
    if (char !== '"' && char !== "'") continue;
    const quote = code.startsWith(char.repeat(3), i) ? char.repeat(3) : char;
    const startLine = line;
    i += quote.length;
    for (; i < code.length; i += 1) {
      if (code[i] === '\\') { if (code[i + 1] === '\n') line += 1; i += 1; continue; }
      if (code.startsWith(quote, i)) { i += quote.length - 1; break; }
      if (code[i] === '\n') {
        line += 1;
        if (quote.length === 1) { lines.push(startLine); break; }
      }
    }
  }
  return lines;
}

test('the string scanner flags a line break inside a one-line string only', () => {
  assert.deepEqual(unterminatedStringLines('print("a\nb")'), [1]);
  assert.deepEqual(unterminatedStringLines('x = 1\nprint(\'a\nb\')'), [2]);
  assert.deepEqual(unterminatedStringLines('print("a\\nb")'), []);
  assert.deepEqual(unterminatedStringLines('text = """one\ntwo"""\nprint(f"{d[\'k\']}")  # it\'s fine'), []);
});

test('no Python snippet has a string literal broken across lines', () => {
  const broken = loadSnippets()
    .map(snippet => ({ name: snippet.name, lines: unterminatedStringLines(snippet.code) }))
    .filter(result => result.lines.length > 0);
  assert.deepEqual(broken, [], 'Write "\\\\n" in lessons.js so the browser shows a Python \\n escape');
});

test('every Python snippet compiles with python3', t => {
  const probe = spawnSync('python3', ['--version'], { encoding: 'utf8' });
  if (probe.error || probe.status !== 0) { t.skip('python3 is not installed'); return; }
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'learn-python-snippets-'));
  try {
    const file = path.join(dir, 'snippets.json');
    fs.writeFileSync(file, JSON.stringify(loadSnippets()));
    const checker = [
      'import json, sys',
      'failures = []',
      'for s in json.load(open(sys.argv[1], encoding="utf-8")):',
      '    try:',
      '        compile(s["code"], s["name"], "exec")',
      '    except SyntaxError as error:',
      '        failures.append(f"{s[\'name\']}: {error.msg} (line {error.lineno})")',
      'print("\\n".join(failures))',
    ].join('\n');
    const result = spawnSync('python3', ['-I', '-c', checker, file], { encoding: 'utf8' });
    assert.equal(result.status, 0, result.stderr);
    assert.equal(result.stdout.trim(), '', `Snippets that do not compile:\n${result.stdout}`);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
