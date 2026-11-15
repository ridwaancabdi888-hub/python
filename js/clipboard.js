(function exposeClipboard(globalScope) {
  async function copyText(clipboard, value) {
    if (!clipboard || typeof clipboard.writeText !== 'function') return false;

    try {
      await clipboard.writeText(String(value));
      return true;
    } catch {
      return false;
    }
  }

  const helpers = { copyText };
  if (typeof module !== 'undefined' && module.exports) module.exports = helpers;
  globalScope.LearnPythonClipboard = helpers;
}(typeof globalThis !== 'undefined' ? globalThis : window));
