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
  clampPetPosition, createInitialPetState, pickNextAutonomousAction, readPetPrefs,
  resolvePetSpeech, speak, startPetAction, stepPetState, writePetPrefs,
} = engine;
const desktop = { width: 1280, height: 800, ...engine.DESKTOP_PET_SIZE };
const mobile = { width: 320, height: 568, ...engine.MOBILE_PET_SIZE };
const context = { pathname: '/', themeId: 'wormhole', hour: 14, action: 'idle' };
const fixed = (value = 0.5) => () => value;
const initial = (view = desktop) => createInitialPetState(view.width, view.petWidth, 0);
const start = (state, action, view = desktop, rng = fixed(), options) =>
  startPetAction(state, action, view.width, view.petWidth, 0, rng, options);
const step = (state, time, view = desktop, dt = 16, muted = false, rng = fixed()) =>
  stepPetState(state, dt, time, view, context, muted, rng);

test('initial idle pose and margins adapt to desktop, mobile and tiny viewports', () => {
  assert.deepEqual([desktop.petWidth, desktop.petHeight, mobile.petWidth, mobile.petHeight], [68, 78, 56, 64]);
  for (const view of [desktop, mobile, { ...mobile, width: 70, height: 95 }]) {
    const { width, height, petWidth, petHeight } = view;
    const pet = createInitialPetState(width, petWidth, 123);
    assert.equal(pet.action, 'idle');
    assert.equal(pet.actionStartedAt, 123);
    assert.equal(pet.y, 0);
    assert.equal(pet.speech, null);
    const maxX = Math.max(16, width - petWidth - 16);
    assert.ok(pet.x >= maxX * .7 && pet.x <= maxX);
    const clamp = (x, y) => ({ ...clampPetPosition(x, y, width, height, petWidth, petHeight) });
    assert.deepEqual(clamp(-500, -12), { x: 16, y: 0 });
    assert.deepEqual(clamp(5000, 9999), { x: maxX, y: Math.max(0, height - petHeight - 80) });
    assert.deepEqual(clamp(pet.x, 0), { x: pet.x, y: 0 });
  }
});

test('autonomous selection follows weights and excludes successive flights', () => {
  const counts = { idle: 0, wave: 0, jetpack: 0, walk: 0 };
  for (let i = 0; i < 100; i++) {
    const rng = fixed((i + .5) / 100);
    counts[pickNextAutonomousAction('idle', rng)]++;
    assert.ok(['idle', 'wave', 'walk'].includes(pickNextAutonomousAction('jetpack', rng)));
  }
  assert.deepEqual(counts, { idle: 25, wave: 18, jetpack: 12, walk: 45 });
});

test('walk chooses reachable targets, faces them and advances at the specified speed', () => {
  for (const view of [desktop, mobile, { ...mobile, width: 148 }]) {
    const right = view.width - view.petWidth - 16;
    for (const x of [16, (16 + right) / 2, right]) {
      for (const roll of [0, .49, .99]) {
        const walk = start({ ...initial(view), x }, 'walk', view, fixed(roll));
        const distance = Math.abs(walk.targetX - x);
        assert.ok(distance >= Math.min(90, Math.max(right - x, x - 16)));
        assert.equal(walk.direction, walk.targetX < x ? 'left' : 'right');
        const speed = distance * 1000 / walk.actionEndsAt;
        assert.ok(speed >= 65 && speed <= 95);
        let pet = walk;
        for (let i = 1; i <= 20; i++) {
          pet = step(pet, i / 20 * walk.actionEndsAt, view);
          assert.ok(pet.x >= 16 && pet.x <= right);
          assert.ok(Math.abs(pet.x - x - (walk.targetX - x) * i / 20) < 1e-6);
          assert.equal(pet.y, 0);
        }
        assert.equal(pet.action, 'idle');
      }
    }
  }
});

function loadRobotRenderer() {
  const { outputText } = ts.transpileModule(source('components/pet/characters/AstroBotSvg.tsx'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, target: ts.ScriptTarget.ES2020 },
  });
  const components = {};
  vm.runInNewContext(outputText, { exports: components, require: createRequire(import.meta.url) });
  return (action, direction, options = {}) => renderToStaticMarkup(createElement(components.AstroBotSvg, {
    action, direction, y: 0, petHeight: 78, progress: .5, thrusterActive: action === 'jetpack',
    ...options,
  }));
}
const render = loadRobotRenderer();

