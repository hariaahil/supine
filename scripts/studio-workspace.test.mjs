import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const page = readFileSync(new URL("../src/app/page.tsx", import.meta.url), "utf8");

test("workspace navigation has five categorized destinations", () => {
  for (const section of ["overview", "create", "projects", "pipeline", "pc-tools"]) {
    assert.match(page, new RegExp(`href="#${section}"`));
    assert.match(page, new RegExp(`activeSection === "${section}"`));
  }
});

test("workspace renders only the selected category and supports browser history", () => {
  for (const section of ["overview", "create", "projects", "pipeline", "pc-tools"]) {
    assert.match(page, new RegExp(`activeSection === "${section}" && <>`));
  }
  assert.match(page, /addEventListener\("hashchange"/);
  assert.match(page, /addEventListener\("popstate"/);
});

test("account menu is embedded in the page entry and uses same-origin auth APIs", () => {
  assert.doesNotMatch(page, /import\s+AccountPanel\s+from/);
  assert.match(page, /function AccountPanel\(\)/);
  assert.match(page, /\/api\/auth\/get-session/);
  assert.match(page, /authRequest\\("sign-in\\/email"/);
});

test("successful authentication refreshes projects and saved PC pairing", () => {
  assert.match(page, /frameforge:auth-changed/);
  assert.match(page, /window\.addEventListener\("frameforge:auth-changed"/);
});
