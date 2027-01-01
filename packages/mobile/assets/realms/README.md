# The pictures of the painted worlds

Each world has three files:

- `atlas.png`, 2048 pixels wide: the windows, the plants, the objects and Boo. The plants, the carps and the lanterns are grey,
  and the app gives them their color.
- `sky.png`, 2048 pixels wide: the clouds, the far mountain and the hills.
- `walls.jpg`, 512 × 4096: 8 squares that repeat, in the order of `LAYER` in `src/features/block/realm/engine/pen.ts`. The first 4 are grey, and the
  app gives them the color of the state of the pull request.

In the two PNG files, the colors are already multiplied by the alpha, because `expo-gl` gives a file to the graphics chip
as it is. An image viewer shows them with dark edges.

`src/features/block/realm/<world>/atlas.json` has the place of each picture: left, top, width and height from 0 to 1, then the width for a height
of 1.

## The sheets

The pictures come from Nano Banana 3 (`google/nano-banana-3` on fal), on 2027-01-01, with one prompt for each of the 8
sheets, for about 0.60 USD:

| Sheet            | What the prompt asks                                                                          |
| ---------------- | --------------------------------------------------------------------------------------------- |
| `matA.png` (2K)  | 2 × 2 flat walls in light grey: plaster, cedar boards, roof tiles, lattice                    |
| `matB.png` (2K)  | 2 × 2 flat walls in color: castle stones, moss, dark planks, cliff                            |
| `face.png` (2K)  | 3 × 3 windows and doors, seen flat from the front                                             |
| `prop.png` (2K)  | 3 × 3 objects: paper lantern, stone lantern, rocks, carp, fox, crane, bamboo, irises, barrels |
| `tree.png` (2K)  | 3 × 3 parts of trees: five sorts of leaves and a bush in grey, two trunks, a fern             |
| `cloud.png` (2K) | 3 × 2 clouds in white and grey                                                                |
| `far.png` (2K)   | a volcano, and under it a range of hills                                                      |
| `boo.png` (2K)   | 2 × 3 poses of Boo: with a lamp, calm, asleep, with an umbrella, with a mask, with a hammer   |

All the prompts of Japan share « early twentieth century Japanese woodblock print, fine dark ink lines », no text, no cast shadow.
All the sheets except the two first have a transparent background.

The three other worlds have the same 8 sheets, made on the same day for 1.73 USD. Only the style and the subjects change:

| World     | The style in each prompt                                   | The far place      |
| --------- | ---------------------------------------------------------- | ------------------ |
| Haunted   | a gothic storybook, cross-hatched ink engraving            | a castle on a crag |
| Medieval  | a medieval storybook and an illuminated manuscript         | the Alps           |
| Cyberpunk | the background painting of a science fiction anime (1980s) | a stepped tower    |

`WORLDS` in `scripts/realm-atlas.mjs` has the name of each picture, in the order of its sheet.

To make the files again, put the sheets of a world in `<folder>/<world>/`, then:

```sh
node scripts/realm-atlas.mjs <folder> <world>
```
