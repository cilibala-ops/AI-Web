import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import test from 'node:test';
import vm from 'node:vm';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import ts from 'typescript';

function source(file) {
  return fs.readFileSync(new URL('../src/' + file, import.meta.url), 'utf8');
}

const engine = {};
const { outputText } = ts.transpileModule(source('components/pet/petEngine.ts'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
});
// Deliberately provide no require, React, window, or storage.
vm.runInNewContext(outputText, { exports: engine });
const {
  PET_FORM_META,
  advancePetFormImmediate,
  clampPetPosition,
  createInitialPetState,
  nextPetForm,
  pickJetpackVariant,
  pickNextAutonomousAction,
  readPetPrefs,
  resolvePetSpeech,
  scheduleNextFormCheck,
  shouldTriggerAutoTransform,
  speak,
  startPetAction,
  stepPetState,
  transformCommitProgress,
  transformDuration,
  writePetPrefs,
} = engine;
const desktop = { width: 1280, height: 800, ...engine.DESKTOP_PET_SIZE };
const mobile = { width: 320, height: 568, ...engine.MOBILE_PET_SIZE };
const context = { pathname: '/', themeId: 'wormhole', hour: 14, action: 'idle' };
const fixed =
  (value = 0.5) =>
  () =>
    value;
const initial = (view = desktop) => createInitialPetState(view.width, view.petWidth, 0);
const start = (state, action, view = desktop, rng = fixed(), options) =>
  startPetAction(state, action, view.width, view.petWidth, 0, rng, { viewport: view, ...options });
const step = (state, time, view = desktop, dt = 16, muted = false, rng = fixed()) =>
  stepPetState(state, dt, time, view, context, muted, rng);

test('initial idle pose and margins adapt to desktop, mobile and tiny viewports', () => {
  assert.deepEqual(
    [desktop.petWidth, desktop.petHeight, mobile.petWidth, mobile.petHeight],
    [68, 78, 56, 64]
  );
  for (const view of [desktop, mobile, { ...mobile, width: 70, height: 95 }]) {
    const { width, height, petWidth, petHeight } = view;
    const pet = createInitialPetState(width, petWidth, 123);
    assert.equal(pet.action, 'idle');
    assert.equal(pet.actionStartedAt, 123);
    assert.equal(pet.y, 0);
    assert.equal(pet.speech, null);
    const maxX = Math.max(16, width - petWidth - 16);
    assert.ok(pet.x >= maxX * 0.7 && pet.x <= maxX);
    const clamp = (x, y) => ({ ...clampPetPosition(x, y, width, height, petWidth, petHeight) });
    assert.deepEqual(clamp(-500, -12), { x: 16, y: 0 });
    assert.deepEqual(clamp(5000, 9999), { x: maxX, y: Math.max(0, height - petHeight - 80) });
    assert.deepEqual(clamp(pet.x, 0), { x: pet.x, y: 0 });
  }
});

test('autonomous selection follows weights and excludes successive flights', () => {
  const counts = { idle: 0, wave: 0, jetpack: 0, walk: 0 };
  for (let i = 0; i < 100; i++) {
    const rng = fixed((i + 0.5) / 100);
    counts[pickNextAutonomousAction('idle', rng)]++;
    assert.ok(['idle', 'wave', 'walk'].includes(pickNextAutonomousAction('jetpack', rng)));
  }
  assert.deepEqual(counts, { idle: 25, wave: 18, jetpack: 12, walk: 45 });
});

test('walk chooses reachable targets, faces them and advances at the specified speed', () => {
  for (const view of [desktop, mobile, { ...mobile, width: 148 }]) {
    const right = view.width - view.petWidth - 16;
    for (const x of [16, (16 + right) / 2, right]) {
      for (const roll of [0, 0.49, 0.99]) {
        const walk = start({ ...initial(view), x }, 'walk', view, fixed(roll));
        const distance = Math.abs(walk.targetX - x);
        assert.ok(distance >= Math.min(90, Math.max(right - x, x - 16)));
        assert.equal(walk.direction, walk.targetX < x ? 'left' : 'right');
        const speed = (distance * 1000) / walk.actionEndsAt;
        assert.ok(speed >= 65 && speed <= 95);
        let pet = walk;
        for (let i = 1; i <= 20; i++) {
          const previous = pet.x;
          pet = step(pet, (i / 20) * walk.actionEndsAt, view);
          assert.ok(pet.x >= 16 && pet.x <= right);
          assert.ok((pet.x - previous) * (walk.targetX - x) > 0);
          assert.equal(pet.y, 0);
        }
        assert.equal(pet.x, walk.targetX);
        assert.equal(pet.action, 'idle');
      }
    }
  }
});

test('walk eases in, cruises at constant speed and brakes to the exact endpoint', () => {
  for (const view of [desktop, mobile, { ...mobile, width: 107 }]) {
    for (const x of [16, view.width - view.petWidth - 16]) {
      const walk = start({ ...initial(view), x }, 'walk', view);
      const duration = walk.actionEndsAt;
      const dt = Math.min(32, duration / 32);
      const at = (t) => step(walk, t, view, dt).x;
      const travel = (t) => Math.abs(at(t + dt) - at(t));
      const cruise = travel(duration / 2);
      assert.ok(travel(0) < travel(dt) && travel(dt) < cruise);
      assert.ok(Math.abs(travel(duration / 3) - cruise) < 1e-8);
      assert.ok(Math.abs(travel((2 * duration) / 3) - cruise) < 1e-8);
      assert.ok(travel(duration - dt) < travel(duration - 2 * dt));
      assert.ok(travel(duration - 2 * dt) < cruise);
      assert.equal(at(0), x);
      assert.equal(at(duration), walk.targetX);
    }
  }
});

