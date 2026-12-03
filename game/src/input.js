// Keyboard + mouse input. Tracks held keys, click positions for the title
// screen buttons, and a mouse-steer mode: hold the mouse button and the car
// steers toward the pointer while the throttle stays open.
// No game logic here — world.js turns this raw state into car inputs.
export function makeInput(canvas) {
  const input = {
    keys: new Set(),
    pressed: new Set(), // keys pressed since the last read (edge-triggered)
    mouse: { x: 0, y: 0, down: false, clicked: false },
    clicks: [], // {x, y} in canvas pixels, consumed by the title screen
    steerMouse: false,
  };
  const keyName = (e) => {
    const k = e.key.length === 1 ? e.key.toLowerCase() : e.key;
    return k;
  };
  window.addEventListener('keydown', (e) => {
    const k = keyName(e);
    if (['arrowup', 'arrowdown', 'arrowleft', 'arrowright', ' '].includes(k)) {
      e.preventDefault();
    }
    if (!e.repeat) input.pressed.add(k);
    input.keys.add(k);
  });
  window.addEventListener('keyup', (e) => {
    input.keys.delete(keyName(e));
  });
  window.addEventListener('blur', () => {
    input.keys.clear();
  });
  const toCanvas = (e) => {
    const r = canvas.getBoundingClientRect();
    return {
      x: ((e.clientX - r.left) / r.width) * canvas.width,
      y: ((e.clientY - r.top) / r.height) * canvas.height,
    };
  };
  canvas.addEventListener('mousemove', (e) => {
    const p = toCanvas(e);
    input.mouse.x = p.x;
    input.mouse.y = p.y;
  });
  canvas.addEventListener('mousedown', (e) => {
    const p = toCanvas(e);
    input.mouse.x = p.x;
    input.mouse.y = p.y;
    input.mouse.down = true;
    input.mouse.clicked = true;
    input.clicks.push({ x: p.x, y: p.y });
  });
  window.addEventListener('mouseup', () => {
    input.mouse.down = false;
  });
  return input;
}

export function keyDown(input, ...names) {
  return names.some((n) => input.keys.has(n));
}

export function keyPressed(input, ...names) {
  return names.some((n) => input.pressed.has(n));
}

export function endFrame(input) {
  input.pressed.clear();
  input.clicks.length = 0;
  input.mouse.clicked = false;
}

// Driving input for the player car from keys and (optionally) the mouse.
// steer: -1 left .. +1 right. throttle/brake/hand/nitro are booleans;
// nitro is SHIFT (e.key 'Shift'), spent in world.js.
export function playerDrive(input, useMouseSteer) {
  const left = keyDown(input, 'a', 'arrowleft');
  const right = keyDown(input, 'd', 'arrowright');
  let steer = (right ? 1 : 0) - (left ? 1 : 0);
  let throttle = keyDown(input, 'w', 'arrowup');
  const brake = keyDown(input, 's', 'arrowdown');
  const hand = keyDown(input, ' ');
  const nitro = keyDown(input, 'Shift');
  if (useMouseSteer && input.mouse.down) {
    // Steer toward the pointer's horizontal offset from screen centre.
    const off = (input.mouse.x - 640) / 640;
    steer = Math.max(-1, Math.min(1, off * 1.6));
    throttle = true;
  }
  return { throttle, brake, steer, hand, nitro };
}
