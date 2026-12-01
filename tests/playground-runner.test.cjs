const test = require('node:test');
const assert = require('node:assert/strict');

const { createPlaygroundRunner, formatPythonError } = require('../js/playground-runner.js');

// Tracebacks exactly as Pyodide 0.27.7 reports them (captured from a real run).
const PYODIDE_RUNTIME_ERROR = [
  'Traceback (most recent call last):',
  '  File "/lib/python312.zip/_pyodide/_base.py", line 597, in eval_code_async',
  '    await CodeRunner(',
  '  File "/lib/python312.zip/_pyodide/_base.py", line 411, in run_async',
  '    coroutine = eval(self.code, globals, locals)',
  '                ^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^',
  '  File "main.py", line 3, in <module>',
  '    f()',
  '  File "main.py", line 2, in f',
  '    return 1/0',
  '           ~^~',
  'ZeroDivisionError: division by zero',
  ''
].join('\n');

const PYODIDE_SYNTAX_ERROR = [
  'Traceback (most recent call last):',
  '  File "/lib/python312.zip/_pyodide/_base.py", line 597, in eval_code_async',
  '    await CodeRunner(',
  '          ^^^^^^^^^^^',
  '  File "/lib/python312.zip/_pyodide/_base.py", line 285, in __init__',
  '    self.ast = next(self._gen)',
  '               ^^^^^^^^^^^^^^^',
  '  File "<exec>", line 1',
  '    print(  ',
  '         ^',
  "SyntaxError: '(' was never closed",
  ''
].join('\n');

const encode = text => new TextEncoder().encode(text);

function fakeRuntime(program) {
  const runtime = {
    namespaces: [],
    runs: [],
    stdout: null,
    stderr: null,
    stdin: null,
    setStdout(options) { this.stdout = options; },
    setStderr(options) { this.stderr = options; },
    setStdin(options) { this.stdin = options; },
    toPy(value) {
      const namespace = { value: { ...value }, destroyed: false, destroy() { this.destroyed = true; } };
      this.namespaces.push(namespace);
      return namespace;
    },
    async runPythonAsync(code, options) {
      this.runs.push({ code, options });
      return program({
        print: text => this.stdout.write(encode(text)),
        printError: text => this.stderr.write(encode(text)),
        input: prompt => {
          this.stdout.write(encode(prompt));
          const line = this.stdin.stdin();
          if (line === null || line === undefined) {
            throw new Error('Traceback (most recent call last):\n  File "main.py", line 1, in <module>\nEOFError: EOF when reading a line\n');
          }
          return line;
        }
      }, options);
    }
  };
  return runtime;
}

function setup(program, answers = []) {
  const runtime = fakeRuntime(program);
  const prompts = [];
  const run = createPlaygroundRunner({
    loadRuntime: async () => runtime,
    askForInput: message => { prompts.push(message); return answers.shift(); }
  });
  const chunks = [];
  const execute = code => run(code, { onOutput: (text, stream) => chunks.push({ text, stream }) });
  const outputText = () => chunks.map(chunk => chunk.text).join('');
  return { runtime, prompts, chunks, execute, outputText };
}

test('Pyodide runner frames are removed so the traceback matches `python main.py`', () => {
  assert.equal(formatPythonError({ message: PYODIDE_RUNTIME_ERROR }), [
    'Traceback (most recent call last):',
    '  File "main.py", line 3, in <module>',
    '    f()',
    '  File "main.py", line 2, in f',
    '    return 1/0',
    '           ~^~',
    'ZeroDivisionError: division by zero'
  ].join('\n'));
});

test('syntax errors keep the source line and caret and name main.py', () => {
  assert.equal(formatPythonError({ message: PYODIDE_SYNTAX_ERROR }), [
    'Traceback (most recent call last):',
    '  File "main.py", line 1',
    '    print(  ',
    '         ^',
    "SyntaxError: '(' was never closed"
  ].join('\n'));
});