test('action changes preserve the bank and settle upright along the shortest arc', () => {
  for (const action of ['idle', 'wave', 'walk', 'dizzy']) {
    for (const tilt of [28, -43, 355, -374]) {
      const landing = start({ ...initial(), action: 'jetpack', tilt }, action);
      assert.equal(landing.previousAction, 'jetpack');
      assert.equal(landing.tilt, tilt);
      const bank = tilt - 360 * Math.round(tilt / 360);
      const next = step(landing, 16);
      assert.ok(Math.abs(next.tilt - bank * Math.exp(-0.16)) < 1e-8);
      const later = step(next, 100, desktop, 84);
      assert.ok(Math.abs(later.tilt - step(landing, 100, desktop, 100).tilt) < 1e-8);
      assert.equal(step(later, 700, desktop, 600).tilt, 0);
    }
  }
});

test('a walk requested in flight lands before the first step', () => {
  const flight = start(initial(), 'jetpack', desktop, fixed(), { variant: 'cruise' });
  const peak = step(flight, flight.actionEndsAt * 0.575);
  let pet = start(peak, 'walk');
  assert.equal(pet.y, peak.y);
  assert.ok(pet.falling);
  const duration = pet.actionEndsAt;
  let now = 0;
  while (pet.falling && now < 2000) {
    now += 16;
    pet = step(pet, now);
    assert.equal(pet.x, peak.x);
  }
  assert.equal(pet.y, 0);
  assert.equal(pet.actionEndsAt, now + duration);
  assert.equal(step(pet, pet.actionEndsAt).x, pet.targetX);
});

test('a new launch settles residual rotation during the crouch', () => {
  for (const variant of ['misfire', 'cruise', 'overdrive']) {
    const launch = start({ ...initial(), tilt: -22 }, 'jetpack', desktop, fixed(), { variant });
    const crouch = step(launch, 16);
    assert.equal(launch.tilt, -22);
    assert.ok(crouch.tilt > launch.tilt && crouch.tilt < 0);
    assert.equal(crouch.y, 0);
    assert.equal(crouch.flameIntensity, 'none');
  }
});

function loadRobotRenderer() {
  const { outputText } = ts.transpileModule(source('components/pet/characters/AstroBotSvg.tsx'), {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      jsx: ts.JsxEmit.ReactJSX,
      target: ts.ScriptTarget.ES2020,
    },
  });
  const components = {};
  vm.runInNewContext(outputText, { exports: components, require: createRequire(import.meta.url) });
  return (action, direction, options = {}) =>
    renderToStaticMarkup(
      createElement(components.AstroBotSvg, {
        action,
        direction,
        y: 0,
        petHeight: 78,
        progress: 0.5,
        thrusterActive: action === 'jetpack',
        ...options,
      })
    );
}
const render = loadRobotRenderer();

// Run the real button handlers without a DOM. Record state writes in order so
// we can tell whether the pose changes before the menu pauses the simulation.
const sitePetCode = ts.transpileModule(source('components/pet/SitePet.tsx'), {
  compilerOptions: {
    module: ts.ModuleKind.CommonJS,
    jsx: ts.JsxEmit.ReactJSX,
    target: ts.ScriptTarget.ES2020,
  },
}).outputText;

function petButton(state) {
  const changes = [];
  let button;
  function jsx(tag, props) {
    if (tag === 'button' && props.onContextMenu) button = props;
  }
  const modules = {
    react: {
      useCallback: (fn) => fn,
      useEffect: () => {},
      useRef: (current) => ({ current }),
      useState: (init) => [
        typeof init === 'function' ? init() : init,
        (value) => changes.push(value),
      ],
    },
    'react/jsx-runtime': { jsx, jsxs: jsx },
    'react-router-dom': { useLocation: () => context },
    '../../lib/theme': { useTheme: () => context },
    './pet.css': {},
    './characters/registry': { getPetCharacter: () => ({ name: 'Astro-Bot' }) },
    './petEngine': { ...engine, createInitialPetState: () => state },
  };
  const exports = {};
  vm.runInNewContext(sitePetCode, {
    exports,
    require: (id) => modules[id],
    document: { documentElement: { clientWidth: desktop.width }, hidden: false },
    window: { innerHeight: desktop.height, matchMedia: () => ({ matches: false }) },
  });
  exports.default();
  function contextMenu() {
    let prevented = false;
    button.onContextMenu({
      preventDefault: () => {
        prevented = true;
      },
    });
    assert.ok(prevented);
  }
  return { button, changes, contextMenu };
}

test('right-click stops a walk in place and turns toward the user before opening the menu', () => {
  const walk = step(start(initial(), 'walk'), 400);
  const { changes, contextMenu } = petButton(walk);
  contextMenu();
  const [idle, open] = changes;
  assert.equal(idle.action, 'idle');
  assert.equal(idle.x, walk.x);
  assert.equal(idle.previousAction, 'walk');
  assert.match(render(idle.action, idle.direction, idle), /data-entry="turn-out".*site-pet-face/);
  assert.equal(open, true);
});

test('right-click leaves ignition, flight, falls and drags uninterrupted with the menu closed', () => {
  const launch = start(initial(), 'jetpack', desktop, fixed(), { variant: 'cruise' });
  for (const state of [
    launch,
    step(launch, launch.actionEndsAt / 2),
    { ...initial(), falling: true },
    { ...start(initial(), 'walk'), y: 12 },
    start(initial(), 'dragged'),
  ]) {
    const { button, changes, contextMenu } = petButton(state);
    const right = { isPrimary: true, pointerId: 1, pointerType: 'mouse', button: 2, buttons: 2 };
    button.onPointerDown(right);
    button.onPointerMove({ ...right, clientX: 20 });
    contextMenu();
    button.onPointerUp({ ...right, type: 'pointerup', buttons: 0 });
    assert.deepEqual(changes, []);
  }
});

