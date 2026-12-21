type Browser = Pick<
  Window,
  "location" | "history" | "setTimeout" | "clearTimeout"
>;

// Keep filtering synchronous. Coalesce only the browser history writes, which
// can be rate-limited independently of the input and the native dialog.
export function catalogNavigation(
  browser: Browser,
  setHash: (hash: string) => void,
) {
  let pending: { from: string; next: string; timer: number } | undefined;

  // A browser may throttle replaceState. Keep the rendered fragment and
  // the last observed browser fragment together even if the write failed.
  let rendered = browser.location.hash;
  let observed = rendered;

  function show(hash: string) {
    rendered = hash;
    observed = browser.location.hash;
    setHash(hash);
  }

  function cancel() {
    if (pending) browser.clearTimeout(pending.timer);
    pending = undefined;
  }

  function replace(hash: string) {
    const { history, location } = browser;
    if (location.hash === hash) return;
    const before = location.href;
    try {
      history.replaceState(
        history.state,
        "",
        location.pathname + location.search + hash,
      );
    } catch {
      // The local search is already current even when history is throttled.
    }
    // A throttled write can also be ignored silently. Clear the fragment
    // on close so the same link can open the catalog again.
    if (!hash && location.href === before) {
      try {
        location.replace("#");
      } catch {
        // Navigation may also be throttled. The dialog stays closed.
      }
    }
  }

  function flush() {
    const edit = pending;
    cancel();
    if (edit && browser.location.href === edit.from) {
      replace(edit.next);
      observed = browser.location.hash;
    }
  }

  return {
    cancel,
    flush,
    sync() {
      cancel();
      show(browser.location.hash);
    },
    search(next: string) {
      cancel();
      show(next);
      pending = {
        from: browser.location.href,
        next,
        timer: browser.setTimeout(flush, 400),
      };
    },
    correct(from: string, next: string) {
      // The URL can already have changed while hashchange is still queued.
      if (pending || rendered !== from || browser.location.hash !== observed)
        return;
      replace(next);
      show(next);
    },
    close() {
      cancel();
      replace("");
      show("");
    },
  };
}
