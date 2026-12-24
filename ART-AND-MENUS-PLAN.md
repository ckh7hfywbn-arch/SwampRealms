# Plan: launch art, character and menu overhaul, one art style (not started)

Written Dec 2026 from Stewey's notes. **Nothing here is built yet.** Each step waits for his go-ahead, and every character design
gets his approval before it goes in.

**The target look is the trees**: clean pixel shapes, even outlines, colours that sit together, shading in a few flat steps
(a light top edge, a mid tone, one darker step), no blur, no soft gradients, no glow unless something is magic.

## 1. Find everything that doesn't match (1 to 2 days)
- Screenshot every screen, window, creature, place, NPC, item and effect, next to a tree at the same zoom.
- Sort what doesn't match into a list in Notion: **A** clearly off (smooth vector art, soft gradients, thick outlines),
  **B** close but noisy, **C** fine. Stewey marks the order.
- Known so far: the player character and the other characters still have chunkier, near-black outlines than the trees; the character
  menu is cluttered.

## 2. One-pixel outlines, everywhere (started Dec 24)
- The thick "border" on the Mailbox and other places was a doubled outline: the drawing's own dark line plus a second near-black ring the
  pixel converter added outside it. Fixed in `pixCanvas` / `pixAnim` (`PXEDGE`): a dark edge now counts as the outline, so every place
  has a single 1-pixel edge tinted from its own colour, like the trees. Done: Mailbox, mine tower, signs, cart, Homestead, pier, the
  realm lamps and every other converted place.
- Still to check against the trees: hand-drawn sprites with pure black outlines (birds), and the characters (step 3, with approvals).
- The windows already use a 1px edge; they only change with the menu overhaul (step 4).

## 3. Characters in the pixel style (1 to 2 weeks, with approvals)
- Redraw the player (every look and outfit in the wardrobe), Old Croaker, the villagers and the shopkeepers as pixel art on the
  16-pixels-a-block grid, with walk, idle, swing, hurt and sit frames.
- Order: the player first (it's on screen all the time), then Croaker, then everyone else.
- Each one: 2 or 3 sketches, Stewey picks, then the full set of frames. Character designs and lore stay Stewey's.
- Wardrobe pieces become pixel layers that fit the new body.

## 4. Character menu and the other menus (1 week)
- Character menu: one big preview of your character on the left, tabs on the right (Look, Outfit, Stats), fewer boxes inside boxes,
  bigger touch targets, nothing cut off on a phone.
- Then the same clean-up for the pause menu, settings, the pack and crafting: line up spacing, one type scale, one button style,
  one border (step 2).
- Controller buttons in hints when a controller is in use (the keyboard hints stay for keyboard players).

## 5. Everything else that didn't match (from the step 1 list)
- Work down Stewey's order: places, effects, leftover vector creatures, UI icons, the title screen.

## 6. Launch art (after steps 2 to 4, so the art shows the finished look)
- **Trailers**: a 60 to 90 second launch trailer (story hook, digging, building, bosses, multiplayer, the title), a 30 second cut for
  the App Store preview, and 15 second vertical cuts for TikTok, Reels and Shorts. Recorded from the real game with a clean recording
  mode (no dev button, no debug text), music from the game.
- **Store images** at the sizes in `apps/README.md` (Steam capsules and library art, App Store and Google Play screenshots, feature
  graphic). Key art: one painted-in-pixels scene with the logo, reused across the capsules.
- **Social**: profile picture, banners for X, Discord and YouTube, a set of 10 screenshots and 5 short clips to post in the weeks
  before launch.

## Questions for Stewey before starting
1. Which characters must be redrawn before launch, and which can wait?
2. Should the player keep its current look in pixels, or is this a chance to change the design?
3. Who voices or writes the trailer's story hook: one line of text on screen, or none?
4. Launch date to plan back from (January?), so the trailer is ready 2 to 3 weeks before for the store pages.
