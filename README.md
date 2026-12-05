# Better Usables guide for Codex

Use this guide to create, update, and test Better Usables content in Foundry VTT v14 with SWADE. Better Effects and Better Setting are required. SWADE HUD and Grid Inventory provide optional inventory and shortcut integration.

## Create or update a usable

1. Locate the item by UUID. Confirm whether the user wants a reusable world or compendium template or a specific actor's inventory copy. Preserve existing uses, behaviour IDs, and charge values when editing.
2. Use a SWADE `consumable` with the Regular subtype. On the **Usable** tab, set **Message on Use**, **Destroy when Empty**, and the subtype.
3. Configure the **Shared Charges Pool** and each Use's **Consumes** value. The shared pool is on by default. Enable **Separate Charges** on a Use to give it its own pool. Add a description that helps the player choose. The activation dialog shows the relevant pool, cost, and description when there are multiple Uses.
4. Add the required behaviours to each Use. For a coating, select **Coating**, then optionally restrict eligible items by Better Effects flags or SWADE item types.
5. Configure consume SFX with the file picker or a wildcard such as `sfx/potion/drink*`. World SFX rules match the usable's Better Effects flags. Commas are AND, semicolons are OR, and `fire,oil;acid` matches either both fire and oil or acid. The same expression syntax applies to coating target filters.

## Choose behaviours

| Behaviour | Configure and verify |
| --- | --- |
| Apply Effect | Link a Better Effects Effect item for shared maintenance or use **Build Effect** to embed an inline A.E.G.I.S. source. The usable's **Custom duration** overrides how long the final effect lasts. Coatings apply effects to the target item. |
| Note | Use formatted text. With **Message on Use** enabled, notes appear on that message. Otherwise they accompany applicable roll or request cards, or appear as a standalone message. |
| Request Roll | Use the request builder for the trait, target number, and request flags. Verify that the request goes to the activating player. |
| Roll | Use a Foundry formula such as `(1d6x+2)*10`. Select **Damage** when the result should be treated as damage. The card's **Flags** section includes the usable's Better Effects flags and the behaviour's custom flags. |
| Execute Macro | Reference a macro by UUID and confirm the activating user can execute it. The module passes `actor`, `speaker`, `item`, `use`, `charges`, `target`, `targetActor`, `targetToken`, and `targetItem`. `targetActor` is null for a coating. |

## Configure delayed effects in Better Effects

Open the linked effect in **A.E.G.I.S.**, or open the inline source through **Build Effect**. Below **Duration**, set **Onset** to a positive whole number and choose rounds, minutes, or hours. Rounds are the default. Leave Onset blank for immediate application.

The Onset row controls the countdown's show mode and player visibility. Use the Preview Header for the final effect's visibility. The three show modes are **Show everywhere**, **Hide on token**, and **Hide completely**. GMs can use **Hide from players** to omit the effect from player-facing Effects tabs and indicators. A private final effect also makes its named countdown private. Foundry still synchronizes embedded document data to clients with document access.

Applying the effect initially creates an inert `Onset: [effect name]` marker. Its description links to the source effect or opens an inline preview. Better Effects applies the stored effect and starts its duration when the countdown expires. In the current Better Effects implementation, deleting the marker before the countdown elapses cancels the pending effect. The same Onset works when Better Effects applies the effect directly, including in a world with Better Usables disabled.

For document automation, write the effect's delay to `flags.swade-better-effects.onset` on the **ActiveEffect source**. For example:

```js
await effect.setFlag("swade-better-effects", "onset", {
  value: 2,
  units: "rounds",
  visibility: "panel",
  hideFromPlayers: false
});
```

Use `both`, `panel`, or `hidden` for the countdown's `visibility`. Put final-effect privacy in `flags.swade-better-effects.hideFromPlayers`. Use A.E.G.I.S. to set the final effect's show mode. Existing usable-level Onset and visibility values serve as defaults for older effect sources. Saving the effect's own Onset configuration in A.E.G.I.S. makes that configuration authoritative.

## Automate and verify

- Call `await item.consume()` to use the normal activation flow. It supports Use selection, charge spending, target choice, and coating validation. With actor targets, the activator can choose one target or default to self. Applying effects to a target the activator does not own can require active GM approval.
- Call `await coating.consume(undefined, { coatingTarget: targetItem.uuid })` to open the coating confirmation for a specific item. Use the normal UI for interactive confirmation.
- Use the Better Effects API for standalone application: `await game.modules.get("swade-better-effects").api.applyEffectTemplate(template, recipient)`. Direct application does not spend a usable's charges or run its other behaviours.
- Store behaviours at `flags.swade-better-usables.uses.<useId>.<behaviourId>`. Use stable IDs from `system.charges.charges`. Keep per-Use cost, separate-pool choice, and description under `flags.swade-better-usables.useConfig.<useId>`. Check the current item source before batch edits.
- Verify on a test copy with the intended activating user. Check charge spending, exhausted pools, recharge, target selection, chat audience, and SFX. For Onset, verify that the marker has no gameplay changes and the real effect starts when the countdown expires. For coatings, also check HUD and Grid Inventory indicators where those modules are active.
