import { LEGACY_ID, MODULE_ID, effectsAPI, flagPath, parseFlagGroups, updateUsable, usableFlags } from "./data.mjs";
import { writePools } from "./pools.mjs";

export const SOUND_RULES = "soundRules";
const savingSounds = new WeakMap();
const wildcardMatches = new Map();
const WILDCARD_CACHE_MS = 10_000;
const rulesKey = `${MODULE_ID}.${SOUND_RULES}`;
const legacyRulesKey = `${LEGACY_ID}.${SOUND_RULES}`;
let cachedRules;
const soundEngine = () => game.modules?.get("swade-sound-engine")?.api;

function preloadRules() {
  soundEngine()?.preload?.(soundRules().map(({path, matches}) => ({path, files: matches})));
}

export function preloadUsableSound(sound) {
  if (sound) soundEngine()?.preload?.([{path: sound.path, files: sound.matches}]);
}

export function soundRules() {
  if (cachedRules) return cachedRules;
  const settings = game.settings.storage.get("world");
  const rules = settings.getSetting(rulesKey)?.value ?? settings.getSetting(legacyRulesKey)?.value;
  const result = Array.isArray(rules) ? rules : [];
  if (game.ready) cachedRules = result;
  return result;
}

export function watchSoundRules() {
  Hooks.once("ready", preloadRules);
  for (const action of ["create", "update", "delete"]) Hooks.on(`${action}Setting`, setting => {
    if (setting.key !== rulesKey && setting.key !== legacyRulesKey) return;
    cachedRules = undefined;
    if (game.ready) preloadRules();
  });
}

export function pickerPath(path) {
  const wildcard = path.indexOf("*");
  return wildcard < 0 ? path : path.slice(0, path.lastIndexOf("/", wildcard) + 1);
}

async function browseMatchingFiles(path) {
  const Picker = CONFIG.ux.FilePicker;
  const forge = globalThis.ForgeVTT?.ASSETS_LIBRARY_URL_PREFIX;
  if (forge && path.startsWith(forge)) {
    const {files} = await Picker.browse("forgevtt", path, {wildcard: true, extensions: [".ogg", ".mp3", ".wav", ".flac", ".webm", ".m4a", ".aac", ".opus"]});
    return files ?? [];
  }
  const picker = new Picker({ type: "audio", current: path });
  const { activeSource, extensions } = picker;
  const { bucket } = picker.sources[activeSource];
  const target = Picker.matchS3URL(path)?.groups.key ?? path;
  const { files } = await Picker.browse(activeSource, target, { bucket, extensions, wildcard: true });
  return files ?? [];
}

function matchingFiles(path, refresh = false) {
  const cached = wildcardMatches.get(path);
  if (cached && (cached.expires === Infinity || (!refresh && Date.now() < cached.expires))) return cached.promise;
  if (!cached && wildcardMatches.size >= 64) wildcardMatches.delete(wildcardMatches.keys().next().value);

  const entry = {expires: Infinity};
  let timer;
  const timeout = new Promise(resolve => { timer = setTimeout(() => resolve([]), 12000); });
  const shared = soundEngine()?.resolveFiles;
  const lookup = shared ? shared(path, {refresh}) : browseMatchingFiles(path);
  entry.promise = Promise.race([lookup, timeout]).then(files => {
    entry.files = files;
    entry.expires = Date.now() + WILDCARD_CACHE_MS;
    return files;
  }, error => {
    if (wildcardMatches.get(path) === entry) wildcardMatches.delete(path);
    throw error;
  }).finally(() => clearTimeout(timer));
  wildcardMatches.set(path, entry);
  return entry.promise;
}

export function parseSoundFlags(expression) {
  return parseFlagGroups(expression, "SBC.InvalidSFXFlags");
}

export function soundForItem(item) {
  const flagsOnItem = usableFlags(item);
  const path = typeof flagsOnItem.sound === "string" && flagsOnItem.sound.trim();
  if (path) return { path, matches: flagsOnItem.soundMatches ?? [] };
  const rules = soundRules();
  if (!rules.length) return null;
  const flags = new Set(effectsAPI().getFlags(item));
  return rules.find(rule => typeof rule?.path === "string" && rule.path.trim() && Array.isArray(rule.groups)
    && rule.groups.some(group => Array.isArray(group) && group.length && group.every(flag => flags.has(flag)))) ?? null;
}

export async function cacheSoundMatches(path) {
  if (!path.includes("*") || !game.user.can("FILES_BROWSE")) return [];
  try {
    return await matchingFiles(path, true);
  } catch (error) {
    ui.notifications.warn(error.message);
    return [];
  }
}

export async function setSound(item, path) {
  const save = {};
  savingSounds.set(item, save);
  try {
    const files = !game.user.can("FILES_BROWSE") && path === usableFlags(item).sound
      ? usableFlags(item).soundMatches ?? []
      : await cacheSoundMatches(path);
    if (savingSounds.get(item) !== save) return;
    return await writePools(item, () => {
      if (savingSounds.get(item) !== save || !item.persisted) return;
      return updateUsable(item, { [`${flagPath}.sound`]: path, [`${flagPath}.soundMatches`]: files });
    });
  } finally {
    if (savingSounds.get(item) === save) savingSounds.delete(item);
  }
}

export async function playSound({ path, matches }) {
  const cues = soundEngine();
  const play = src => foundry.audio.AudioHelper.play({src, autoplay: true, channel: "interface"}, true);
  if (!path.includes("*")) return cues?.play ? cues.play(path, {broadcast: true}) : play(path);

  const canBrowse = game.user.can("FILES_BROWSE");
  const known = Array.isArray(matches) && matches.length ? matches : undefined;
  const current = wildcardMatches.get(path)?.files;
  // A saved snapshot is immediately usable by players with or without file browsing permission.
  const refresh = canBrowse ? matchingFiles(path) : undefined;
  if (known) {
    const files = current?.length ? current : known;
    void refresh?.then(fresh => cues?.preload?.([{path, files: fresh}])).catch(() => {});
    return cues?.play ? cues.play(path, {files, broadcast: true}) : play(files[Math.floor(Math.random() * files.length)]);
  }
  const select = files => {
    if (!files?.length) throw new Error(game.i18n.format("SBC.NoMatchingAudio", {path}));
    return files[Math.floor(Math.random() * files.length)];
  };
  const prepared = refresh ? refresh.then(select) : Promise.resolve().then(() => select());
  return cues?.play ? cues.play(path, {prepared, broadcast: true}) : play(await prepared);
}