test('an ignored airborne long-press cannot trigger a drag or wave on release', () => {
  const { button, changes, contextMenu } = petButton(start(initial(), 'jetpack'));
  const touch = {
    isPrimary: true,
    pointerId: 1,
    pointerType: 'touch',
    button: 0,
    buttons: 1,
    clientX: 0,
    clientY: 0,
    currentTarget: { setPointerCapture() {} },
  };
  button.onPointerDown(touch);
  contextMenu();
  button.onPointerMove({ ...touch, clientX: 20 });
  button.onPointerUp({ ...touch, type: 'pointerup', buttons: 0 });
  assert.deepEqual(changes, []);
});

test('a context click preserves the primary pointer needed to release an active drag', () => {
  const { button, changes, contextMenu } = petButton(initial());
  const mouse = {
    isPrimary: true,
    pointerId: 1,
    pointerType: 'mouse',
    button: 0,
    buttons: 1,
    clientX: 0,
    clientY: 120,
    currentTarget: { setPointerCapture() {} },
  };
  button.onPointerDown(mouse);
  button.onPointerMove({ ...mouse, clientY: 40 });
  assert.equal(changes.at(-1).action, 'dragged');
  const before = changes.length;
  contextMenu();
  assert.equal(changes.length, before);
  button.onPointerUp({ ...mouse, type: 'pointerup', buttons: 0 });
  assert.equal(changes.at(-1).falling, true);
  assert.equal(changes.at(-1).y, 80);
});

test('pose entries distinguish turns, landing, recovery and wake without replaying on ordinary waves', () => {
  for (const [previousAction, action, entry] of [
    ['idle', 'walk', 'turn-in'],
    ['walk', 'wave', 'turn-out'],
    ['jetpack', 'dizzy', 'plop'],
    ['dizzy', 'idle', 'stand'],
    ['wave', 'sleep', 'sleep'],
    ['sleep', 'wave', 'wake'],
  ]) {
    const pose = render(action, 'left', { previousAction });
    assert.ok(pose.includes('data-entry="' + entry + '"'));
    assert.match(pose, /translate\(34 77\.5\).*site-pet-chassis.*site-pet-pose/);
  }
  assert.doesNotMatch(render('wave', 'left', { previousAction: 'idle' }), /data-entry=/);
});

test('the active pet sits on the viewport edge and its shadow stays there during flight', () => {
  const body = source('components/pet/SitePet.tsx').match(/className="(site-pet-body [^"]+)"/)[1];
  assert.ok(body.split(' ').includes('bottom-0'));
  for (const { petHeight } of [desktop, mobile]) {
    for (const action of ['idle', 'wave', 'walk']) {
      assert.match(render(action, 'right', { petHeight }), /translate\(34 77\.5\) scale\(1\)/);
    }
    const ignition = render('jetpack', 'right', { petHeight, progress: 0.13 });
    const airborne = render('jetpack', 'right', { petHeight, y: petHeight });
    assert.match(airborne, /translate\(34 155\.5\)/);
    assert.equal(ignition.match(/site-pet-flame/g)?.length, 4); // Two jets and two ground flares.
    assert.equal(airborne.match(/site-pet-flame/g)?.length, 2);
  }
});

test('only the walking pose mirrors for leftward travel and sleep text stays upright', () => {
  const mirror = /translate\(68 0\) scale\(-1 1\)/;
  for (const direction of ['left', 'right']) {
    const walk = render('walk', direction);
    assert.equal(mirror.test(walk), direction === 'left');
    assert.equal(walk.match(/site-pet-stride/g)?.length, 2);
    assert.equal(walk.match(/site-pet-swing/g)?.length, 2);
    for (const action of ['idle', 'wave', 'jetpack', 'dragged', 'sleep']) {
      const pose = render(action, direction);
      assert.doesNotMatch(pose, mirror);
      assert.match(pose, /site-pet-face/);
      assert.equal(pose.includes('Zzz'), action === 'sleep');
    }
  }
});

test('variant selection is even and remembers the last takeoff through intervening actions', () => {
  const counts = { misfire: 0, cruise: 0, overdrive: 0 };
  for (let i = 0; i < 300; i++) {
    const rng = fixed((i + 0.5) / 300);
    counts[pickJetpackVariant(undefined, rng)]++;
    for (const last of Object.keys(counts)) assert.notEqual(pickJetpackVariant(last, rng), last);
  }
  assert.deepEqual(counts, { misfire: 100, cruise: 100, overdrive: 100 });
  let pet = initial();
  for (const action of ['idle', 'wave', 'walk', 'dragged', 'sleep']) {
    const flight = start(pet, 'jetpack', desktop, fixed(0));
    assert.notEqual(flight.jetpackVariant, pet.lastJetpackVariant);
    pet = start(flight, action);
    assert.equal(pet.lastJetpackVariant, flight.jetpackVariant);
    assert.equal(pet.jetpackVariant, undefined);
    assert.equal(pet.flameIntensity, 'none');
  }
});

test('misfire sputters, wobbles, cuts out, plops and pauses to speak once', () => {
  for (const muted of [false, true]) {
    let pet = start(initial(), 'jetpack', desktop, fixed(), { variant: 'misfire' });
    const duration = pet.actionEndsAt;
    let top = 0;
    let sputtered = false;
    let wobbled = false;
    let cutOut = false;
    let landed = false;
    let landingSpeech;
    for (let i = 1; i < 100; i++) {
      const previous = pet;
      pet = step(pet, (i * duration) / 100, desktop, duration / 100, muted);
      top = Math.max(top, pet.y);
      if (i < 16) assert.equal(pet.y, 0);
      if (pet.flameIntensity === 'sputter') sputtered = true;
      if (pet.tilt && pet.x !== pet.startX) wobbled = true;
      if (pet.y < previous.y) {
        cutOut = true;
        assert.equal(pet.flameIntensity, 'none');
        assert.equal(pet.thrusterActive, false);
        if (!pet.y) {
          landed = true;
          landingSpeech = pet.speech;
        }
      }
      if (landed) {
        assert.equal(pet.y, 0);
        assert.equal(pet.tilt, 0);
        assert.equal(pet.speech, landingSpeech);
      } else assert.equal(pet.speech, null);
    }
    assert.ok(top >= 26 && top <= 48);
    assert.ok(sputtered && wobbled && cutOut && landed);
    if (muted) assert.equal(landingSpeech, null);
    else assert.match(landingSpeech, /哑火|燃料|喷嚏/);
    assert.ok(['idle', 'walk', 'wave'].includes(step(pet, duration).action));
  }
});

