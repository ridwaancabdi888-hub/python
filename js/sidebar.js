(function exposeSidebarController(globalScope) {
  const FOCUSABLE_SELECTOR = 'a[href], button:not([disabled]), [tabindex]:not([tabindex="-1"])';

  function createSidebarController({ sidebar, scrim, toggle, mediaQuery, document }) {
    function isOpen() {
      return sidebar.classList.contains('open');
    }

    function focusableItems() {
      return [...sidebar.querySelectorAll(FOCUSABLE_SELECTOR)]
        .filter(element => !element.hidden && element.getAttribute('aria-hidden') !== 'true');
    }

    function syncVisibility() {
      const hidden = mediaQuery.matches && !isOpen();
      sidebar.inert = hidden;
      if (hidden) sidebar.setAttribute('aria-hidden', 'true');
      else sidebar.removeAttribute('aria-hidden');
    }

    function open() {
      sidebar.classList.add('open');
      scrim.classList.add('show');
      toggle.setAttribute('aria-expanded', 'true');
      toggle.setAttribute('aria-label', 'Close lessons menu');
      syncVisibility();
      focusableItems()[0]?.focus();
    }

    function close({ restoreFocus = false } = {}) {
      const wasOpen = isOpen();
      sidebar.classList.remove('open');
      scrim.classList.remove('show');
      toggle.setAttribute('aria-expanded', 'false');
      toggle.setAttribute('aria-label', 'Open lessons menu');
      syncVisibility();
      if (restoreFocus && wasOpen) toggle.focus();
    }

    function handleKeydown(event) {
      if (!mediaQuery.matches || !isOpen()) return;
      if (event.key === 'Escape') {
        event.preventDefault();
        close({ restoreFocus: true });
        return;
      }
      if (event.key !== 'Tab') return;

      const items = focusableItems();
      if (items.length === 0) {
        event.preventDefault();
        toggle.focus();
        return;
      }
      const first = items[0];
      const last = items[items.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    }

    function handleViewportChange() {
      close();
    }

    toggle.addEventListener('click', () => isOpen() ? close() : open());
    scrim.addEventListener('click', () => close({ restoreFocus: true }));
    document.addEventListener('keydown', handleKeydown);
    mediaQuery.addEventListener?.('change', handleViewportChange);
    syncVisibility();

    return { close, isOpen, open };
  }

  const helpers = { createSidebarController };
  if (typeof module !== 'undefined' && module.exports) module.exports = helpers;
  globalScope.LearnPythonSidebar = helpers;
}(typeof globalThis !== 'undefined' ? globalThis : window));
