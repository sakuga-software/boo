# The pictures of the skins

Each skin has two files:

- `<skin>.png`: 4 walls and 18 objects in one picture of 1024 × 1024. The walls are grey, and the app gives them the color of
  the state of the pull request. `src/features/block/cubes/atlases.json` has the place of each part.
- `<skin>-sky.jpg`: what is behind the building.

They come from Nano Banana 3 (`google/nano-banana-3` on fal), on 2027-01-01, with four prompts for each skin, for about
0.27 USD:

| Sheet                        | What the prompt asks                                                                                                                                                                     |
| ---------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `mat.png` (2K)               | 2 × 2 flat walls with no gap, in neutral light grey: two walls, a roof, a third wall                                                                                                     |
| `wall.png` (2K, transparent) | 3 × 3 parts of a front wall, seen flat from the front: window, other opening, round window, door, window with shutters or awning, double window, wide balcony rail, long banner, special |
| `prop.png` (2K, transparent) | 3 × 3 objects: tree, group of objects, small object, flying group, mast, boo the ghost, lamp, animal, hanging plant or cables                                                            |
| `sky.png` (1K)               | a calm sky, almost black at its four edges                                                                                                                                               |

Most of the prompts share: « hand-painted illustrated style with confident dark ink contour lines and soft watercolor shading », no
text, no cast shadow.

To make the files again, put the four sheets of each skin in `<folder>/<skin>/`, then:

```sh
node scripts/skin-atlas.mjs <folder>
```
