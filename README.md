# Rig Dojo

A free practice studio in your browser that looks and works like Blender. Learn rigging, weight painting, posing, keyframe animation, IK and sculpting with short guided lessons, or mess around in a free sandbox. The keys are Blender's keys, so what you learn here works the same in real Blender.

![Lessons home](docs/shots/home.jpg)

## What you can learn

| Lesson | What you practise | Blender keys |
| --- | --- | --- |
| Find your way around | Orbit, pan, zoom, select, move, rotate, scale | Middle mouse, Shift+MMB, wheel, G R S, X Y Z |
| Your first bones | Add an armature, Edit Mode, extrude a bone chain, rename | Shift+A, Tab, E, F2 |
| Skin it: Automatic Weights | Bind a mesh to bones and bend it in Pose Mode | Ctrl+P, Ctrl+Tab, Alt+R |
| Weight painting: fix the eyes | Read the heat map and paint weights by hand | Ctrl+click bone, draw, Ctrl to subtract, F |
| Arms and mirroring | Build one arm, name it `.L`, then Symmetrize | E, F2, Armature > Symmetrize |
| Bouncing ball | Keyframes, timeline, graph editor, interpolation | I, arrows, T, Ctrl+E |
| Squash and stretch | The first principle of animation, keying a single channel | S Z, hover + I, Alt+S, Shift+Z |
| Pose and animate Lofi | Pose a real character, copy and flip-paste poses | Ctrl+C, Ctrl+Shift+V |
| Mocap and timing | Load a Mixamo clip and speed it up in the Dope Sheet | S in the Dope Sheet |
| IK: plant the feet | IK constraint, target and pole | Shift+I |
| Sculpting 101 | Draw, clay, smooth, grab, inflate, crease, symmetry | X, C, S, G, I, Shift+C, F, Shift+X |
| Challenge: rig Noodle from scratch | Everything at once, with no hand-holding | |
| Take it to real Blender | Export a .glb with bones, weights and animation | File > Export |

Every step has a **Do it for me** button when you get stuck, and a short "why" so you learn the idea, not only the key.

There are also four free sandboxes (the default cube, Lofi the Yeti with Mixamo actions, a rigged Noodle, and a ball of clay to sculpt) and a searchable **Tips & tricks** window with about 60 Blender tips and the real shortcuts.

## Screenshots

| | |
| --- | --- |
| ![Skin](docs/shots/skin.jpg) Automatic weights bend Noodle with the bones. | ![Weights](docs/shots/weights.jpg) The weight heat map: red follows the bone, blue ignores it. |
| ![Bounce](docs/shots/bounce.jpg) The graph editor shows the sharp bounce at the floor. | ![Mocap](docs/shots/mocap.jpg) A Mixamo dance clip on Lofi, baked to keyframes. |
| ![IK](docs/shots/ik.jpg) IK keeps the foot on its target. | ![Mirror](docs/shots/mirror.jpg) One arm built, the other mirrored with Symmetrize. |
| ![Sculpt](docs/shots/sculpt.jpg) Sculpt mode with the clay look. | ![Tips](docs/shots/tips.jpg) Tips & tricks, searchable. |

## Run it

You need Node.js 18 or newer.

```
npm install
npm run dev
```

Then open the address it prints (http://localhost:5311). To build a static site: `npm run build` puts it in `dist/`.

It also works on a phone or tablet: the lesson sits at the bottom, and the **Keys** button shows on-screen keys for G, R, S, I, Tab and the rest.

## Controls (same as Blender)

- Middle mouse drag: orbit. Shift+middle: pan. Wheel: zoom. Numpad 1, 3, 7: front, side, top. Numpad . or Home: frame selected.
- Left click: select. Shift+click: add to selection. A: select all. Alt+A: deselect.
- G, R, S: move, rotate, scale. Then X, Y or Z to lock an axis (Shift+Z locks to the plane without Z), type a number, Enter or click to confirm, right click or Esc to cancel.
- Tab: Edit Mode. Ctrl+Tab: Pose Mode or Weight Paint (with an armature). The mode menu has Sculpt Mode.
- I: insert keyframe. Hover a field and press I to key just that value. Space: play. Arrow keys: step frames.
- Ctrl+Z, Ctrl+Shift+Z: undo, redo. The ` key opens the view pie menu. The menus and right-click menus hold everything else.

Left-mouse-only users: hold Alt and drag to orbit, or use the buttons on the right of the viewport.

## Tests

The lessons are tested end to end in a headless browser, with real mouse and keyboard input:

```
npm run dev -- --port 5312    # in one terminal
CHROME=/path/to/chromium npm test
```

## Publishing it on GitHub Pages

The workflow in `.github/workflows/pages.yml` builds and deploys the site on every push to `main`. To turn it on, make the repository public (Settings > General > Change visibility) and set Settings > Pages > Source to **GitHub Actions**. The site then lives at https://gunroarcannon.github.io/rig-dojo/.

## Credits

- Lofi, Blub and Bear characters and the katana, kasa and paper lantern props come from the [Lofi Samurai](https://github.com/GunroarCannon/lofi-samurai) project. The characters are rigged with Mixamo, and the dance and fight clips are Mixamo animations. The props were made with Meshy.
- Built with [three.js](https://threejs.org) and [Vite](https://vite.dev).
- Rig Dojo is a fan-made learning tool. It is not made by, or connected to, the Blender Foundation. Blender is a trademark of the Blender Foundation.

## License

Code: MIT. The models in `public/models` keep their own terms from the Lofi Samurai project.
