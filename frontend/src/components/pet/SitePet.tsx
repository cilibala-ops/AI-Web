import {
  type CSSProperties,
  type PointerEvent,
  useCallback,
  useEffect,
  useRef,
  useState,
} from 'react';
import { useLocation } from 'react-router-dom';
import { useTheme } from '../../lib/theme';
import './pet.css';
import { LuffyStageVfx } from './characters/LuffyStageVfx';
import { getPetCharacter, PET_CHARACTERS } from './characters/registry';
import { PetActionMenu } from './PetActionMenu';
import { PetSpeechBubble } from './PetSpeechBubble';
import {
  actionProgress,
  advancePetFormImmediate,
  clampPetPosition,
  createInitialPetState,
  DEFAULT_PET_CHARACTER_ID,
  DESKTOP_PET_SIZE,
  getPetFormMeta,
  LUFFY_CHARACTER_ID,
  LUFFY_FLAGSHIP_SKILL,
  MOBILE_PET_SIZE,
  PET_MARGIN,
  readPetPrefs,
  scheduleNextFormCheck,
  speak,
  startPetAction,
  stepPetState,
  writePetPrefs,
} from './petEngine';
import type { PetActionId, PetSkillId, PetSpeechContext, PetState, PetViewport } from './types';

function measure(): PetViewport {
  const width = document.documentElement.clientWidth;
  return {
    width,
    height: window.innerHeight,
    ...(width < 640 ? MOBILE_PET_SIZE : DESKTOP_PET_SIZE),
  };
}

interface Press {
  id: number;
  clientX: number;
  clientY: number;
  x: number;
  y: number;
}

const motionQuery = '(prefers-reduced-motion: reduce)';

