import { EFFECTS_ID } from "./data.mjs";

// Use the former behaviour fields as defaults for sources saved before the
// configuration moved to A.E.G.I.S.
export function inheritLegacyEffectOptions(source, behaviour) {
  if (Object.hasOwn(source.flags?.[EFFECTS_ID] ?? {}, "onset")) return source;
  const value = Number(behaviour.onset);
  if (Number.isSafeInteger(value) && value >= 1) {
    source.flags ??= {};
    const units = ["minutes", "hours"].includes(behaviour.onsetUnits) ? behaviour.onsetUnits : "rounds";
    (source.flags[EFFECTS_ID] ??= {}).onset = { value, units };
  }
  if (behaviour.visibility) {
    source.showIcon = behaviour.visibility === "both" ? CONST.ACTIVE_EFFECT_SHOW_ICON.ALWAYS : CONST.ACTIVE_EFFECT_SHOW_ICON.NEVER;
    source.flags ??= {};
    (source.flags["swade-hud"] ??= {}).showInEffectPanels = behaviour.visibility === "panel";
  }
  if (behaviour.hideFromPlayers === true) {
    source.flags ??= {};
    (source.flags[EFFECTS_ID] ??= {}).hideFromPlayers = true;
  }
  return source;
}
