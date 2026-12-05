# 🎨 Doodle Dimension

Paint in the air on a Meta Quest and everyone watches it appear live on the TV, spinning in 3D. The first step towards a VR round for the family Drawful game.

**Play:** open the GitHub Pages link for this repo.
- **On the TV / PC:** tap **Host a room** to get a 4-letter join code.
- **On the Quest:** open the same link in the Quest Browser, type the code, tap **Join as artist**, then **Enter VR**.

Two Quests can join the same room and paint together. Works on the original Quest 1.

## Controls (in VR)
| | |
|---|---|
| Trigger (either hand) | Hold to paint |
| Left thumbstick | Walk around (the way you're looking) |
| Right thumbstick left / right | Turn (30° steps) |
| Right thumbstick up / down | Brush size |
| Tap B / Y | Next / previous colour (the ball on the brush tip shows it) |
| Grip (squeeze) or A / X | Undo your last stroke |
| Hold B / Y for 1½ s | Clear everything |

A help board floats low on your left and follows you: it has pictures of both controllers with every button labelled, plus your current colour and size. Press the left stick in to hide or show it. A green ring on the floor means you're connected to the TV, red means the link dropped (it reconnects by itself).

## TV
Spin on/off, Frame drawing (zoom to fit), Full screen, Clear. Drag to look round, scroll to zoom. The coloured box heads are the artists. Refreshing the TV page keeps the same code.

## How it works
- **Three.js** renders the paint as flat ribbons, like Tilt Brush; the Quest uses **WebXR** in the browser, so nothing needs installing.
- **WebRTC via PeerJS**, the same as TV Heads: the TV owns the room code and keeps the drawing, and each Quest connects to it. The PeerJS public lobby server introduces them, and the ExpressTURN relay carries connections that can't go direct. Add `?relay` to force the relay for testing.
- Everything is bundled into one self-contained `index.html`.

## Develop
```
npm install
node build.mjs        # bundles src/ + template.html → index.html
```
