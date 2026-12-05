import { EFFECTS_ID, EFFECT_TYPE, MODULE_ID, effectsAPI, isCoating, parseFlagGroups, usableFlags } from "./data.mjs";

const directoryItem = ".directory-item.document.item[data-entry-id]";
const coatingDropZones = `[data-sbc-coating-actor] [data-item-id], #swade-hud-sidebar [data-item-id],
  [data-sbc-coating-target], ${directoryItem}`;

export function getCoatingEffects(item) {
  if (item?.documentName !== "Item" || item.type === EFFECT_TYPE) return [];
  return item.effects.filter(effect => {
    if (!isCoatingEffect(effect) || effect.disabled || effect.duration.expired) return false;
    if (!game.user.isGM && effect.flags[EFFECTS_ID]?.hideFromPlayers) return false;
    return (effect.showIcon !== CONST.ACTIVE_EFFECT_SHOW_ICON.NEVER || effect.flags["swade-hud"]?.showInEffectPanels)
      && effect.active;
  });
}

function pendingOnset(effect) {
  return effect.flags[EFFECTS_ID]?.pendingOnset ?? effect.flags[MODULE_ID]?.onset;
}

function isCoatingEffect(effect) {
  if (effect.transfer || effect.parent?.type === EFFECT_TYPE) return false;
  const pending = pendingOnset(effect);
  if (Array.isArray(pending?.effects) && pending.effects.some(source => source.flags?.[MODULE_ID]?.coating === true)) return true;
  // Older coatings have Better Effects provenance on the applied item effect.
  return effect.getFlag(MODULE_ID, "coating") ??
    Boolean(effect.origin && effect.getFlag(EFFECTS_ID, "templateUuid") === effect.origin);
}

export function installCoatingExpiry() {
  Hooks.on("swadeBetterEffectsTrackWorldOnset", effect => {
    if (isCoatingEffect(effect)) return false;
  });
  const prototype = CONFIG.ActiveEffect.documentClass.prototype;
  const swade = Object.getOwnPropertyDescriptor(prototype, "isExpiryTrackable");
  const core = Object.getOwnPropertyDescriptor(foundry.documents.ActiveEffect.prototype, "isExpiryTrackable");
  if (!swade?.configurable || !swade.get || !core?.get) return;

  let sceneActors = new Map();
  const registry = foundry.documents.ActiveEffect.registry;
  const syncScene = () => {
    const previous = sceneActors;
    sceneActors = new Map();
    for (const token of game.scenes.active?.tokens ?? []) {
      const actor = token.actor;
      if (actor) sceneActors.set(actor.uuid, actor);
    }
    for (const actors of [previous, sceneActors]) {
      const other = actors === previous ? sceneActors : previous;
      for (const [uuid, actor] of actors) {
        if (other.get(uuid) === actor) continue;
        for (const item of actor.items) {
          for (const effect of item.effects) if (isCoatingEffect(effect)) registry.add(effect);
        }
      }
    }
  };
  Object.defineProperty(prototype, "isExpiryTrackable", {
    ...swade,
    get() {
      if (this.parent?.documentName === "Item" && isCoatingEffect(this)) {
        const actor = this.actor;
        return !!actor && sceneActors.has(actor.uuid) && core.get.call(this);
      }
      return swade.get.call(this);
    }
  });
  Hooks.once("ready", syncScene);
  Hooks.on("createScene", scene => { if (scene.active) syncScene(); });
  Hooks.on("updateScene", (_scene, changes) => { if ("active" in changes) syncScene(); });
  Hooks.on("deleteScene", syncScene);
  for (const action of ["createToken", "deleteToken"]) Hooks.on(action, token => {
    if (token.parent.active) syncScene();
  });
  Hooks.on("updateToken", (token, changes) => {
    if (token.parent.active && ("actorId" in changes || "actorLink" in changes)) syncScene();
  });
}

function coatingGroups(coating) {
  return parseFlagGroups(usableFlags(coating).coatingFilter ?? "", "SBC.InvalidCoatingFilter");
}