test('cruise crouches, ignites, banks through an arc and lands without a second ignition', () => {
  for (const view of [desktop, mobile]) {
    const flight = start(initial(view), 'jetpack', view, fixed(), { variant: 'cruise' });
    assert.ok(flight.actionEndsAt >= 4800 && flight.actionEndsAt <= 6200);
    const at = (fraction) =>
      step(flight, fraction * flight.actionEndsAt, view, 16, false, fixed(0.99));
    assert.equal(at(0.1).thrusterActive, false);
    assert.equal(at(0.13).thrusterActive, true);
    assert.equal(at(0.15).y, 0);
    assert.equal(at(0.15).x, flight.x);
    const peak = at(0.575);
    assert.ok(Math.abs(peak.y - 0.52 * (view.height - view.petHeight - 104)) < 1e-6);
    assert.ok(at(0.3).y > 0 && at(0.3).y < peak.y);
    assert.ok(at(0.75).y < peak.y && at(0.75).y > at(0.9).y);
    assert.ok(at(0.99).thrusterActive && at(0.99).y < 1);
    assert.notEqual(peak.x, flight.x);
    assert.ok(peak.x >= 16 && peak.x <= view.width - view.petWidth - 16);
    const landed = at(1);
    assert.equal(landed.y, 0);
    assert.equal(landed.thrusterActive, false);
    assert.notEqual(landed.action, 'jetpack');
    const low = step(flight, 0.55 * flight.actionEndsAt, { ...view, height: view.petHeight + 105 });
    assert.ok(low.y > 0 && low.y <= 9);
    assert.equal(peak.flameIntensity, 'normal');
    assert.ok(Math.abs(peak.tilt) > 18 && Math.abs(peak.tilt) <= 22);
    assert.equal(Math.sign(peak.tilt), Math.sign(peak.vx));
  }
});

test('cruise scales its span and peak while staying inside the safe rectangle', () => {
  for (const view of [desktop, mobile, { ...desktop, width: 1920, height: 1080 }]) {
    const space = view.width - view.petWidth;
    const margin = Math.min(48, Math.max(16, space * 0.08));
    const span = space - 2 * margin;
    const ceiling = view.height - view.petHeight - 104;
    for (const x of [16, space / 2, space - 16]) {
      for (const roll of [0, 0.5, 0.999]) {
        const flight = start({ ...initial(view), x }, 'jetpack', view, fixed(roll), {
          variant: 'cruise',
        });
        let peak = 0;
        let pet = flight;
        for (let i = 1; i <= 200; i++) {
          pet = step(pet, (flight.actionEndsAt * i) / 200, view, flight.actionEndsAt / 200);
          assert.ok(pet.x >= margin - 1e-6 && pet.x <= space - margin + 1e-6);
          assert.ok(pet.y <= ceiling);
          if (i > 30 && i < 200) assert.ok(pet.y > 0);
          peak = Math.max(peak, pet.y);
        }
        const distance = Math.abs(pet.x - flight.x);
        assert.ok(distance >= 0.5 * span - 1e-6 && distance <= 0.78 * span + 1e-6);
        if (view.width >= 1280) assert.ok(distance >= 320);
        assert.ok(peak >= 0.42 * ceiling - 1e-6 && peak <= 0.62 * ceiling + 1e-6);
        assert.equal(pet.tilt, 0);
        assert.equal(pet.y, 0);
      }
    }
  }
});

test('overdrive brakes before contact, rebounds elastically and turns continuously', () => {
  let pet = start(initial(), 'jetpack', desktop, fixed(), { variant: 'overdrive' });
  const incoming = pet.vx;
  let slowest = incoming;
  let contact;
  for (let now = 8; now < 1600; now += 8) {
    const prev = pet;
    pet = step(pet, now, desktop, 8);
    assert.ok(Math.abs(pet.tilt - prev.tilt) <= 340 * 0.008 + 1e-6);
    assert.ok(Math.abs(pet.vx - prev.vx) < 50);
    slowest = Math.min(slowest, Math.abs(pet.vx));
    if (pet.bounces > prev.bounces) {
      assert.equal(pet.bounces, 1);
      assert.ok(pet.x > desktop.width - desktop.petWidth - 17);
      assert.ok(pet.bounceX.elapsed >= 0 && pet.bounceX.elapsed < 0.008);
      contact = now;
    }
  }
  assert.ok(contact && slowest < incoming * 0.08);
  assert.ok(Math.abs(pet.vx + 0.95 * incoming) < 1e-6);
  assert.equal(pet.direction, 'left');
  assert.equal(pet.bounceX, undefined);
});

