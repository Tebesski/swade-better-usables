import assert from "node:assert/strict";
import test from "node:test";
import {playSound} from "../scripts/sound.mjs";

test("saved matches play immediately while an authorised client refreshes the wildcard", async t => {
  const storedGame = globalThis.game;
  t.after(() => { globalThis.game = storedGame; });
  const wildcard = "potion*.ogg";
  const saved = ["potion-saved.ogg"];
  const fresh = ["potion-new.ogg"];
  const refresh = Promise.withResolvers();
  const played = [], loaded = [], lookups = [];
  const cues = {
    resolveFiles(path) { lookups.push(path); return refresh.promise; },
    async play(path, options) { played.push({path, ...options}); },
    preload(entries) { loaded.push(...entries); }
  };
  globalThis.game = {modules: new Map([["swade-sound-engine", {api: cues}]]), user: {can: () => true}};
  await playSound({path: wildcard, matches: saved});
  assert.deepEqual(played, [{path: wildcard, files: saved, broadcast: true}]);
  assert.deepEqual(lookups, [wildcard]);
  assert.deepEqual(loaded, []);
  refresh.resolve(fresh);
  await new Promise(setImmediate);
  assert.deepEqual(loaded, [{path: wildcard, files: fresh}]);
  await playSound({path: wildcard, matches: saved});
  assert.deepEqual(played.at(-1), {path: wildcard, files: fresh, broadcast: true});
  assert.equal(lookups.length, 1);
});

test("players without browse permissions can broadcast an indexed sound using Foundry alone", async t => {
  const previous = {game: globalThis.game, foundry: globalThis.foundry};
  t.after(() => Object.assign(globalThis, previous));
  const played = [];
  globalThis.game = {user: {can: () => false}, modules: new Map()};
  globalThis.foundry = {audio: {AudioHelper: {play(data, broadcast) { played.push({data, broadcast}); }}}};
  await playSound({path: "elixir*.ogg", matches: ["elixir.ogg"]});
  assert.deepEqual(played, [{data:{src: "elixir.ogg", autoplay: true, channel: "interface"}, broadcast: true}]);
});
