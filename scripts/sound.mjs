import { LEGACY_ID, MODULE_ID, effectsAPI, flagPath, parseFlagGroups, updateUsable, usableFlags } from "./data.mjs";
import { writePools } from "./pools.mjs";

export const SOUND_RULES = "soundRules";
const savingSounds = new WeakMap();
const wildcardMatches = new Map();
const WILDCARD_CACHE_MS = 10_000;
const rulesKey = `${MODULE_ID}.${SOUND_RULES}`;
const legacyRulesKey = `${LEGACY_ID}.${SOUND_RULES}`;
let cachedRules;

export function soundRules() {
  if (cachedRules) return cachedRules;
  const settings = game.settings.storage.get("world");
  const rules = settings.getSetting(rulesKey)?.value ?? settings.getSetting(legacyRulesKey)?.value;
  const result = Array.isArray(rules) ? rules : [];
  if (game.ready) cachedRules = result;
  return result;
}

export function watchSoundRules() {
  for (const action of ["create", "update", "delete"]) Hooks.on(`${action}Setting`, setting => {
    if (setting.key === rulesKey || setting.key === legacyRulesKey) cachedRules = undefined;
  });
}

export function pickerPath(path) {
  const wildcard = path.indexOf("*");
  return wildcard < 0 ? path : path.slice(0, path.lastIndexOf("/", wildcard) + 1);
}

async function browseMatchingFiles(path) {
  const Picker = CONFIG.ux.FilePicker;
  const picker = new Picker({ type: "audio", current: path });
  const { activeSource, extensions } = picker;
  const { bucket } = picker.sources[activeSource];
  const target = Picker.matchS3URL(path)?.groups.key ?? path;
  const { files } = await Picker.browse(activeSource, target, { bucket, extensions, wildcard: true });
  return files ?? [];
}

function matchingFiles(path, refresh = false) {
  const cached = wildcardMatches.get(path);
  if (cached && (!refresh || !cached.expiry)) return cached.promise;
  if (cached?.expiry) clearTimeout(cached.expiry);

  const entry = { expiry: null };
  entry.promise = browseMatchingFiles(path).then(files => {
    if (files.length) entry.expiry = setTimeout(() => wildcardMatches.delete(path), WILDCARD_CACHE_MS);
    else wildcardMatches.delete(path);
    return files;
  }, error => {
    wildcardMatches.delete(path);
    throw error;
  });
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
  let src = path;
  if (path.includes("*")) {
    // Regular players can play known paths even when they cannot browse server files.
    const files = game.user.can("FILES_BROWSE") ? await matchingFiles(path).catch(error => {
      if (matches?.length) return matches;
      throw error;
    }) : matches;
    if (!Array.isArray(files) || !files.length) throw new Error(game.i18n.format("SBC.NoMatchingAudio", { path }));
    src = files[Math.floor(Math.random() * files.length)];
  }
  return foundry.audio.AudioHelper.play({ src, autoplay: true, channel: "interface" }, true);
}