test('overdrive stays readable, coasts after cutout and recovers from dizzy', () => {
  const large = { ...desktop, width: 1920, height: 1080 };
  const tall = { ...desktop, width: 2560, height: 1440 };
  for (const [view, dt, muted] of [
    [desktop, 16, false],
    [large, 16, false],
    [tall, 16, true],
    [mobile, 93, true],
  ]) {
    for (const roll of [0.1, 0.5, 0.9]) {
      let pet = start(initial(view), 'jetpack', view, fixed(roll), { variant: 'overdrive' });
      const cutoff = pet.actionEndsAt;
      assert.ok(cutoff * 0.9 >= 3800 && cutoff * 0.9 <= 4800);
      const hits = new Set();
      let stallX;
      let maxBank = 0;
      let now = 0;
      while (pet.action === 'jetpack' && now < 8000) {
        const prev = pet;
        now += dt;
        pet = step(pet, now, view, dt, muted, fixed(roll));
        assert.ok(pet.y >= 0 && pet.y <= view.height - view.petHeight - 80);
        assert.ok(pet.x >= 16 && pet.x <= view.width - view.petWidth - 16);
        assert.ok(Math.hypot(pet.vx, pet.vy) <= 650);
        assert.ok(Math.hypot(pet.x - prev.x, pet.y - prev.y) <= (650 * dt) / 1000);
        if (pet.action === 'jetpack')
          assert.ok(Math.abs(pet.tilt - prev.tilt) <= (340 * dt) / 1000 + 1e-6);
        if (pet.flameIntensity === 'overdrive') {
          maxBank = Math.max(maxBank, Math.abs(pet.tilt));
          if (pet.vx * prev.vx < 0) hits.add(pet.vx > 0 ? 'left' : 'right');
          if (pet.vy * prev.vy < 0) hits.add(pet.vy > 0 ? 'floor' : 'ceiling');
          if (pet.vx) assert.equal(pet.direction, pet.vx > 0 ? 'right' : 'left');
        }
        if (now >= cutoff && pet.action === 'jetpack') {
          stallX ??= pet.x;
          assert.ok(pet.falling && pet.vy <= 0);
          assert.equal(pet.flameIntensity, 'none');
          assert.equal(pet.thrusterActive, false);
          if (prev.falling) {
            assert.ok(pet.y < prev.y && pet.vy <= prev.vy);
            assert.ok(Math.abs(pet.vx - prev.vx * Math.exp((-2.5 * dt) / 1000)) < 1e-6);
            if (prev.vy > -300) assert.ok(Math.abs(pet.vy - prev.vy + 1.3 * dt) < 1e-6);
          }
        }
      }
      assert.ok(maxBank > 45 && hits.has('floor') && hits.has('ceiling'));
      assert.ok(hits.has('left') || hits.has('right'));
      assert.ok(pet.bounces >= 3 && pet.bounces <= 5);
      assert.ok(Math.abs(pet.x - stallX) > 10);
      assert.equal(pet.action, 'dizzy');
      assert.equal(pet.y, 0);
      assert.equal(pet.previousAction, 'jetpack');
      assert.equal(step(pet, now + 800, view, 800).tilt, 0);
      assert.equal(pet.flameIntensity, 'none');
      assert.equal(pet.lastJetpackVariant, 'overdrive');
      if (muted) assert.equal(pet.speech, null);
      else assert.match(pet.speech, /星星|推力|陀螺仪/);
      const rest = pet.actionEndsAt - now;
      assert.ok(rest >= 2800 && rest <= 3600);
      assert.equal(step(pet, pet.actionEndsAt - 1, view).action, 'dizzy');
      const idle = step(pet, pet.actionEndsAt, view);
      assert.equal(idle.action, 'idle');
      assert.equal(step(idle, idle.actionEndsAt, view, dt, muted, fixed(0)).action, 'walk');
    }
  }
});

test('overdrive compresses the chassis on the impact axis, springs back and settles', () => {
  function scale(bounceX, bounceY) {
    const svg = render('jetpack', 'right', {
      jetpackVariant: 'overdrive',
      y: 70,
      bounceX,
      bounceY,
    });
    const match = svg.match(/site-pet-chassis[^>]*transform:scale\(([^)]+)\)/);
    return match ? match[1].split(',').map(Number) : [1, 1];
  }
  const [x, y] = scale(0.045, 0);
  assert.ok(x < 1 && y > 1);
  assert.deepEqual(scale(0, 0.045), [y, x]);
  assert.ok(scale(0.135, 0)[0] > 1);
  assert.deepEqual(scale(0.18, 0), [1, 1]);
});

test('SVG keeps the shadow level, renders distinct jets and a seated dizzy recovery', () => {
  const seated = render('dizzy', 'left');
  assert.match(seated, /site-pet-dizzy.*translate\(34 74\)/);
  assert.match(seated, /translate\(0 3\.5\)/);
  assert.equal(seated.match(/site-pet-spiral/g)?.length, 2);
  assert.equal(seated.match(/site-pet-star/g)?.length, 3);
  assert.doesNotMatch(seated, /site-pet-flame|site-pet-boot/);
  for (const flameIntensity of ['none', 'sputter', 'normal', 'overdrive']) {
    const jetpackVariant =
      flameIntensity === 'overdrive'
        ? 'overdrive'
        : flameIntensity === 'normal'
          ? 'cruise'
          : 'misfire';
    const pose = render('jetpack', 'right', {
      flameIntensity,
      jetpackVariant,
      tilt: 18,
      y: 30,
      progress: 0.38,
    });
    assert.ok(pose.includes('data-flame="' + flameIntensity + '"'));
    assert.match(pose, /translate\(34 107\.5\).*site-pet-chassis.*rotate\(18 34 42\)/);
    assert.equal(pose.match(/site-pet-flame/g)?.length ?? 0, flameIntensity === 'none' ? 0 : 2);
    if (jetpackVariant === 'misfire') assert.match(pose, /site-pet-smoke/);
    if (flameIntensity === 'overdrive') assert.ok(pose.match(/site-pet-spark/g).length > 4);
  }
});

test('drag holds altitude, release accelerates then brakes softly even on slow frames', () => {
  for (const dt of [16, 85]) {
    const dragged = { ...start(initial(), 'dragged'), y: 460 };
    assert.equal(step(dragged, 9000).y, 460);
    let pet = start(dragged, 'idle', desktop, fixed(), { release: true });
    assert.ok(pet.falling && !pet.isDragging);
    const speeds = [];
    const braking = [];
    for (let now = dt; now < 2400 && pet.y > 0; now += dt) {
      const before = pet.y;
      pet = step(pet, now, desktop, dt);
      assert.ok(pet.y >= 0 && pet.y < before);
      if (pet.thrusterActive) {
        assert.ok(pet.y <= 44);
        braking.push(pet.fallSpeed);
      } else if (pet.y > 0) speeds.push(pet.fallSpeed);
    }
    assert.ok(speeds.at(-1) > speeds[0]);
    assert.ok(braking.length > 1 && braking.at(-1) < braking[0]);
    assert.equal(pet.y, 0);
    assert.equal(pet.fallSpeed, 0);
    assert.equal(pet.thrusterActive, false);
    assert.equal(pet.falling, false);
  }
});

