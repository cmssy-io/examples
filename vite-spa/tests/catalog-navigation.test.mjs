import { test } from "node:test";
import assert from "node:assert/strict";
import { catalogNavigation } from "../src/lib/catalog-navigation.ts";

function setup() {
  const timers = new Map();
  let time = 0;
  const writes = [];
  const location = new URL("https://example.test/pl?editor=1#catalog");
  location.replace = (hash) => {
    location.hash = hash;
  };
  const history = {
    state: { editor: true },
    replaceState(state, title, url) {
      writes.push({ state, url });
      location.href = new URL(url, location).href;
    },
  };
  const browser = {
    history,
    location,
    setTimeout(fn) {
      timers.set(++time, fn);
      return time;
    },
    clearTimeout(id) {
      timers.delete(id);
    },
  };
  const view = { hash: location.hash };
  const nav = catalogNavigation(browser, (hash) => {
    view.hash = hash;
  });
  return {
    nav,
    view,
    history,
    location,
    writes,
    timers,
    tick() {
      for (const fn of [...timers.values()]) fn();
    },
  };
}

test("150 quick edits update the input immediately but write history only once", () => {
  const { nav, view, writes, timers, tick } = setup();
  for (let n = 150; n >= 1; n--) {
    const next = "#catalog?q=" + "a".repeat(n);
    nav.search(next);
    assert.equal(view.hash, next);
  }
  assert.equal(writes.length, 0);
  assert.equal(timers.size, 1);
  tick();
  assert.deepEqual(writes, [
    { state: { editor: true }, url: "/pl?editor=1#catalog?q=a" },
  ]);
});

test("close cancels the last edit and stays responsive when history is throttled", () => {
  const { nav, view, location, history, timers, tick } = setup();
  history.replaceState = () => {
    throw new DOMException("Too frequent", "SecurityError");
  };
  nav.search("#catalog?q=6205");
  tick();
  assert.equal(view.hash, "#catalog?q=6205");
  nav.search("#catalog?q=620");
  nav.close();
  assert.equal(timers.size, 0);
  assert.equal(location.hash, "");
  assert.equal(view.hash, "");
  assert.equal(location.search, "?editor=1");
});

test("a pending edit cannot overwrite navigation, close or unmount", () => {
  const { nav, view, location, writes, tick } = setup();
  nav.search("#catalog?q=old");
  location.hash = "#catalog?category=parts";
  tick();
  nav.sync();
  assert.equal(view.hash, "#catalog?category=parts");
  nav.search("#catalog?q=new");
  nav.cancel();
  tick();
  assert.equal(writes.length, 0);
  nav.search("#catalog?q=last");
  nav.close();
  tick();
  assert.equal(view.hash, "");
  assert.deepEqual(
    writes.map((w) => w.url),
    ["/pl?editor=1"],
  );
});

test("an immediate product click saves the current search for Back", () => {
  const { nav, location, writes, tick } = setup();
  nav.search("#catalog?q=6205");
  nav.flush();
  assert.equal(location.hash, "#catalog?q=6205");
  location.hash = "#catalog?product=bearing&q=6205";
  nav.sync();
  tick();
  assert.equal(writes.length, 1);
  assert.equal(location.hash, "#catalog?product=bearing&q=6205");
});

test("a silently ignored close still removes the old fragment", () => {
  const { nav, view, location, history } = setup();
  history.replaceState = () => {};
  nav.close();
  assert.equal(view.hash, "");
  assert.equal(location.hash, "");
  location.hash = "#catalog";
  nav.sync();
  assert.equal(view.hash, "#catalog");
});

test("a stale page is replaced without creating another history entry", () => {
  const { nav, view, location, writes } = setup();
  location.hash = "#catalog?q=bolt&page=45";
  nav.sync();
  nav.correct(location.hash, "#catalog?q=bolt&page=2");
  assert.equal(view.hash, "#catalog?q=bolt&page=2");
  assert.equal(location.hash, view.hash);
  assert.deepEqual(writes, [
    { state: { editor: true }, url: "/pl?editor=1#catalog?q=bolt&page=2" },
  ]);
});

test("late corrections preserve a new category before hashchange fires", () => {
  const { nav, view, location, writes } = setup();
  const previous = "#catalog?category=parts&page=5";
  location.hash = previous;
  nav.sync();
  location.hash = "#catalog?category=bolts";
  nav.correct(previous, "#catalog?category=parts&page=2");
  assert.equal(location.hash, "#catalog?category=bolts");
  assert.deepEqual(writes, []);
  nav.sync();
  assert.equal(view.hash, "#catalog?category=bolts");
});

test("late corrections preserve a newer search waiting for its history write", () => {
  const { nav, view, location, tick } = setup();
  const previous = "#catalog?page=5";
  location.hash = previous;
  nav.sync();
  nav.search("#catalog?q=new");
  nav.correct(previous, "#catalog?page=2");
  assert.equal(view.hash, "#catalog?q=new");
  tick();
  assert.equal(location.hash, view.hash);
});

test("throttling cannot strand a second correction when inventory shrinks twice", () => {
  const { nav, view, location, history } = setup();
  location.hash = "#catalog?page=5";
  nav.sync();
  const write = history.replaceState;
  history.replaceState = () => {};
  nav.correct("#catalog?page=5", "#catalog?page=2");
  assert.equal(view.hash, "#catalog?page=2");
  assert.equal(location.hash, "#catalog?page=5");
  history.replaceState = write;
  nav.correct("#catalog?page=2", "#catalog");
  assert.equal(view.hash, "#catalog");
  assert.equal(location.hash, "#catalog");
});

test("after a throttled correction a new category still wins", () => {
  const { nav, view, location, history } = setup();
  location.hash = "#catalog?page=5";
  nav.sync();
  history.replaceState = () => {
    throw new DOMException("Too frequent", "SecurityError");
  };
  nav.correct("#catalog?page=5", "#catalog?page=2");
  nav.correct("#catalog?page=5", "#catalog?page=3");
  assert.equal(view.hash, "#catalog?page=2");
  location.hash = "#catalog?category=parts";
  nav.correct("#catalog?page=2", "#catalog");
  assert.equal(view.hash, "#catalog?page=2");
  nav.sync();
  assert.equal(view.hash, "#catalog?category=parts");
});
