// Real controller models in your hands (the right model for Quest 1, 2 or 3).
// The buttons on the model move when you press them.
import { XRControllerModelFactory } from 'three/examples/jsm/webxr/XRControllerModelFactory.js';

export function addControllerHints(renderer, rig) {
  const factory = new XRControllerModelFactory();
  for (let i = 0; i < 2; i++) {
    const grip = renderer.xr.getControllerGrip(i);
    grip.add(factory.createControllerModel(grip));
    rig.add(grip);
  }
  return { update() {} };
}