test('speech recognizes nested routes, themes, times, actions and wake-up without repeating', () => {
  function check(values, pattern, roll = 0, cue) {
    const input = { ...context, ...values };
    const line = resolvePetSpeech(input, undefined, fixed(roll), cue);
    assert.match(line, pattern);
    const other = resolvePetSpeech(input, line, fixed(roll), cue);
    assert.ok(other.trim());
    assert.notEqual(other, line);
  }
  for (const [pathname, pattern] of Object.entries({
    '/': /档案/,
    '/funds': /限购/,
    '/radar': /雷达/,
    '/etf': /汪汪队/,
    '/stocks': /研报/,
    '/lab': /实验室/,
    '/notes/abc': /笔记/,
    '/projects/p': /项目/,
    '/changelog': /日志/,
    '/admin': /后台/,
  }))
    check({ pathname }, pattern, 0, 'route');
  for (const [themeId, pattern] of Object.entries({
    wormhole: /星云/,
    'wormhole-void': /虚空/,
    obsidian: /黑白/,
    porcelain: /钴蓝/,
  }))
    check({ themeId }, pattern, 0.99);
  for (const [hour, pattern] of [
    [8, /早上/],
    [14, /午后/],
    [21, /晚上/],
    [2, /夜深/],
  ]) {
    check({ hour }, pattern, 0.6);
  }
  check({ action: 'wave' }, /信号/);
  check({ action: 'dragged' }, /失重/);
  check({ action: 'jetpack' }, /点火/);
  check({ action: 'jetpack', jetpackVariant: 'misfire' }, /哑火/);
  check({ action: 'jetpack', jetpackVariant: 'cruise' }, /巡航/);
  check({ action: 'jetpack', jetpackVariant: 'overdrive' }, /油门/);
  check({ action: 'dizzy' }, /星星/);
  check({ action: 'wave' }, /满电/, 0, 'wake');
});

test('speech expires on time, mute suppresses autonomous dialogue and sleep stays inactive', () => {
  const talking = speak(initial(), context, 0, fixed());
  assert.ok(step(talking, talking.speechEndsAt - 1).speech);
  assert.equal(step(talking, talking.speechEndsAt).speech, null);
  assert.equal(step(talking, 1, desktop, 1, true).speech, null);
  for (const muted of [true, false]) {
    const next = step(initial(), initial().actionEndsAt, desktop, 16, muted, fixed(0));
    assert.equal(next.action, 'walk');
    assert.equal(Boolean(next.speech), !muted);
  }
  assert.equal(step(start(initial(), 'sleep'), 100000).action, 'sleep');
});

test('a route greeting survives an action transition and expires on its own deadline', () => {
  const talking = speak(
    start(initial(), 'wave'),
    { ...context, pathname: '/notes' },
    2200,
    fixed(0),
    'route'
  );
  const walking = step(talking, talking.actionEndsAt, desktop, 16, false, fixed(0));
  assert.equal(walking.action, 'walk');
  assert.match(walking.speech, /笔记/);
  assert.equal(walking.speechEndsAt, talking.speechEndsAt);
  assert.equal(step(walking, talking.speechEndsAt).speech, null);
});

test('a cancelled drag returns to timed idle and cannot leave the pet suspended', () => {
  const cancelled = { ...start(initial(), 'dragged'), y: 35, isDragging: false };
  const falling = step(cancelled, 100);
  assert.equal(falling.action, 'idle');
  assert.ok(Number.isFinite(falling.actionEndsAt));
  assert.ok(falling.y < 35 && falling.thrusterActive);
  const landed = step(falling, 1100, desktop, 1000);
  assert.equal(landed.y, 0);
  assert.equal(landed.falling, false);
  assert.equal(landed.thrusterActive, false);
});

test('preferences validate fields, tolerate broken or unavailable storage, and round trip', () => {
  const defaults = { characterId: 'astro-bot', sleeping: false, muted: false };
  assert.deepEqual({ ...readPetPrefs() }, defaults);
  for (const value of ['{', 'null', '[]', '{"sleeping":"true","muted":1,"characterId":" "}']) {
    assert.deepEqual({ ...readPetPrefs({ getItem: () => value }) }, defaults);
  }
  const denied = () => {
    throw new Error('Storage denied');
  };
  assert.deepEqual({ ...readPetPrefs({ getItem: denied }) }, defaults);
  assert.doesNotThrow(() => writePetPrefs(defaults, { setItem: denied }));
  const saved = new Map();
  const storage = {
    getItem: (key) => saved.get(key),
    setItem: (key, value) => saved.set(key, value),
  };
  const prefs = { characterId: 'future-character', sleeping: true, muted: true };
  writePetPrefs(prefs, storage);
  assert.deepEqual(JSON.parse(saved.get('yellven_pet_prefs')), prefs);
  assert.deepEqual({ ...readPetPrefs(storage) }, prefs);
});