test('the active pet sits on the viewport edge and its shadow stays there during flight', () => {
  const body = source('components/pet/SitePet.tsx').match(/className="(site-pet-body [^"]+)"/)[1];
  assert.ok(body.split(' ').includes('bottom-0'));
  for (const { petHeight } of [desktop, mobile]) {
    for (const action of ['idle', 'wave', 'walk']) {
      assert.match(render(action, 'right', { petHeight }), /translate\(34 77\.5\) scale\(1\)/);
    }
    const ignition = render('jetpack', 'right', { petHeight, progress: .13 });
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

test('flight crouches, ignites, hovers and lands without a second ignition', () => {
  for (const view of [desktop, mobile]) {
    const flight = start(initial(view), 'jetpack', view);
    assert.ok(flight.actionEndsAt >= 3400 && flight.actionEndsAt <= 4200);
    const at = fraction => step(flight, fraction * flight.actionEndsAt, view, 16, false, fixed(.99));
    assert.equal(at(.1).thrusterActive, false);
    assert.equal(at(.13).thrusterActive, true);
    assert.equal(at(.15).y, 0);
    assert.equal(at(.15).x, flight.x);
    const peak = at(.55);
    assert.ok(peak.y >= 120 && peak.y <= 180);
    assert.ok(at(.3).y > 0 && at(.3).y < peak.y);
    assert.ok(at(.75).y < peak.y && at(.75).y > at(.9).y);
    assert.ok(at(.99).thrusterActive && at(.99).y < 1);
    assert.notEqual(peak.x, flight.x);
    assert.ok(peak.x >= 16 && peak.x <= view.width - view.petWidth - 16);
    const landed = at(1);
    assert.equal(landed.y, 0);
    assert.equal(landed.thrusterActive, false);
    assert.notEqual(landed.action, 'jetpack');
    assert.equal(step(flight, .55 * flight.actionEndsAt, { ...view, height: view.petHeight + 105 }).y, 25);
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
    '/': /档案/, '/funds': /限购/, '/notes/abc': /笔记/, '/projects/p': /项目/,
    '/changelog': /日志/, '/admin': /后台/,
  })) check({ pathname }, pattern, 0, 'route');
  for (const [themeId, pattern] of Object.entries({
    wormhole: /星云/, terminal: /终端/, obsidian: /黑白/, paper: /纸/, pine: /翠绿/,
    blueprint: /深海/, porcelain: /钴蓝/,
  })) check({ themeId }, pattern, .99);
  for (const [hour, pattern] of [[8, /早上/], [14, /午后/], [21, /晚上/], [2, /夜深/]]) {
    check({ hour }, pattern, .6);
  }
  check({ action: 'wave' }, /信号/);
  check({ action: 'dragged' }, /失重/);
  check({ action: 'jetpack' }, /点火/);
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
  const talking = speak(start(initial(), 'wave'), { ...context, pathname: '/notes' }, 2200, fixed(0), 'route');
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
  const denied = () => { throw new Error('Storage denied'); };
  assert.deepEqual({ ...readPetPrefs({ getItem: denied }) }, defaults);
  assert.doesNotThrow(() => writePetPrefs(defaults, { setItem: denied }));
  const saved = new Map();
  const storage = { getItem: key => saved.get(key), setItem: (key, value) => saved.set(key, value) };
  const prefs = { characterId: 'future-character', sleeping: true, muted: true };
  writePetPrefs(prefs, storage);
  assert.deepEqual(JSON.parse(saved.get('yellven_pet_prefs')), prefs);
  assert.deepEqual({ ...readPetPrefs(storage) }, prefs);
});

test('AppShell mounts the lazy pet outside route guards and keeps the stage click-through', () => {
  const app = source('App.tsx');
  assert.match(app, /const SitePet = lazyWithRetry\(\(\) => import\('\.\/components\/pet\/SitePet'\)\)/);
  const tree = ts.createSourceFile('App.tsx', app, ts.ScriptTarget.ES2020, true, ts.ScriptKind.TSX);
  const shell = tree.statements.find(node => ts.isFunctionDeclaration(node) && node.name.text === 'AppShell');
  const root = shell.body.statements.find(ts.isReturnStatement).expression.expression;
  const suspense = root.children.filter(ts.isJsxElement)
    .find(node => node.openingElement.tagName.getText() === 'Suspense');
  assert.ok(suspense.children.some(node => ts.isJsxSelfClosingElement(node) && node.tagName.getText() === 'SitePet'));
  const stage = source('components/pet/SitePet.tsx').match(/className="(site-pet-stage [^"]+)"/)[1];
  for (const utility of ['pointer-events-none', 'fixed', 'inset-0', 'z-40']) assert.ok(stage.split(' ').includes(utility));
});