export function canCoat(coating, item, groups = coatingGroups(coating)) {
  if (item?.documentName !== "Item" || item.uuid === coating.uuid || !item.isOwner || item.compendium?.locked) return false;
  if (!groups.length) return true;
  const api = effectsAPI();
  const type = api.normalizeFlag(item.type);
  let flags;
  return groups.some(group => group.every(flag => flag === type || (flags ??= new Set(api.getFlags(item))).has(flag)));
}

export function coatingTargets(coating) {
  const groups = coatingGroups(coating);
  const items = coating.actor?.items ?? game.items;
  return new Map(items.filter(item => canCoat(coating, item, groups))
    .sort((a, b) => a.name.localeCompare(b.name)).map(item => [item.uuid, item]));
}

function dropTarget(element, grid) {
  if (grid) {
    const tile = element.closest("[data-sgi-item]");
    if (!tile) return;
    if (tile.dataset.sgiItemUuid) return foundry.utils.fromUuidSync(tile.dataset.sgiItemUuid);
    const { sbcCoatingActor, sbcCoatingTarget } = grid.closest("[data-sbc-coating-actor], [data-sbc-coating-target]")?.dataset ?? {};
    const actor = sbcCoatingActor ? foundry.utils.fromUuidSync(sbcCoatingActor)
      : sbcCoatingTarget ? foundry.utils.fromUuidSync(sbcCoatingTarget)?.actor : undefined;
    return actor?.items?.get(tile.dataset.sgiItem);
  }
  const row = element.closest("[data-item-id]");
  if (row) {
    const actorUuid = row.closest("[data-sbc-coating-actor]")?.dataset.sbcCoatingActor;
    const actor = actorUuid ? foundry.utils.fromUuidSync(actorUuid)
      : row.closest("#swade-hud-sidebar") && game.modules.get("swade-hud")?.api?.actor;
    const item = actor?.items?.get(row.dataset.itemId);
    if (item) return item;
  }
  const sheet = element.closest("[data-sbc-coating-target]");
  if (sheet) return foundry.utils.fromUuidSync(sheet.dataset.sbcCoatingTarget);
  const entry = element.closest(directoryItem);
  if (entry) return game.items.get(entry.dataset.entryId);
}

function isDropZone(element, grid) {
  return grid ? element.closest("[data-sgi-item]") : element.closest(coatingDropZones);
}

export function installCoatingDrops() {
  Hooks.on("renderApplicationV2", (app, html) => {
    if (app.document?.documentName === "Item") html.dataset.sbcCoatingTarget = app.document.uuid;
    if (app.document?.documentName === "Actor") html.dataset.sbcCoatingActor = app.document.uuid;
  });
  document.addEventListener("dragover", event => {
    if (!event.dataTransfer?.types.includes("text/plain") || !(event.target instanceof Element)) return;
    // Native drags expose payload types during hover. Resolve documents only on drop.
    if (isDropZone(event.target, event.target.closest(".sgi-layout"))) event.preventDefault();
  }, { capture: true });
  const onDrop = event => {
    if (!(event.target instanceof Element)) return;
    const grid = event.target.closest(".sgi-layout");
    if (!isDropZone(event.target, grid)) return;
    const data = foundry.applications.ux.TextEditor.implementation.getDragEventData(event);
    if (data?.type !== "Item" || typeof data.uuid !== "string") return;
    let coating;
    try {
      coating = foundry.utils.fromUuidSync(data.uuid);
    } catch {
      return;
    }
    if (!isCoating(coating) || !coating.isOwner || coating.compendium?.locked) return;
    let target;
    try {
      target = dropTarget(event.target, grid);
    } catch {
      return;
    }
    if (!target) return;
    if (coating.uuid === target.uuid && grid) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    if (coating.uuid === target.uuid) return;
    coating.consume(undefined, { coatingTarget: target.uuid })
      .catch(error => ui.notifications.error(error.message, { console: true }));
  };
  document.addEventListener("drop", onDrop, { capture: true });
  // Grid Inventory dispatches its own drop event for items picked up with the pointer.
  document.addEventListener("sgi-inventory-drop", onDrop, { capture: true });
}