test('AppShell mounts the lazy pet outside route guards and keeps the stage click-through', () => {
  const app = source('App.tsx');
  assert.match(
    app,
    /const SitePet = lazyWithRetry\(\(\) => import\('\.\/components\/pet\/SitePet'\)\)/
  );
  const tree = ts.createSourceFile('App.tsx', app, ts.ScriptTarget.ES2020, true, ts.ScriptKind.TSX);
  const shell = tree.statements.find(
    (node) => ts.isFunctionDeclaration(node) && node.name.text === 'AppShell'
  );
  const root = shell.body.statements.find(ts.isReturnStatement).expression.expression;
  const suspense = root.children
    .filter(ts.isJsxElement)
    .find((node) => node.openingElement.tagName.getText() === 'Suspense');
  assert.ok(
    suspense.children.some(
      (node) => ts.isJsxSelfClosingElement(node) && node.tagName.getText() === 'SitePet'
    )
  );
  const stage = source('components/pet/SitePet.tsx').match(/className="(site-pet-stage [^"]+)"/)[1];
  for (const utility of ['pointer-events-none', 'fixed', 'inset-0', 'z-40'])
    assert.ok(stage.split(' ').includes(utility));
});

test('three-form progression always starts at form 1 and strictly cycles 1 -> 2 -> 3 -> 1', () => {
  const pet = createInitialPetState(desktop.width, desktop.petWidth, 1000, fixed(0.5));
  assert.equal(pet.form, 1);
  assert.equal(pet.formChangedAt, 1000);
  assert.equal(pet.nextFormCheckAt, 1000 + 29_000);
  assert.equal(nextPetForm(1), 2);
  assert.equal(nextPetForm(2), 3);
  assert.equal(nextPetForm(3), 1);
  assert.deepEqual(
    [PET_FORM_META[1].code, PET_FORM_META[2].code, PET_FORM_META[3].code],
    ['Astro-01', 'Astro-02', 'Astro-03']
  );
  let cur = pet;
  const visited = [cur.form];
  for (let i = 0; i < 4; i++) {
    cur = advancePetFormImmediate(cur, 2000 + i * 1000, fixed(0.5));
    visited.push(cur.form);
  }
  assert.deepEqual(visited, [1, 2, 3, 1, 2]);
  assert.equal(scheduleNextFormCheck(2, 0, fixed(0)), 30_000);
  assert.equal(scheduleNextFormCheck(2, 0, fixed(1)), 45_000);
  assert.equal(scheduleNextFormCheck(3, 0, fixed(0)), 25_000);
  assert.equal(scheduleNextFormCheck(3, 0, fixed(1)), 40_000);
});

test('autonomous cycle transforms 1 -> 2 -> 3 -> 1 while continuing regular behaviors in each form', () => {
  let seed = 17;
  const rng = () => {
    seed = (seed * 48271) % 2147483647;
    return seed / 2147483647;
  };
  let pet = createInitialPetState(desktop.width, desktop.petWidth, 0, rng);
  const formsSeen = [pet.form];
  const actionsByForm = { 1: new Set(), 2: new Set(), 3: new Set() };
  let now = 0;
  let transforms = 0;
  while (now < 160_000 && formsSeen.length < 4) {
    now += 100;
    const prevAction = pet.action;
    const prevForm = pet.form;
    pet = stepPetState(pet, 100, now, desktop, context, false, rng);
    if (pet.action === 'transform' && prevAction !== 'transform') transforms++;
    if (pet.action !== 'transform') actionsByForm[pet.form].add(pet.action);
    if (pet.form !== prevForm) formsSeen.push(pet.form);
  }
  assert.deepEqual(formsSeen, [1, 2, 3, 1]);
  assert.equal(transforms, 3);
  for (const f of [1, 2, 3]) {
    assert.ok(actionsByForm[f].has('idle'));
    assert.ok(actionsByForm[f].size >= 2);
  }
});

test('transform animation levitates, speaks once at lock-in, ignores duplicate triggers and settles safely on interrupt', () => {
  for (const [from, to, dur] of [
    [1, 2, 2200],
    [2, 3, 2600],
    [3, 1, 1900],
  ]) {
    assert.equal(transformDuration(from, to), dur);
    let pet = start({ ...initial(), form: from }, 'transform');
    assert.equal(pet.action, 'transform');
    assert.equal(pet.transformFrom, from);
    assert.equal(pet.transformTo, to);
    // Duplicate transform request must not skip a form.
    assert.equal(start(pet, 'transform'), pet);

    let maxY = 0;
    let speechChanges = 0;
    let lastSpeech = null;
    for (let now = 50; now < dur; now += 50) {
      pet = step(pet, now, desktop, 50, false);
      maxY = Math.max(maxY, pet.y);
      if (pet.speech && pet.speech !== lastSpeech) {
        speechChanges++;
        lastSpeech = pet.speech;
      }
    }
    assert.ok(maxY > 5);
    assert.equal(speechChanges, 1);
    assert.ok(lastSpeech);

    // Mid-transform interruption before commit keeps original form; after commit locks new form.
    const commitAt = transformCommitProgress(from, to);
    const early = start(
      step(start({ ...initial(), form: from }, 'transform'), dur * (commitAt - 0.15)),
      'dragged'
    );
    assert.equal(early.form, from);
    assert.equal(early.transformTo, undefined);
    const late = start(
      step(start({ ...initial(), form: from }, 'transform'), dur * (commitAt + 0.15)),
      'dragged',
      desktop,
      fixed(),
      {}
    );
    // Passing nowMs past commit progress commits the new form.
    const lateTimed = startPetAction(
      start({ ...initial(), form: from }, 'transform'),
      'dragged',
      desktop.width,
      desktop.petWidth,
      dur * (commitAt + 0.15),
      fixed()
    );
    assert.equal(late.form, from); // start() uses nowMs=0 (< commit)
    assert.equal(lateTimed.form, to);

    // Completing the transform commits the next form on the ground.
    const done = step(pet, dur, desktop, 50, false);
    assert.equal(done.form, to);
    assert.equal(done.action, 'idle');
    assert.equal(done.y, 0);
    assert.equal(done.transformTo, undefined);
  }
});

