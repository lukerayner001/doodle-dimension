# 🎨 Doodle Dimension

Paint in the air on a Meta Quest and everyone watches it appear live on the TV, spinning in 3D. The first step towards a VR round for the family Drawful game.

**Play:** open **is.gd/doodledim** (or this repo's GitHub Pages link).

## The Christmas game
**During the day – take turns on the Quest**
1. On the Quest tap **Take your turn to draw** (first time only: say whether it's Headset 1 or 2, so the two headsets never give out the same prompt).
2. Type your name – use the same name you'll use on your phone later – and get a secret prompt (one skip allowed).
3. Press **Enter VR** and draw it in the Christmas room. **Hold A + X together** for 2 seconds when you've finished, then **Save**.
4. Pass the headset on. Drawings are kept on the headset itself, so no TV, PC or internet is needed during the day.

**In the evening – the guessing game on the TV**
1. On the TV/PC tap **Host a room** to get a 4-letter code.
2. On each Quest, type the code under *join the TV room* – its saved drawings are sent to the TV.
3. Everyone opens the link on their phone, taps **Play on your phone** and enters their name and the code.
4. Press **Start the game**. For each drawing: everyone except the artist writes a **fake title**, then everyone picks which title is real.
   - Picking the real title: **+1000** · each person your fake fools: **+500** · the artist gets **+500** for everyone who guesses theirs.
5. Highest score wins. Saved drawings stay on the headsets until you delete them (bottom of the *Take your turn* screen).

**Rooms:** draw in the cosy **Christmas room** or an endless **White room** – pick on the Quest's home or turn screen, and with the *Room* button on the TV. (In the white room, white paint becomes light grey so it shows up.)

## Free draw (separate from the game)
- On a Quest tap **✏️ Free draw**, name the drawing, pick the room and **Start drawing**. That headset hosts it and shows a **room code** (also on the board in VR).
- **Friends** type the code on their Quest (home screen, *join a room*) to draw in the same space – you see each other's heads.
- **The TV** can watch: open the link, under *On the TV* type the code and tap **Watch**.
- It **saves itself** on the hosting headset every 20 seconds and when you leave VR (or tap *Save now*). Next time, **Free draw → Carry on with…** reopens it with a new code. Strokes from earlier sessions can be rubbed out with the grip rubber, or cleared from the TV.
- If the hosting headset leaves, the room closes for everyone.

## Controls (in VR)
| | |
|---|---|
| Trigger (either hand) | Paint – squeeze gently for a thin line, harder for a thick one |
| Left thumbstick | Walk around (the way you're looking) |
| Right thumbstick left / right | Turn (30° steps) |
| Right thumbstick up / down | Brush size |
| Tap B / Y | Next / previous colour (the ball on the brush tip shows it) |
| Hold the grip | Rubber: touch any stroke (it lights up) and pull the trigger to rub it out |
| Tap A / X | Undo **your own** last stroke or rub-out |
| Hold B / Y for 1½ s | Clear **your own** strokes (undo brings them back). Clearing everything is only on the TV (*Clear all*) |

A help board floats low on your left and follows you: it has pictures of both controllers with every button labelled, plus your current colour and size. Press the left stick in to hide or show it. A green ring on the floor means you're connected to the TV, red means the link dropped (it reconnects by itself).

## TV
Spin on/off, Frame drawing (zoom to fit), Full screen, Clear. Drag to look round, scroll to zoom. The coloured box heads are the artists. Refreshing the TV page keeps the same code.

## How it works
- **Three.js** renders the paint as round tubes (visible from every angle), with pen pressure from the analogue trigger and light smoothing to take out hand shake; the Quest uses **WebXR** in the browser, so nothing needs installing.
- **WebRTC via PeerJS**, the same as TV Heads: the TV owns the room code and keeps the drawing, and each Quest connects to it. The PeerJS public lobby server introduces them, and the ExpressTURN relay carries connections that can't go direct. Add `?relay` to force the relay for testing.
- Everything is bundled into one self-contained `index.html`.

## Develop
```
npm install
node build.mjs        # bundles src/ + template.html → index.html
```
