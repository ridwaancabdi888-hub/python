(function exposePlaygroundRunner(globalScope) {
  const PROGRAM_FILENAME = 'main.py';

  function runtimeHelpers() {
    return globalScope.LearnPythonRuntime || require('./runtime-loader.js');
  }

  function isPyodideInternalFrame(line) {
    const match = /^ {2}File "([^"]*)"/.exec(line);
    return Boolean(match) && match[1].includes('/_pyodide/');
  }

  // Pyodide tracebacks start with frames from its own runner
  // (/lib/python3xx.zip/_pyodide/_base.py). Learners should see the same
  // traceback `python main.py` prints, so those frames are removed and the
  // anonymous "<exec>" file is shown as main.py.
  function formatPythonError(error) {
    const message = error && typeof error.message === 'string' ? error.message : String(error);
    if (!message.startsWith('Traceback (most recent call last):')) return message;

    const lines = message.replace(/\n+$/, '').split('\n');
    const kept = [];
    let skippingFrame = false;
    for (const line of lines) {
      if (/^ {2}File "/.test(line)) {
        skippingFrame = isPyodideInternalFrame(line);
      } else if (!line.startsWith('    ')) {
        skippingFrame = false;
      }
      if (!skippingFrame) kept.push(line.replace(/^( {2}File )"<exec>"/, `$1"${PROGRAM_FILENAME}"`));
    }
    return kept.join('\n');
  }

  function createStreamWriter(onOutput, stream) {
    const decoder = typeof TextDecoder === 'function' ? new TextDecoder() : null;
    return bytes => {
      const text = decoder ? decoder.decode(bytes, { stream: true }) : String.fromCharCode(...bytes);
      if (text) onOutput(text, stream);
      return bytes.length;
    };
  }

  function createPlaygroundRunner({ loadRuntime, askForInput }) {
    let running = false;

    return async function runProgram(code, { onOutput }) {
      if (running) throw new Error('A program is already running.');
      running = true;
      let currentLine = '';
      const emit = (text, stream = 'stdout') => {
        const lastBreak = text.lastIndexOf('\n');
        currentLine = lastBreak === -1 ? currentLine + text : text.slice(lastBreak + 1);
        onOutput(text, stream);
      };

      try {
        const runtime = await loadRuntime();
        // Unbuffered writers: text printed without a newline (print(..., end=""),
        // input prompts) is shown instead of waiting for a line break forever.
        runtime.setStdout({ write: createStreamWriter(emit, 'stdout') });
        runtime.setStderr({ write: createStreamWriter(emit, 'stderr') });
        // Without a stdin handler every input() call fails with
        // "OSError: [Errno 29] I/O error" in the browser.
        runtime.setStdin({
          stdin: () => {
            const answer = askForInput(currentLine.trim() || 'Input for your program');
            if (answer === null || answer === undefined) return null; // Cancel = end of input (EOFError).
            const line = String(answer).split(/\r?\n/)[0];
            emit(`${line}\n`, 'stdin');
            return line;
          }
        });

        // Each run starts from a fresh module namespace, like `python main.py`:
        // names defined by an earlier run no longer hide a NameError.
        const namespace = runtime.toPy({ __name__: '__main__' });
        try {
          const result = await runtime.runPythonAsync(code, { globals: namespace, filename: PROGRAM_FILENAME });
          return { ok: true, value: runtimeHelpers().consumeRuntimeResult(result) };
        } catch (error) {
          return { ok: false, error: formatPythonError(error) };
        } finally {
          if (typeof namespace?.destroy === 'function') namespace.destroy();
        }
      } finally {
        running = false;
      }
    };
  }

  const helpers = { createPlaygroundRunner, formatPythonError };
  if (typeof module !== 'undefined' && module.exports) module.exports = helpers;
  globalScope.LearnPythonPlayground = helpers;
}(typeof globalThis !== 'undefined' ? globalThis : window));