test('transform requested mid-flight soft-lands first before starting transformation clock', () => {
  const flight = start(initial(), 'jetpack', desktop, fixed(), { variant: 'cruise' });
  const peak = step(flight, flight.actionEndsAt * 0.575);
  let pet = start(peak, 'transform');
  assert.equal(pet.action, 'transform');
  assert.equal(pet.y, peak.y);
  assert.ok(pet.falling);
  const dur = pet.actionEndsAt;
  let now = 0;
  while (pet.falling && now < 2500) {
    now += 16;
    pet = step(pet, now);
  }
  assert.equal(pet.y, 0);
  assert.equal(pet.falling, false);
  assert.equal(pet.actionEndsAt, now + dur);
  const done = step(pet, pet.actionEndsAt);
  assert.equal(done.form, 2);
});

test('form 2 and form 3 scale patrol speed and offer distinct Chinese dialogue lines', () => {
  const f1 = start({ ...initial(), x: 16, form: 1 }, 'walk', desktop, fixed(0.5));
  const f2 = start({ ...initial(), x: 16, form: 2 }, 'walk', desktop, fixed(0.5));
  const f3 = start({ ...initial(), x: 16, form: 3 }, 'walk', desktop, fixed(0.5));
  const speed = (w) => (Math.abs(w.targetX - w.startX) * 1000) / w.actionEndsAt;
  assert.ok(speed(f2) > speed(f1) * 1.15 && speed(f2) < speed(f1) * 1.21);
  assert.ok(speed(f3) > speed(f1) * 1.29 && speed(f3) < speed(f1) * 1.35);
  for (const [to, pattern] of [
    [2, /战术|切角|星核/],
    [3, /裂甲|星翼|翼舱/],
    [1, /翼舱|装甲|裂甲/],
  ]) {
    const line = resolvePetSpeech(
      { ...context, action: 'transform', transformTo: to },
      undefined,
      fixed(0),
      'transform'
    );
    assert.match(line, pattern);
  }
  assert.match(
    resolvePetSpeech({ ...context, form: 2, action: 'wave' }, undefined, fixed(0), 'action'),
    /战术|机甲/
  );
  assert.match(
    resolvePetSpeech({ ...context, form: 3, action: 'wave' }, undefined, fixed(0), 'action'),
    /星翼|全武装/
  );
  assert.equal(
    shouldTriggerAutoTransform({ ...initial(), form: 1, nextFormCheckAt: 10 }, 5),
    false
  );
  assert.equal(
    shouldTriggerAutoTransform(
      { ...initial(), form: 1, formChangedAt: 0, nextFormCheckAt: 22_000 },
      45_000,
      fixed(0.99)
    ),
    true
  );
});

test('right-click during transformation leaves animation uninterrupted with menu closed', () => {
  const transforming = start(initial(), 'transform');
  const { changes, contextMenu } = petButton(transforming);
  contextMenu();
  assert.deepEqual(changes, []);
});

test('AstroBotSvg renders Proposal A articulated forms, mid-transform rigs, walking, jetpack, dizzy and compact sleep', () => {
  // Mid-transform 1 -> 2 shows V-Fin deploying while retaining visor & 4-point star core.
  const tx12 = render('transform', 'right', {
    form: 1,
    transformFrom: 1,
    transformTo: 2,
    progress: 0.58,
  });
  assert.ok(tx12.includes('data-transform="1-2"'));
  assert.match(tx12, /site-pet-mecha-vfin/);
  assert.match(tx12, /site-pet-mecha-core/);

  // Mid-transform 2 -> 3 deploys upper V-Fin, Psycho-Frame veins, railguns, 6 wings & plasma blades.
  const tx23 = render('transform', 'right', {
    form: 2,
    transformFrom: 2,
    transformTo: 3,
    progress: 0.82,
  });
  assert.ok(tx23.includes('data-transform="2-3"'));
  assert.match(tx23, /site-pet-mecha-vfin-upper/);
  assert.match(tx23, /site-pet-mecha-vein/);
  assert.equal(tx23.match(/site-pet-mecha-railgun/g)?.length, 2);
  assert.equal(tx23.match(/site-pet-mecha-wing"/g)?.length, 6);
  assert.match(tx23, /site-pet-mecha-plasma/);

  // Form 2 & Form 3 normal poses keep exact flame counts, centered eye blinks, grounded gait, dizzy & compact sleep.
  for (const form of [2, 3]) {
    const front = render('idle', 'right', { form });
    assert.match(front, /translate\(26 30\)"><g class="site-pet-blink"/);
    assert.match(front, /translate\(42 30\) scale\(-1 1\)"><g class="site-pet-blink"/);
    assert.doesNotMatch(front, /class="site-pet-blink"[^>]*><circle cx="26" cy="30"/);

    const walk = render('walk', 'left', { form });
    assert.ok(walk.includes(`data-form="${form}"`));
    assert.match(walk, /translate\(68 0\) scale\(-1 1\)/);
    assert.match(walk, /translate\(39\.5 0\)"><g class="site-pet-blink"/);
    assert.match(walk, /translate\(52 0\)"><g class="site-pet-blink"/);
    assert.equal(walk.match(/site-pet-blink/g)?.length, 2);

    const ignition = render('jetpack', 'right', { form, progress: 0.13 });
    const airborne = render('jetpack', 'right', { form, y: 78 });
    assert.equal(ignition.match(/site-pet-flame/g)?.length, 4);
    assert.equal(airborne.match(/site-pet-flame/g)?.length, 2);

    const dizzy = render('dizzy', 'right', { form });
    assert.equal(dizzy.match(/site-pet-spiral/g)?.length, 2);
    assert.equal(dizzy.match(/site-pet-star/g)?.length, 3);

    const sleepDock = render('sleep', 'right', { form, petHeight: 32 });
    assert.doesNotMatch(sleepDock, /site-pet-mecha-railgun|site-pet-mecha-plasma/);
  }

  // Prevent browser SVG filter buffer clipping on overflowing mecha V-Fins and wings.
  const petCss = source('components/pet/pet.css');
  assert.match(petCss, /\.site-pet-chassis[\s\S]*filter:\s*none;/);
  assert.doesNotMatch(petCss, /drop-shadow\(/);
});