export default function SitePet() {
  const { pathname } = useLocation();
  const { themeId } = useTheme();
  const [prefs, setPrefs] = useState(() => readPetPrefs());
  const [viewport, setViewport] = useState(measure);
  const { width, height, petWidth, petHeight } = viewport;
  const [hidden, setHidden] = useState(document.hidden);
  const [reduced, setReduced] = useState(() => window.matchMedia(motionQuery).matches);
  const [menu, setMenu] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  const press = useRef<Press | null>(null);
  const lastTap = useRef(-Infinity);
  const lastRouteGreeting = useRef(-Infinity);
  const previousPath = useRef(pathname);
  const character = getPetCharacter(prefs.characterId);
  const activeCharacterId = character.id ?? prefs.characterId;
  const isLuffy = activeCharacterId === LUFFY_CHARACTER_ID;
  const { Renderer } = character;

  // Simulation time only runs while visible and interactive. A background tab,
  // an open menu or a held pointer must not consume the current action.
  const clock = useRef(0);
  const scheduleLoop = useRef<(() => void) | null>(null);
  const syncClock = useRef<(() => void) | null>(null);
  const [pet, setPet] = useState(() => {
    const initial = createInitialPetState(width, petWidth, 0);
    return prefs.sleeping ? startPetAction(initial, 'sleep', width, petWidth, 0) : initial;
  });
  const current = useRef(pet);
  const update = useCallback((next: PetState) => {
    if (next === current.current) return;
    current.current = next;
    setPet(next);
    scheduleLoop.current?.();
  }, []);
  const context = useCallback(
    (action: PetActionId, overrideCharacterId?: string): PetSpeechContext => ({
      pathname,
      themeId,
      hour: new Date().getHours(),
      action,
      characterId: overrideCharacterId ?? activeCharacterId,
    }),
    [pathname, themeId, activeCharacterId]
  );
  const closeMenu = useCallback(() => setMenu(false), []);

  useEffect(() => {
    const query = window.matchMedia(motionQuery);
    const motion = () => {
      setReduced(query.matches);
      if (query.matches) {
        press.current = null;
        const { width, petWidth } = measure();
        const state = current.current;
        update(
          startPetAction(
            { ...state, y: 0, tilt: 0 },
            state.action === 'sleep' ? 'sleep' : 'idle',
            width,
            petWidth,
            clock.current
          )
        );
      }
    };
    const resize = () => {
      const next = measure();
      setViewport(next);
      const state = current.current;
      const { width, height, petWidth, petHeight } = next;
      const position = clampPetPosition(state.x, state.y, width, height, petWidth, petHeight);
      const resized = { ...state, ...position };
      if (
        (state.falling && state.action !== 'jetpack' && position.y === 0) ||
        (state.action === 'walk' &&
          (state.x !== position.x || state.targetX > width - petWidth - PET_MARGIN))
      ) {
        update(startPetAction(resized, 'idle', width, petWidth, clock.current));
      } else {
        update(resized);
      }
    };
    const visibility = () => setHidden(document.hidden);
    window.addEventListener('resize', resize);
    document.addEventListener('visibilitychange', visibility);
    query.addEventListener('change', motion);
    return () => {
      window.removeEventListener('resize', resize);
      document.removeEventListener('visibilitychange', visibility);
      query.removeEventListener('change', motion);
    };
  }, [update]);

  useEffect(() => {
    if (hidden || prefs.sleeping || reduced || (menu && !current.current.tilt)) {
      scheduleLoop.current = null;
      syncClock.current = null;
      return;
    }
    let frame = 0;
    let timer = 0;
    let rafPrev: number | null = null;
    let idleSince: number | null = null;
    let disposed = false;

    const clockRunning = () => !menu && (!press.current || current.current.isDragging);

    const needsContinuous = (s: PetState) =>
      menu
        ? s.tilt !== 0
        : s.falling ||
          s.tilt !== 0 ||
          s.action === 'walk' ||
          s.action === 'jetpack' ||
          s.action === 'skill' ||
          s.action === 'transform' ||
          s.isDragging;

    function flushIdleClock(now = performance.now()): number {
      if (idleSince === null) return 0;
      let elapsed = 0;
      if (clockRunning()) {
        elapsed = Math.max(0, now - idleSince);
        clock.current += elapsed;
      }
      idleSince = clockRunning() ? now : null;
      return elapsed;
    }

    function clearHandles() {
      if (frame) {
        cancelAnimationFrame(frame);
        frame = 0;
      }
      rafPrev = null;
      if (timer) {
        window.clearTimeout(timer);
        timer = 0;
      }
    }

    function tick(time: number) {
      frame = 0;
      if (disposed) return;
      const prev = rafPrev ?? time;
      const dt = Math.max(0, Math.min(100, time - prev));
      rafPrev = time;
      if (!press.current || current.current.isDragging) {
        // A menu freezes action time, but a residual bank can still settle.
        if (!menu) clock.current += dt;
        const state = current.current;
        if (
          state.falling ||
          state.tilt !== 0 ||
          state.action === 'walk' ||
          state.action === 'jetpack' ||
          state.action === 'skill' ||
          state.action === 'transform' ||
          clock.current >= state.actionEndsAt ||
          (state.speech && clock.current >= state.speechEndsAt)
        ) {
          current.current = stepPetState(
            state,
            dt,
            clock.current,
            viewport,
            context(state.action),
            prefs.muted
          );
          setPet(current.current);
        }
      }
      if (needsContinuous(current.current)) {
        frame = requestAnimationFrame(tick);
      } else {
        rafPrev = null;
        schedule();
      }
    }

    function onTimerWake() {
      timer = 0;
      if (disposed) return;
      const elapsed = flushIdleClock(performance.now());
      if (!press.current || current.current.isDragging) {
        const state = current.current;
        if (
          clock.current >= state.actionEndsAt ||
          (state.speech && clock.current >= state.speechEndsAt)
        ) {
          current.current = stepPetState(
            state,
            Math.min(100, elapsed || 16),
            clock.current,
            viewport,
            context(state.action),
            prefs.muted
          );
          setPet(current.current);
        }
      }
      schedule();
    }

    function schedule() {
      if (disposed) return;
      const state = current.current;
      if (needsContinuous(state)) {
        flushIdleClock(performance.now());
        idleSince = null;
        if (timer) {
          window.clearTimeout(timer);
          timer = 0;
        }
        if (!frame) {
          rafPrev = performance.now();
          frame = requestAnimationFrame(tick);
        }
        return;
      }

      if (frame) {
        cancelAnimationFrame(frame);
        frame = 0;
      }
      rafPrev = null;
      if (timer) {
        window.clearTimeout(timer);
        timer = 0;
      }
      flushIdleClock(performance.now());
      if (!clockRunning()) {
        idleSince = null;
        return;
      }

      idleSince ??= performance.now();
      const speechEnds = state.speech ? state.speechEndsAt : Infinity;
      const nextDeadline = Math.min(state.actionEndsAt, speechEnds);
      if (!Number.isFinite(nextDeadline)) return;
      const waitMs = Math.max(0, Math.ceil(nextDeadline - clock.current));
      timer = window.setTimeout(onTimerWake, waitMs);
    }

    syncClock.current = () => {
      flushIdleClock(performance.now());
    };
    scheduleLoop.current = schedule;
    schedule();

    return () => {
      disposed = true;
      flushIdleClock(performance.now());
      idleSince = null;
      scheduleLoop.current = null;
      syncClock.current = null;
      clearHandles();
    };
  }, [context, hidden, menu, prefs, reduced, viewport]);

  useEffect(() => {
    if (!reduced || prefs.sleeping || (!pet.speech && pet.action === 'idle')) return;
    const timer = window.setTimeout(() => {
      const idle = startPetAction(current.current, 'idle', width, petWidth, clock.current);
      update({ ...idle, speech: null, speechEndsAt: 0 });
    }, 3200);
    return () => window.clearTimeout(timer);
  }, [
    pet.action,
    pet.actionStartedAt,
    pet.speech,
    prefs.sleeping,
    reduced,
    width,
    petWidth,
    update,
  ]);

  useEffect(() => {
    if (previousPath.current === pathname) return;
    previousPath.current = pathname;
    closeMenu();
    const now = performance.now();
    if (prefs.sleeping || prefs.muted || press.current || hidden) return;
    if (now - lastRouteGreeting.current < 12000) {
      update({ ...current.current, speech: null });
      return;
    }
    lastRouteGreeting.current = now;
    syncClock.current?.();
    update(
      speak(current.current, context(current.current.action), clock.current, Math.random, 'route')
    );
  }, [pathname, prefs, context, closeMenu, hidden, update]);

  function save(change: Partial<typeof prefs>) {
    const next = { ...prefs, ...change };
    setPrefs(next);
    writePetPrefs(next);
  }

  function perform(
    action: PetActionId,
    cue?: 'action' | 'wake' | 'transform' | 'switch',
    options: { skillId?: PetSkillId; characterId?: string } = {}
  ) {
    syncClock.current?.();
    closeMenu();
    const targetCharacterId = options.characterId ?? activeCharacterId;
    if (action === 'sleep' || cue === 'wake') save({ sleeping: action === 'sleep' });
    // Wake from the upright dock pose, even when sleep interrupted a spin.
    const state = cue === 'wake' ? { ...current.current, tilt: 0 } : current.current;
    if (action === 'transform') {
      if (reduced) {
        const evolved = advancePetFormImmediate(state, clock.current);
        const settled =
          evolved.action === 'sleep' || evolved.action === 'skill'
            ? startPetAction(
                { ...evolved, y: 0, tilt: 0 },
                'idle',
                width,
                petWidth,
                clock.current,
                Math.random,
                { viewport, characterId: targetCharacterId }
              )
            : evolved;
        update(
          prefs.muted
            ? settled
            : speak(
                settled,
                context('transform', targetCharacterId),
                clock.current,
                Math.random,
                'transform'
              )
        );
        return;
      }
      const next = startPetAction(state, 'transform', width, petWidth, clock.current, Math.random, {
        viewport,
        characterId: targetCharacterId,
      });
      update(next);
      return;
    }
    if (action === 'skill' && reduced) {
      const staticSkill = startPetAction(
        { ...state, y: 0, tilt: 0 },
        'skill',
        width,
        petWidth,
        clock.current,
        Math.random,
        { viewport, skillId: options.skillId, characterId: targetCharacterId }
      );
      update(
        prefs.muted
          ? staticSkill
          : speak(
              staticSkill,
              context('skill', targetCharacterId),
              clock.current,
              Math.random,
              'action'
            )
      );
      return;
    }
    const next = startPetAction(state, action, width, petWidth, clock.current, Math.random, {
      viewport,
      skillId: options.skillId,
      characterId: targetCharacterId,
    });
    update(
      prefs.muted || action === 'sleep'
        ? next
        : speak(next, context(action, targetCharacterId), clock.current, Math.random, cue)
    );
  }

  function switchCharacter(nextCharacterId: string) {
    const target = getPetCharacter(nextCharacterId);
    const resolvedId = target.id ?? nextCharacterId;
    if (resolvedId === activeCharacterId && !prefs.sleeping) {
      closeMenu();
      return;
    }
    syncClock.current?.();
    closeMenu();
    save({ characterId: resolvedId, sleeping: false });
    const baseState: PetState = {
      ...current.current,
      y: reduced ? 0 : current.current.y,
      form: 1,
      formChangedAt: clock.current,
      nextFormCheckAt: scheduleNextFormCheck(1, clock.current),
      transformFrom: undefined,
      transformTo: undefined,
      transformSpoke: undefined,
      skillId: undefined,
      lastSkillId: undefined,
      tilt: 0,
    };
    // Luffy enters straight into his animated anime idle loop (never Astro-Bot's robot wave).
    const nextAction: PetActionId = reduced || resolvedId === LUFFY_CHARACTER_ID ? 'idle' : 'wave';
    const next = startPetAction(
      baseState,
      nextAction,
      width,
      petWidth,
      clock.current,
      Math.random,
      {
        viewport,
        characterId: resolvedId,
      }
    );
    update(
      prefs.muted
        ? next
        : speak(next, context(nextAction, resolvedId), clock.current, Math.random, 'switch')
    );
  }

  useEffect(() => {
    function command(event: Event) {
      const detail = (event as CustomEvent).detail;
      const name = typeof detail === 'string' ? detail : detail?.action;
      if (name === 'luffy') {
        switchCharacter(LUFFY_CHARACTER_ID);
        return;
      }
      if (name === 'astro' || name === 'bot' || name === 'astro-bot') {
        switchCharacter(DEFAULT_PET_CHARACTER_ID);
        return;
      }
      if (name === 'switch') {
        switchCharacter(
          activeCharacterId === LUFFY_CHARACTER_ID ? DEFAULT_PET_CHARACTER_ID : LUFFY_CHARACTER_ID
        );
        return;
      }
      if (name === 'skill') {
        perform('skill', prefs.sleeping ? 'wake' : 'action');
        return;
      }
      const action = name === 'fly' ? 'jetpack' : name === 'evolve' ? 'transform' : name;
      if (action === 'wake') {
        perform(isLuffy ? 'idle' : 'wave', 'wake');
      } else if (action === 'sleep') {
        perform('sleep');
      } else if (action === 'transform') {
        perform('transform', prefs.sleeping ? 'wake' : 'transform');
      } else if (action === 'jetpack' || action === 'wave') {
        if (isLuffy) {
          perform('skill', prefs.sleeping ? 'wake' : 'action', {
            skillId: action === 'jetpack' ? LUFFY_FLAGSHIP_SKILL[current.current.form] : undefined,
          });
        } else {
          perform(action, prefs.sleeping ? 'wake' : 'action');
        }
      } else if (action === 'walk') {
        perform('walk', prefs.sleeping ? 'wake' : 'action');
      }
    }
    window.addEventListener('observatory:pet-command', command);
    return () => window.removeEventListener('observatory:pet-command', command);
  }, [prefs, viewport, context, reduced, activeCharacterId]);

  function pointerDown(event: PointerEvent<HTMLButtonElement>) {
    if (!event.isPrimary || event.button !== 0 || (event.pointerType === 'mouse' && event.ctrlKey))
      return;
    syncClock.current?.();
    event.currentTarget.setPointerCapture(event.pointerId);
    const { x, y } = current.current;
    press.current = { id: event.pointerId, clientX: event.clientX, clientY: event.clientY, x, y };
    scheduleLoop.current?.();
  }

  function pointerMove(event: PointerEvent<HTMLButtonElement>) {
    const start = press.current;
    if (reduced || !start || start.id !== event.pointerId || !(event.buttons & 1)) return;
    const dx = event.clientX - start.clientX;
    const dy = event.clientY - start.clientY;
    if (!current.current.isDragging) {
      if (Math.hypot(dx, dy) < 6) return;
      perform('dragged');
    }
    const position = clampPetPosition(
      start.x + dx,
      start.y - dy,
      width,
      height,
      petWidth,
      petHeight
    );
    const direction =
      position.x === current.current.x
        ? current.current.direction
        : position.x < current.current.x
          ? 'left'
          : 'right';
    update({ ...current.current, ...position, direction });
  }

  function pointerEnd(event: PointerEvent<HTMLButtonElement>) {
    if (press.current?.id !== event.pointerId) return;
    press.current = null;
    if (current.current.isDragging) {
      lastTap.current = -Infinity;
      update(
        startPetAction(current.current, 'idle', width, petWidth, clock.current, Math.random, {
          release: true,
        })
      );
    } else if (event.type === 'pointerup' && event.button === 0) {
      if (current.current.action === 'transform') {
        scheduleLoop.current?.();
        return;
      }
      // Pointer timestamps work for touch browsers that do not dispatch dblclick.
      const doubleTap = event.timeStamp - lastTap.current <= 350;
      lastTap.current = doubleTap ? -Infinity : event.timeStamp;
      if (isLuffy) {
        perform('skill', 'action', {
          skillId: doubleTap ? LUFFY_FLAGSHIP_SKILL[current.current.form] : undefined,
        });
      } else {
        perform(doubleTap ? 'jetpack' : 'wave');
      }
    } else {
      scheduleLoop.current?.();
    }
  }

  const walkDistance = pet.action === 'walk' ? Math.abs(pet.x - pet.startX) : 0;
  const activeProgress =
    pet.action === 'skill' && reduced
      ? 0.55
      : pet.action === 'jetpack' || pet.action === 'transform' || pet.action === 'skill'
        ? actionProgress(pet, clock.current)
        : 0;
  const bodyStyle: CSSProperties & { '--site-pet-distance'?: number } = {
    width: petWidth,
    height: petHeight,
    transform: `translate3d(${pet.x}px, ${-pet.y}px, 0)`,
  };
  // Scrub a paused gait by distance so the planted boot tracks the ground
  // during acceleration, braking and menu pauses.
  if (pet.action === 'walk' && !isLuffy) {
    bodyStyle['--site-pet-distance'] = walkDistance / petWidth;
  }

  return (
    <div className="site-pet-stage pointer-events-none fixed inset-0 z-40 select-none">
      {prefs.sleeping ? (
        <button
          type="button"
          title={`唤醒 ${character.name}`}
          aria-label={`唤醒 ${character.name}`}
          className={`site-pet-glass pointer-events-auto absolute bottom-3 flex cursor-pointer items-center rounded-full border border-line-strong bg-surface px-3 py-1 shadow-md ${pathname.startsWith('/admin') ? 'left-4' : 'right-4'}`}
          onClick={() => perform(isLuffy ? 'idle' : 'wave', 'wake')}
        >
          <span className="block h-8 w-7">
            <Renderer
              action="sleep"
              direction="right"
              form={pet.form}
              y={0}
              petHeight={32}
              progress={0}
              distance={0}
              thrusterActive={false}
              flameIntensity="none"
              tilt={0}
            />
          </span>
        </button>
      ) : (
        <>
          <button
            ref={trigger}
            type="button"
            aria-expanded={menu}
            data-character={activeCharacterId}
            className="site-pet-body pointer-events-auto absolute bottom-0 left-0 touch-none rounded-full cursor-grab active:cursor-grabbing"
            style={bodyStyle}
            aria-label={
              isLuffy
                ? `${character.name}（${getPetFormMeta(activeCharacterId, pet.form).name}）单击施展招牌招式，双击释放必杀技，右键切换形态与动作`
                : `${character.name}（${getPetFormMeta(activeCharacterId, pet.form).name}）单击打招呼，双击起飞，右键切换形象与招式`
            }
            onPointerDown={pointerDown}
            onPointerMove={pointerMove}
            onPointerUp={pointerEnd}
            onPointerCancel={pointerEnd}
            onLostPointerCapture={pointerEnd}
            onClick={(event) => {
              if (event.detail === 0 && current.current.action !== 'transform') {
                perform(isLuffy ? 'skill' : 'wave', 'action');
              }
            }}
            onContextMenu={(event) => {
              event.preventDefault();
              const state = current.current;
              if (state.isDragging) return;
              // A touch long-press may already have started a primary press.
              press.current = null;
              lastTap.current = -Infinity;
              if (
                state.action === 'jetpack' ||
                state.action === 'transform' ||
                state.falling ||
                state.y > 0.5
              )
                return;
              if (state.action === 'walk' || state.action === 'skill') {
                update(
                  startPetAction(state, 'idle', width, petWidth, clock.current, Math.random, {
                    viewport,
                    characterId: activeCharacterId,
                  })
                );
              }
              setMenu(true);
            }}
          >
            <Renderer
              action={pet.falling && pet.action === 'walk' ? 'idle' : pet.action}
              previousAction={pet.previousAction}
              direction={pet.direction}
              form={pet.form}
              skillId={pet.skillId}
              transformFrom={pet.transformFrom}
              transformTo={pet.transformTo}
              y={pet.y}
              petHeight={petHeight}
              progress={activeProgress}
              distance={walkDistance}
              forwardSpace={
                (pet.direction === 'left' ? pet.x : width - pet.x - petWidth) + petWidth / 2
              }
              reduced={reduced}
              bounceX={pet.bounceX?.elapsed}
              bounceY={pet.bounceY?.elapsed}
              tilt={pet.tilt}
              flameIntensity={pet.flameIntensity}
              jetpackVariant={pet.jetpackVariant}
              thrusterActive={pet.thrusterActive}
            />
          </button>
          {isLuffy &&
            !reduced &&
            (pet.action === 'transform' ||
              (pet.action === 'skill' &&
                (pet.form === 3 ||
                  pet.skillId === 'luffy-eat-meat' ||
                  pet.skillId === 'luffy-g3-balloon'))) && (
              <LuffyStageVfx
                action={pet.action}
                form={pet.form}
                skillId={pet.skillId}
                transformFrom={pet.transformFrom}
                transformTo={pet.transformTo}
                direction={pet.direction}
                x={pet.x}
                y={pet.y}
                progress={activeProgress}
                viewport={viewport}
              />
            )}
          {menu ? (
            <PetActionMenu
              showTerminal={!pathname.startsWith('/admin')}
              character={character}
              characters={PET_CHARACTERS ?? [character]}
              form={pet.form}
              muted={prefs.muted}
              viewport={viewport}
              x={pet.x}
              y={pet.y}
              trigger={trigger}
              onAction={(action) =>
                perform(action, action === 'transform' ? 'transform' : 'action')
              }
              onSkill={(skillId) => perform('skill', 'action', { skillId })}
              onSelectCharacter={switchCharacter}
              onClose={closeMenu}
              onToggleMute={() => {
                save({ muted: !prefs.muted });
                update({ ...current.current, speech: null });
              }}
            />
          ) : (
            pet.speech &&
            !prefs.muted && (
              <PetSpeechBubble
                text={pet.speech}
                characterId={activeCharacterId}
                form={pet.action === 'transform' ? (pet.transformTo ?? pet.form) : pet.form}
                skillId={pet.skillId}
                x={pet.x}
                y={pet.y}
                viewport={viewport}
                onDismiss={() => update({ ...current.current, speech: null })}
              />
            )
          )}
        </>
      )}
    </div>
  );
}