test('standard-library frames of a real error are kept', () => {
  const message = [
    'Traceback (most recent call last):',
    '  File "/lib/python312.zip/_pyodide/_base.py", line 597, in eval_code_async',
    '    await CodeRunner(',
    '  File "main.py", line 2, in <module>',
    '    json.loads("x")',
    '  File "/lib/python312.zip/json/__init__.py", line 346, in loads',
    '    return _default_decoder.decode(s)',
    'json.decoder.JSONDecodeError: Expecting value: line 1 column 1 (char 0)'
  ].join('\n');
  const formatted = formatPythonError({ message });
  assert.doesNotMatch(formatted, /_pyodide/);
  assert.match(formatted, /json\/__init__\.py", line 346, in loads\n    return _default_decoder\.decode\(s\)/);
});

test('non-Python errors are shown unchanged', () => {
  assert.equal(formatPythonError(new Error('Could not download Pyodide.')), 'Could not download Pyodide.');
  assert.equal(formatPythonError('boom'), 'boom');
});

test('output printed before an error is delivered and the error is returned separately', async () => {
  const { execute, outputText } = setup(({ print }) => {
    print('before\n');
    throw new Error(PYODIDE_RUNTIME_ERROR);
  });

  const result = await execute('print("before")\n1/0');
  assert.equal(outputText(), 'before\n');
  assert.equal(result.ok, false);
  assert.match(result.error, /^Traceback[\s\S]*ZeroDivisionError: division by zero$/);
  assert.doesNotMatch(result.error, /_pyodide/);
});

test('text printed without a newline is not lost', async () => {
  const { execute, chunks, runtime } = setup(({ print, printError }) => {
    print('Loading');
    print('... done');
    printError('warning');
  });

  const result = await execute('print("Loading", end="")');
  assert.deepEqual(result, { ok: true, value: null });
  assert.deepEqual(chunks, [
    { text: 'Loading', stream: 'stdout' },
    { text: '... done', stream: 'stdout' },
    { text: 'warning', stream: 'stderr' }
  ]);
  assert.equal(typeof runtime.stdout.write, 'function');
  assert.equal(runtime.stdout.batched, undefined);
});

test('multi-byte characters split across writes are decoded correctly', async () => {
  const bytes = encode('Soo dhawoow — é\n');
  const harness = setup(() => {
    harness.runtime.stdout.write(bytes.slice(0, 13)); // splits the "—" character
    harness.runtime.stdout.write(bytes.slice(13));
  });

  await harness.execute('print("Soo dhawoow — é")');
  assert.equal(harness.outputText(), 'Soo dhawoow — é\n');
});

test('every run gets a fresh __main__ namespace that is released afterwards', async () => {
  const { execute, runtime } = setup(() => undefined);

  await execute('x = 42');
  await execute('print(x)');

  assert.equal(runtime.runs.length, 2);
  const [first, second] = runtime.runs.map(run => run.options);
  assert.notStrictEqual(first.globals, second.globals);
  assert.equal(first.filename, 'main.py');
  assert.deepEqual(first.globals.value, { __name__: '__main__' });
  assert.ok(runtime.namespaces.every(namespace => namespace.destroyed));
});

test('the namespace is released when the program fails', async () => {
  const { execute, runtime } = setup(() => { throw new Error(PYODIDE_SYNTAX_ERROR); });
  const result = await execute('print(');
  assert.equal(result.ok, false);
  assert.equal(runtime.namespaces[0].destroyed, true);
});

test('input() asks with the pending prompt and echoes the answer like a terminal', async () => {
  const { execute, prompts, outputText, chunks } = setup(({ input, print }) => {
    const first = input('First: ');
    const second = input('Second: ');
    print(`${Number(first) + Number(second)}\n`);
  }, ['7', '5']);

  const result = await execute('...');
  assert.equal(result.ok, true);
  assert.deepEqual(prompts, ['First:', 'Second:']);
  assert.equal(outputText(), 'First: 7\nSecond: 5\n12\n');
  assert.deepEqual(chunks.filter(chunk => chunk.stream === 'stdin').map(chunk => chunk.text), ['7\n', '5\n']);
});

test('input() without a prompt uses a generic question and only keeps the first line', async () => {
  const { execute, prompts, outputText } = setup(({ input, print }) => {
    print(`[${input('')}]\n`);
  }, ['one\ntwo']);

  await execute('print(input())');
  assert.deepEqual(prompts, ['Input for your program']);
  assert.equal(outputText(), 'one\n[one]\n');
});

test('the prompt is taken from the text after the last newline', async () => {
  const { execute, prompts } = setup(({ input, print }) => {
    print('Menu\n1. Add\n2. Quit\nChoose: ');
    input('');
  }, ['1']);

  await execute('...');
  assert.deepEqual(prompts, ['Choose:']);
});

test('cancelling the input dialog ends input (EOFError) instead of hanging', async () => {
  const { execute, outputText } = setup(({ input }) => { input('Name: '); }, [null]);

  const result = await execute('input("Name: ")');
  assert.equal(result.ok, false);
  assert.match(result.error, /EOFError: EOF when reading a line$/);
  assert.equal(outputText(), 'Name: ');
});

test('the last expression value is returned and proxies are released', async () => {
  let destroyed = false;
  const { execute } = setup(() => ({ toString: () => '[1, 2, 3]', destroy() { destroyed = true; } }));
  assert.deepEqual(await execute('[1, 2, 3]'), { ok: true, value: '[1, 2, 3]' });
  assert.equal(destroyed, true);
});

test('runtime download failures reject and the runner can be used again', async () => {
  let attempts = 0;
  const runtime = fakeRuntime(() => undefined);
  const run = createPlaygroundRunner({
    loadRuntime: async () => {
      attempts += 1;
      if (attempts === 1) throw new Error('Could not download Pyodide. Check your internet connection.');
      return runtime;
    },
    askForInput: () => null
  });

  await assert.rejects(run('print(1)', { onOutput() {} }), /Could not download Pyodide/);
  assert.deepEqual(await run('print(1)', { onOutput() {} }), { ok: true, value: null });
});

test('a second run cannot start while one is still running', async () => {
  let finish;
  const runtime = fakeRuntime(() => new Promise(resolve => { finish = resolve; }));
  const run = createPlaygroundRunner({ loadRuntime: async () => runtime, askForInput: () => null });

  const first = run('import asyncio', { onOutput() {} });
  await new Promise(resolve => setImmediate(resolve));
  await assert.rejects(run('print(1)', { onOutput() {} }), /already running/);
  finish();
  assert.equal((await first).ok, true);
});
