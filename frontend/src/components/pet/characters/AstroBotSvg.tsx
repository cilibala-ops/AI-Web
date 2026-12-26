import { memo, useId } from 'react';
import type { PetActionId, PetCharacterRenderProps, PetFormId } from '../types';

// Both poses plant their soles at 74 in local coordinates. The outline fills
// the last half unit between the contact plane and the edge of the viewBox.
const POSE_FLOOR = 74;
const GROUND_Y = 77.5;

const clamp = (v: number, lo = 0, hi = 1) => Math.max(lo, Math.min(hi, v));
const seg = (t: number, a: number, b: number) => clamp((t - a) / (b - a));
const smooth = (t: number) => t * t * (3 - 2 * t);
const easeOutCubic = (t: number) => 1 - (1 - t) ** 3;
const easeOutBack = (t: number) => {
  const c1 = 1.70158;
  const c3 = c1 + 1;
  return t <= 0 ? 0 : t >= 1 ? 1 : 1 + c3 * (t - 1) ** 3 + c1 * (t - 1) ** 2;
};
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const n2 = (n: number) => Number(n.toFixed(2));

function rebound(elapsed = 0) {
  const t = Math.max(0, Math.min(1, elapsed / 0.18));
  return Math.sin(2 * Math.PI * t) * (1 - t);
}

function poseEntry(action: PetActionId, previous?: PetActionId) {
  if (action === 'sleep') return 'sleep';
  if (action === previous) return;
  if (previous === 'sleep') return 'wake';
  if (action === 'dizzy') return 'plop';
  if (previous === 'dizzy') return 'stand';
  if (action === 'walk') return 'turn-in';
  if (previous === 'walk') return 'turn-out';
}

interface MechaRig {
  baseFade: number;
  antStraight: number;
  antOpacity: number;
  bootP: number;
  armP: number;
  chestP: number;
  shoulderP: number;
  headArmorP: number;
  crest2P: number;
  pack2P: number;
  eye2P: number;
  splitP: number;
  veinP: number;
  crest3P: number;
  gunP: number;
  wing1: number;
  wing2: number;
  wing3: number;
  plasmaP: number;
  coreBoost: number;
  eye3P: number;
  crouchY: number;
  shakeX: number;
  shakeY: number;
  ringP: number;
  ringStage: PetFormId;
  transforming: boolean;
}

function computeMechaRig(
  form: PetFormId,
  action: PetActionId,
  progress: number,
  from?: PetFormId,
  to?: PetFormId
): MechaRig {
  if (action !== 'transform') {
    const f2 = form >= 2 ? 1 : 0;
    const f3 = form === 3 ? 1 : 0;
    return {
      baseFade: f2 ? 0 : 1,
      antStraight: f2,
      antOpacity: f2 ? 0 : 1,
      bootP: f2,
      armP: f2,
      chestP: f2,
      shoulderP: f2,
      headArmorP: f2,
      crest2P: f2,
      pack2P: f2,
      eye2P: f2,
      splitP: f3,
      veinP: f3,
      crest3P: f3,
      gunP: f3,
      wing1: f3,
      wing2: f3,
      wing3: f3,
      plasmaP: f3,
      coreBoost: f3,
      eye3P: f3,
      crouchY: 0,
      shakeX: 0,
      shakeY: 0,
      ringP: 0,
      ringStage: form,
      transforming: false,
    };
  }

  const t = clamp(progress);
  const src = from ?? form;
  const dst = to ?? (src === 1 ? 2 : src === 2 ? 3 : 1);

  if (src === 1 && dst === 2) {
    const charge = seg(t, 0, 0.16) * (1 - seg(t, 0.18, 0.28));
    const shaking = t > 0.05 && t < 0.22;
    return {
      baseFade: 1 - smooth(seg(t, 0.42, 0.62)),
      antStraight: smooth(seg(t, 0.26, 0.46)),
      antOpacity: 1 - smooth(seg(t, 0.46, 0.56)),
      bootP: easeOutBack(seg(t, 0.18, 0.36)),
      armP: easeOutBack(seg(t, 0.24, 0.42)),
      chestP: easeOutBack(seg(t, 0.28, 0.48)),
      shoulderP: easeOutBack(seg(t, 0.36, 0.56)),
      headArmorP: easeOutBack(seg(t, 0.44, 0.66)),
      crest2P: easeOutBack(seg(t, 0.48, 0.74)),
      eye2P: smooth(seg(t, 0.54, 0.7)),
      pack2P: easeOutBack(seg(t, 0.66, 0.86)),
      splitP: 0,
      veinP: 0,
      crest3P: 0,
      gunP: 0,
      wing1: 0,
      wing2: 0,
      wing3: 0,
      plasmaP: 0,
      coreBoost: 0,
      eye3P: 0,
      crouchY: 3.2 * smooth(charge),
      shakeX: shaking ? Math.sin(t * 170) * 1.1 : 0,
      shakeY: shaking ? Math.cos(t * 140) * 0.6 : 0,
      ringP: seg(t, 0.72, 0.96),
      ringStage: 2,
      transforming: true,
    };
  }

  if (src === 2 && dst === 3) {
    const charge = seg(t, 0, 0.14) * (1 - seg(t, 0.15, 0.24));
    const shaking = t > 0.04 && t < 0.28;
    return {
      baseFade: 0,
      antStraight: 1,
      antOpacity: 0,
      bootP: 1,
      armP: 1,
      chestP: 1,
      shoulderP: 1,
      headArmorP: 1,
      crest2P: 1,
      pack2P: 1,
      eye2P: 1,
      coreBoost: easeOutBack(seg(t, 0.14, 0.42)),
      splitP: easeOutBack(seg(t, 0.24, 0.48)),
      veinP: smooth(seg(t, 0.28, 0.54)),
      crest3P: easeOutBack(seg(t, 0.3, 0.56)),
      eye3P: smooth(seg(t, 0.36, 0.54)),
      gunP: easeOutBack(seg(t, 0.44, 0.66)),
      wing1: easeOutBack(seg(t, 0.48, 0.7)),
      wing2: easeOutBack(seg(t, 0.55, 0.76)),
      wing3: easeOutBack(seg(t, 0.61, 0.82)),
      plasmaP: smooth(seg(t, 0.72, 0.9)),
      crouchY: 3.6 * smooth(charge),
      shakeX: shaking ? Math.sin(t * 200) * 1.3 : 0,
      shakeY: shaking ? Math.cos(t * 160) * 0.7 : 0,
      ringP: seg(t, 0.7, 0.96),
      ringStage: 3,
      transforming: true,
    };
  }

  // 3 -> 1 reverse mechanical folding & armor retraction
  return {
    baseFade: smooth(seg(t, 0.58, 0.78)),
    antOpacity: smooth(seg(t, 0.66, 0.78)),
    antStraight: 1 - smooth(seg(t, 0.74, 0.94)),
    plasmaP: 1 - smooth(seg(t, 0, 0.16)),
    wing3: 1 - easeOutCubic(seg(t, 0.1, 0.28)),
    wing2: 1 - easeOutCubic(seg(t, 0.14, 0.32)),
    wing1: 1 - easeOutCubic(seg(t, 0.18, 0.36)),
    gunP: 1 - easeOutCubic(seg(t, 0.22, 0.4)),
    veinP: 1 - smooth(seg(t, 0.26, 0.46)),
    crest3P: 1 - easeOutCubic(seg(t, 0.3, 0.5)),
    splitP: 1 - smooth(seg(t, 0.32, 0.52)),
    coreBoost: 1 - smooth(seg(t, 0.34, 0.54)),
    eye3P: 1 - smooth(seg(t, 0.36, 0.52)),
    pack2P: 1 - easeOutCubic(seg(t, 0.46, 0.64)),
    crest2P: 1 - easeOutCubic(seg(t, 0.5, 0.7)),
    eye2P: 1 - smooth(seg(t, 0.54, 0.72)),
    headArmorP: 1 - easeOutCubic(seg(t, 0.54, 0.76)),
    shoulderP: 1 - easeOutCubic(seg(t, 0.58, 0.78)),
    chestP: 1 - easeOutCubic(seg(t, 0.62, 0.82)),
    armP: 1 - easeOutCubic(seg(t, 0.66, 0.84)),
    bootP: 1 - easeOutCubic(seg(t, 0.7, 0.88)),
    crouchY: 0,
    shakeX: 0,
    shakeY: 0,
    ringP: seg(t, 0.42, 0.66),
    ringStage: 1,
    transforming: true,
  };
}

export const AstroBotSvg = memo(function AstroBotSvg({
  action,
  previousAction,
  direction,
  form = 1,
  transformFrom,
  transformTo,
  y,
  petHeight,
  progress,
  thrusterActive,
  jetpackVariant,
  tilt = 0,
  bounceX,
  bounceY,
  flameIntensity = thrusterActive ? 'normal' : 'none',
}: PetCharacterRenderProps) {
  const id = useId();
  const paint = (name: string) => `url(#${id}-${name})`;
  const altitude = (y * 78) / petHeight;
  const burning = flameIntensity !== 'none';
  const shadow = 1 / (1 + y / 130);
  const squashX = rebound(bounceX);
  const squashY = rebound(bounceY);
  const scaleX = 1 - 0.19 * squashX + 0.11 * squashY;
  const scaleY = 1 - 0.19 * squashY + 0.11 * squashX;
  const isMecha = form >= 2 || action === 'transform';
  const transformAttr =
    action === 'transform' && transformFrom && transformTo
      ? `${transformFrom}-${transformTo}`
      : undefined;
  const flamePaint =
    form === 3 ? paint('mecha-fire') : form === 2 ? paint('mecha-gold-fire') : paint('fire');

  return (
    <svg
      viewBox="0 0 68 78"
      aria-hidden="true"
      className="site-pet-robot pointer-events-none h-full w-full overflow-visible"
      data-form={form}
      data-transform={transformAttr}
      data-flame={flameIntensity}
      data-variant={jetpackVariant}
      data-action={action}
      data-direction={direction}
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <defs>
        <linearGradient id={id + '-shell'} x2=".25" y2="1">
          <stop stopColor="white" />
          <stop offset=".34" stopColor="#edf6ff" />
          <stop offset=".7" stopColor="var(--site-pet-alloy)" />
          <stop offset=".94" stopColor="#8294b2" />
          <stop offset="1" stopColor="#d1e7ff" />
        </linearGradient>
        <linearGradient id={id + '-visor'} x2=".35" y2="1">
          <stop stopColor="#435878" />
          <stop offset=".46" stopColor="#111d35" />
          <stop offset=".82" stopColor="#050b1b" />
          <stop offset="1" stopColor="#213855" />
        </linearGradient>
        <linearGradient id={id + '-shine'} x2=".8" y2=".6">
          <stop stopColor="white" stopOpacity=".58" />
          <stop offset="1" stopColor="white" stopOpacity="0" />
        </linearGradient>
        <radialGradient id={id + '-halo'}>
          <stop stopColor="var(--accent)" stopOpacity=".94" />
          <stop offset="1" stopColor="var(--accent)" stopOpacity="0" />
        </radialGradient>
        <radialGradient id={id + '-mecha-halo'}>
          <stop stopColor="var(--pet-mecha-cyan, #44faff)" stopOpacity=".9" />
          <stop offset="1" stopColor="var(--pet-mecha-cyan, #44faff)" stopOpacity="0" />
        </radialGradient>
        <linearGradient id={id + '-fire'} x2="0" y2="1">
          <stop stopColor="#fff5a0" />
          <stop offset=".45" stopColor="#ffb535" />
          <stop offset="1" stopColor="#ff6521" stopOpacity=".1" />
        </linearGradient>
        <linearGradient id={id + '-mecha-gold-fire'} x2="0" y2="1">
          <stop stopColor="#fff9c4" />
          <stop offset=".42" stopColor="#ffcb42" />
          <stop offset="1" stopColor="#29d8ff" stopOpacity=".18" />
        </linearGradient>
        <linearGradient id={id + '-mecha-fire'} x2="0" y2="1">
          <stop stopColor="#ffffff" />
          <stop offset=".38" stopColor="#7cfaff" />
          <stop offset="1" stopColor="#1d8cff" stopOpacity=".15" />
        </linearGradient>
        <linearGradient id={id + '-ice'} x2="0" y2="1">
          <stop stopColor="white" />
          <stop offset=".5" stopColor="#9afaff" />
          <stop offset="1" stopColor="#06bfff" />
        </linearGradient>
      </defs>

      <g transform={`translate(34 ${GROUND_Y + altitude}) scale(${shadow})`} opacity={shadow}>
        <ellipse rx="26" ry="3.4" fill="#020817" opacity=".24" />
        <ellipse rx="18" ry="2" fill="#020817" opacity=".44" />
        <ellipse
          rx={form === 3 ? 34 : 30}
          ry={form === 3 ? 5.6 : 5}
          fill={isMecha ? paint('mecha-halo') : paint('halo')}
          opacity={burning ? 0.9 : form === 3 ? 0.45 : form === 2 ? 0.34 : 0.22}
        />
        {/* Exhaust spreads along the ground while the downward jets are below the viewport. */}
        {burning &&
          altitude < 20 &&
          [-1, 1].map((side) => (
            <g
              key={side}
              transform={`scale(${side} -1) translate(10 0)`}
              opacity={1 - altitude / 20}
            >
              <g className="site-pet-flame">
                <path d="M0 0Q6 8 14 6L11 4Q19 5 23 0Z" fill={flamePaint} />
                <path d="M0 0Q6 5 17 0Z" fill={paint('ice')} />
              </g>
            </g>
          ))}
      </g>

      <g
        className="site-pet-chassis"
        stroke={isMecha ? 'var(--pet-mecha-outline, #1b2538)' : '#293953'}
        strokeWidth="1.25"
        style={squashX || squashY ? { transform: `scale(${scaleX}, ${scaleY})` } : undefined}
      >
        <g className="site-pet-pose" data-entry={poseEntry(action, previousAction)}>
          <g transform={`rotate(${tilt} 34 42) translate(0 ${GROUND_Y - POSE_FLOOR})`}>
            {action === 'walk' ? (
              <g transform={direction === 'left' ? 'translate(68 0) scale(-1 1)' : undefined}>
                {form >= 2 ? (
                  <MechaWalkingPose paint={paint} form={form} />
                ) : (
                  <WalkingPose paint={paint} />
                )}
              </g>
            ) : action === 'dizzy' ? (
              form >= 2 ? (
                <MechaDizzyPose paint={paint} form={form} />
              ) : (
                <DizzyPose paint={paint} />
              )
            ) : isMecha ? (
              <MechaFrontPose
                action={action}
                form={form}
                transformFrom={transformFrom}
                transformTo={transformTo}
                progress={progress}
                jetpackVariant={jetpackVariant}
                flameIntensity={flameIntensity}
                petHeight={petHeight}
                paint={paint}
              />
            ) : (
              <FrontPose
                action={action}
                progress={progress}
                jetpackVariant={jetpackVariant}
                flameIntensity={flameIntensity}
                paint={paint}
              />
            )}
          </g>
        </g>
      </g>
      {action === 'sleep' && (
        <text
          x="45"
          y="12"
          className="site-pet-zzz"
          fontSize="11"
          fontWeight="bold"
          fill="var(--ink)"
        >
          Zzz
        </text>
      )}
    </svg>
  );
});

type Paint = (name: string) => string;

function Antenna({ paint, energized = false }: { paint: Paint; energized?: boolean }) {
  return (
    <>
      <path d="M31 14L27 5" strokeWidth="3" />
      <circle
        cx="27"
        cy="5"
        r="8"
        fill={paint('halo')}
        stroke="none"
        className={energized ? 'site-pet-pulse site-pet-fast' : 'site-pet-pulse'}
      />
      <circle cx="27" cy="5" r="3.2" fill="var(--accent)" />
      <circle cx="26" cy="4" r="1.15" fill="white" stroke="none" />
    </>
  );
}

type FrontPoseProps = Pick<
  PetCharacterRenderProps,
  'action' | 'progress' | 'flameIntensity' | 'jetpackVariant'
> & { paint: Paint };

function FrontPose({ action, progress, flameIntensity, jetpackVariant, paint }: FrontPoseProps) {
  const launch = jetpackVariant === 'overdrive' ? 0.1 : jetpackVariant === 'misfire' ? 0.16 : 0.15;
  const crouch =
    action === 'jetpack'
      ? Math.max(0, Math.min(1, progress / (launch * 0.7), (launch + 0.04 - progress) / 0.04))
      : 0;
  const misfire = jetpackVariant === 'misfire' && progress >= 0.32;

  return (
    <>
      {[25, 43].map((x, i) => (
        <g key={x} transform={`translate(${x} ${POSE_FLOOR - 12})`}>
          {jetpackVariant === 'misfire' && progress >= 0.16 && progress < 0.74 && (
            <g
              transform={`scale(${i ? 1 : -1} 1)`}
              fill="#b8c5da"
              stroke="#71829c"
              strokeWidth=".5"
            >
              {[0, 1, 2].map((n) => (
                <circle
                  key={n}
                  className="site-pet-smoke"
                  cx="5"
                  cy="10"
                  r={2 + n * 0.5}
                  style={{ animationDelay: `${n * 0.12 + i * 0.06}s` }}
                />
              ))}
            </g>
          )}
          <g className={`site-pet-boot site-pet-side-${i}`}>
            {flameIntensity !== 'none' && (
              <BootFlames paint={paint} flameIntensity={flameIntensity} fireFill={paint('fire')} />
            )}
            <rect x="-4" y="-3" width="8" height="11" rx="3" fill="#354361" />
            <rect x="-6" y="8" width="12" height="4" rx="2" fill="#102440" />
            <path d="M-7 8Q-7 2 -3 2H3Q7 2 7 8V10H-7Z" fill={paint('shell')} />
            <path d="M-3 10H3" stroke="var(--accent)" strokeWidth="1.6" />
          </g>
        </g>
      ))}

      <g transform={`translate(0 ${crouch * 5})`}>
        <g className="site-pet-torso">
          {[20, 48].map((x, i) => (
            <g key={x} transform={`translate(${x} 50) scale(${i ? -1 : 1} 1)`}>
              <g className={`site-pet-arm site-pet-side-${i}`}>
                <circle r="4.5" fill="#33445f" />
                <path d="M-2 0L-7 9" stroke="#172641" strokeWidth="7" />
                <rect
                  x="-5"
                  y="1"
                  width="10"
                  height="13"
                  rx="5"
                  transform="rotate(34)"
                  fill={paint('shell')}
                />
                <path d="M-9 5L-3 9" stroke="var(--accent)" strokeWidth="2" />
                <circle cx="-8" cy="12" r="4" fill={paint('visor')} />
                <path d="M-10 11L-9 10" stroke="#bccfe6" />
              </g>
            </g>
          ))}
          <path d="M19 48Q34 42 49 48L46 59Q44 64 34 64T22 59Z" fill={paint('shell')} />
          <path d="M24 48Q34 55 44 48" stroke="#687f9f" fill="none" />
          <circle cx="34" cy="55.5" r="5.4" fill={paint('visor')} />
          <path
            d="M34 52L35 54.5L38 55.5L35 56.5L34 59L33 56.5L30 55.5L33 54.5Z"
            fill="var(--accent)"
            stroke="none"
          />
          <path d="M25 56L26 58M42 58L43 56" stroke="#6e819f" />

          <Helmet
            paint={paint}
            action={action}
            panic={jetpackVariant === 'overdrive'}
            embarrassed={misfire}
          />
        </g>
      </g>
    </>
  );
}

function BootFlames({
  paint,
  flameIntensity,
  fireFill,
}: {
  paint: Paint;
  flameIntensity: PetCharacterRenderProps['flameIntensity'];
  fireFill: string;
}) {
  return (
    <g transform="translate(0 11)" stroke="none">
      <g className="site-pet-flame">
        <path d="M-6 0Q-8 9 0 24Q8 9 6 0Z" fill={fireFill} />
        <path d="M-4.5 0Q-5 7 0 16Q5 7 4.5 0Z" fill={paint('ice')} />
        <path d="M-2.5 0L0 9L2.5 0Z" fill="white" />
      </g>
      {flameIntensity !== 'sputter' && (
        <>
          <circle className="site-pet-spark" cx="-4" cy="6" r="1" fill="#ffcf63" />
          <circle className="site-pet-spark" cx="4" cy="10" r=".85" fill="#b2fcff" />
        </>
      )}
      {flameIntensity === 'overdrive' &&
        [-8, 0, 8].map((sx, n) => (
          <path
            key={sx}
            className="site-pet-spark"
            d={`M${sx} 12v5`}
            stroke={n === 1 ? '#fff' : '#ffbe48'}
            strokeWidth="1.6"
            style={{ animationDelay: `${-n * 0.09}s` }}
          />
        ))}
    </g>
  );
}

/* ============================================================================
 * Proposal A: 星蓝裂甲高达线 — Articulated Front & Continuous Transform Pose
 * ============================================================================ */

type MechaFrontPoseProps = Pick<
  PetCharacterRenderProps,
  'action' | 'progress' | 'flameIntensity' | 'jetpackVariant' | 'petHeight'
> & {
  form: PetFormId;
  transformFrom?: PetFormId;
  transformTo?: PetFormId;
  paint: Paint;
};

function MechaBackGearHalf({
  rig,
  paint,
  compactSleep,
}: {
  rig: MechaRig;
  paint: Paint;
  compactSleep: boolean;
}) {
  if (compactSleep) return null;
  const packOp = clamp(rig.pack2P) * (1 - smooth(rig.gunP) * 0.78);
  const plasmaSc = lerp(0.15, 1, rig.plasmaP);
  const w1Rot = lerp(66, 0, rig.wing1);
  const w1Sc = lerp(0.2, 1, clamp(rig.wing1));
  const w2Rot = lerp(52, 0, rig.wing2);
  const w2Sc = lerp(0.2, 1, clamp(rig.wing2));
  const w3Rot = lerp(-44, 0, rig.wing3);
  const w3Sc = lerp(0.2, 1, clamp(rig.wing3));
  const gunRot = lerp(62, 0, rig.gunP);
  const gunSc = lerp(0.35, 1, clamp(rig.gunP));

  return (
    <g fill={paint('shell')}>
      {/* Form 2 compact thruster pod */}
      {packOp > 0.02 && (
        <g
          opacity={n2(packOp)}
          transform={`translate(${n2(lerp(10, 0, rig.pack2P))} ${n2(lerp(18, 0, rig.pack2P))})`}
        >
          <path fill="var(--pet-mecha-blue, #2655a0)" d="M16 53L4 52L-1 30L5 32Z" />
          <path stroke="var(--pet-mecha-cyan, #44faff)" strokeWidth="2" d="M3 35L6 46" />
        </g>
      )}

      {/* Form 3 six-blade mechanical wing-binders + Wings of Light */}
      <g className={rig.transforming ? undefined : 'site-pet-mecha-wing-group'}>
        {rig.plasmaP > 0.02 && (
          <g
            opacity={n2(rig.plasmaP * 0.9)}
            transform={`translate(14 48) scale(${n2(plasmaSc)}) translate(-14 -48)`}
          >
            <path
              className="site-pet-mecha-plasma"
              stroke="none"
              fill="var(--pet-mecha-plasma, #19e5ff)"
              d="M10 50L-19 -25L18 42L-32 3L6 48L-32 66L-17 50Z"
            />
          </g>
        )}
        {rig.wing1 > 0.02 && (
          <g
            className="site-pet-mecha-wing"
            opacity={n2(clamp(rig.wing1 * 1.6))}
            transform={`translate(15 48) rotate(${n2(w1Rot)}) scale(${n2(w1Sc)}) translate(-15 -48)`}
          >
            <path fill="var(--pet-mecha-blue-deep, #21478b)" d="M17 51L-12 17L-16 -20L6 6Z" />
            <path d="M11 38L-9 11L-15 -18L1 6L0 12Z" />
            {rig.veinP > 0.04 && (
              <path
                className="site-pet-mecha-vein"
                stroke="var(--pet-mecha-cyan, #44faff)"
                fill="none"
                opacity={n2(rig.veinP)}
                d="M6 39L-10 17L-12 7"
              />
            )}
          </g>
        )}
        {rig.wing2 > 0.02 && (
          <g
            className="site-pet-mecha-wing"
            opacity={n2(clamp(rig.wing2 * 1.6))}
            transform={`translate(14 49) rotate(${n2(w2Rot)}) scale(${n2(w2Sc)}) translate(-14 -49)`}
          >
            <path fill="var(--pet-mecha-blue-deep, #21478b)" d="M15 54L-24 32L-30 10L4 31Z" />
            <path d="M2 43L-22 29L-29 12L-12 29L-7 28Z" />
            {rig.veinP > 0.04 && (
              <path
                className="site-pet-mecha-vein"
                stroke="var(--pet-mecha-cyan, #44faff)"
                fill="none"
                opacity={n2(rig.veinP)}
                d="M-4 42L-22 32"
              />
            )}
          </g>
        )}
        {rig.wing3 > 0.02 && (
          <g
            className="site-pet-mecha-wing"
            opacity={n2(clamp(rig.wing3 * 1.6))}
            transform={`translate(14 50) rotate(${n2(w3Rot)}) scale(${n2(w3Sc)}) translate(-14 -50)`}
          >
            <path fill="var(--pet-mecha-blue-deep, #21478b)" d="M17 49L-20 64L-28 55L-10 42Z" />
            <path d="M4 49L-20 61L-26 55L-10 51Z" />
            {rig.veinP > 0.04 && (
              <path
                className="site-pet-mecha-vein"
                stroke="var(--pet-mecha-cyan, #44faff)"
                fill="none"
                opacity={n2(rig.veinP)}
                d="M-11 45L-23 53"
              />
            )}
          </g>
        )}
      </g>

      {/* Form 3 twin shoulder railguns */}
      {rig.gunP > 0.02 && (
        <g
          className="site-pet-mecha-railgun"
          opacity={n2(clamp(rig.gunP * 1.6))}
          transform={`translate(8 49) rotate(${n2(gunRot)}) scale(${n2(gunSc)}) translate(-8 -49)`}
        >
          <path fill={paint('visor')} d="M10 51L-6 20L-12 21L-10 31L4 52Z" />
          <path d="M-12 22L-6 19L-3 25L-10 28Z M-6 41L-2 40L1 46L-3 47Z" />
          <path stroke="var(--pet-mecha-cyan, #44faff)" strokeWidth="2" d="M-7 29L2 45" />
        </g>
      )}
    </g>
  );
}

function MechaFrontPose({
  action,
  form,
  transformFrom,
  transformTo,
  progress,
  flameIntensity,
  jetpackVariant,
  petHeight,
  paint,
}: MechaFrontPoseProps) {
  const rig = computeMechaRig(form, action, progress, transformFrom, transformTo);
  const compactSleep = action === 'sleep' && petHeight <= 40;
  const launch = jetpackVariant === 'overdrive' ? 0.1 : jetpackVariant === 'misfire' ? 0.16 : 0.15;
  const jetCrouch =
    action === 'jetpack'
      ? Math.max(0, Math.min(1, progress / (launch * 0.7), (launch + 0.04 - progress) / 0.04)) * 5
      : 0;
  const misfire = jetpackVariant === 'misfire' && progress >= 0.32;
  const fireFill =
    form === 3 ? paint('mecha-fire') : form === 2 ? paint('mecha-gold-fire') : paint('fire');

  const bootTx = lerp(-7, 0, rig.bootP);
  const bootTy = lerp(4, 0, rig.bootP);
  const armTx = lerp(-8, 0, rig.armP);
  const shRot = lerp(-54, 0, rig.shoulderP);
  const shSplitX = lerp(0, -1.8, rig.splitP);
  const shSplitY = lerp(0, -2.2, rig.splitP);
  const chestTx = lerp(-10, 0, rig.chestP) + lerp(0, -1.6, rig.splitP);
  const coreR = lerp(5.4, 5.6, clamp(rig.chestP)) + lerp(0, 1.4, clamp(rig.coreBoost));
  const starScale = lerp(0.95, 1.05, clamp(rig.chestP)) + lerp(0, 0.42, clamp(rig.coreBoost));

  return (
    <g transform={`translate(${n2(rig.shakeX)} ${n2(rig.shakeY)})`}>
      {/* Transparent mechanical lock-on pulse ring during transformation */}
      {rig.ringP > 0.01 && rig.ringP < 0.99 && (
        <g fill="none" opacity={n2((1 - rig.ringP) * 0.72)}>
          <circle
            cx="34"
            cy="44"
            r={n2(lerp(10, 56, easeOutCubic(rig.ringP)))}
            stroke={
              rig.ringStage === 3
                ? 'var(--pet-mecha-cyan, #44faff)'
                : rig.ringStage === 2
                  ? 'var(--pet-mecha-gold, #ffcb42)'
                  : 'var(--accent)'
            }
            strokeWidth={n2(lerp(3.2, 0.7, rig.ringP))}
          />
          {rig.ringStage === 3 && (
            <circle
              cx="34"
              cy="44"
              r={n2(lerp(7, 40, easeOutCubic(rig.ringP)))}
              stroke="white"
              strokeWidth="1.2"
              strokeDasharray="10 6"
            />
          )}
        </g>
      )}

      {/* Boots (left & mirrored right, anchored at x=25 & x=43, y=62) */}
      {[25, 43].map((x, i) => (
        <g key={x} transform={`translate(${x} ${POSE_FLOOR - 12})`}>
          {jetpackVariant === 'misfire' && progress >= 0.16 && progress < 0.74 && (
            <g
              transform={`scale(${i ? 1 : -1} 1)`}
              fill="#b8c5da"
              stroke="#71829c"
              strokeWidth=".5"
            >
              {[0, 1, 2].map((n) => (
                <circle
                  key={n}
                  className="site-pet-smoke"
                  cx="5"
                  cy="10"
                  r={2 + n * 0.5}
                  style={{ animationDelay: `${n * 0.12 + i * 0.06}s` }}
                />
              ))}
            </g>
          )}
          <g className={`site-pet-boot site-pet-side-${i}`}>
            {flameIntensity !== 'none' && (
              <BootFlames paint={paint} flameIntensity={flameIntensity} fireFill={fireFill} />
            )}
            {rig.baseFade > 0.02 && (
              <g opacity={n2(rig.baseFade)}>
                <rect x="-4" y="-3" width="8" height="11" rx="3" fill="#354361" />
                <rect x="-6" y="8" width="12" height="4" rx="2" fill="#102440" />
                <path d="M-7 8Q-7 2 -3 2H3Q7 2 7 8V10H-7Z" fill={paint('shell')} />
                <path d="M-3 10H3" stroke="var(--accent)" strokeWidth="1.6" />
              </g>
            )}
            {rig.bootP > 0.02 && (
              <g
                transform={`scale(${i ? -1 : 1} 1) translate(${n2(bootTx)} ${n2(bootTy)})`}
                opacity={n2(clamp(rig.bootP * 1.4))}
              >
                <path fill="#233651" d="M-4 -3H5L7 10L5 12H-6L-7 9Z" />
                <path fill={paint('shell')} d="M-4 0H5L6 6L3 9H-7V6Z" />
                <path fill="var(--pet-mecha-blue, #2655a0)" d="M-4 2L3 3L2 6H-5Z" />
                <path stroke="var(--pet-mecha-cyan, #44faff)" d="M-5 10H4" />
                {rig.veinP > 0.04 && (
                  <path
                    className="site-pet-mecha-vein"
                    opacity={n2(rig.veinP)}
                    stroke="var(--pet-mecha-cyan, #44faff)"
                    d="M-4 3L3 4M-6 7H0"
                  />
                )}
              </g>
            )}
          </g>
        </g>
      ))}

      {/* Upper body: back gear + arms + chest + shoulders + helmet */}
      <g transform={`translate(0 ${n2(jetCrouch + rig.crouchY)})`}>
        <g className="site-pet-torso">
          {/* Symmetric back wings, railguns, and compact thruster pods */}
          <MechaBackGearHalf rig={rig} paint={paint} compactSleep={compactSleep} />
          <g transform="translate(68 0) scale(-1 1)">
            <MechaBackGearHalf rig={rig} paint={paint} compactSleep={compactSleep} />
          </g>

          {/* Arms (anchored at x=20 & x=48, y=50 so wave/jetpack/drag animations work natively) */}
          {[20, 48].map((x, i) => (
            <g key={x} transform={`translate(${x} 50) scale(${i ? -1 : 1} 1)`}>
              <g className={`site-pet-arm site-pet-side-${i}`}>
                {rig.baseFade > 0.02 && (
                  <g opacity={n2(rig.baseFade)}>
                    <circle r="4.5" fill="#33445f" />
                    <path d="M-2 0L-7 9" stroke="#172641" strokeWidth="7" />
                    <rect
                      x="-5"
                      y="1"
                      width="10"
                      height="13"
                      rx="5"
                      transform="rotate(34)"
                      fill={paint('shell')}
                    />
                    <path d="M-9 5L-3 9" stroke="var(--accent)" strokeWidth="2" />
                    <circle cx="-8" cy="12" r="4" fill={paint('visor')} />
                    <path d="M-10 11L-9 10" stroke="#bccfe6" />
                  </g>
                )}
                {rig.armP > 0.02 && (
                  <g opacity={n2(clamp(rig.armP * 1.4))} transform={`translate(${n2(armTx)} 0)`}>
                    <circle r="4.5" fill="#374965" />
                    <path fill={paint('visor')} d="M-7 2L0 5L-5 15H-11L-12 11Z" />
                    <path fill={paint('shell')} d="M-9 2L-1 5L-4 12L-13 9Z" />
                    <path
                      stroke={
                        rig.veinP > 0.3
                          ? 'var(--pet-mecha-cyan, #44faff)'
                          : 'var(--pet-mecha-blue, #2655a0)'
                      }
                      strokeWidth="2"
                      d="M-10 7L-4 9"
                    />
                    {rig.splitP > 0.05 && !compactSleep && (
                      <g
                        opacity={n2(clamp(rig.splitP * 1.5))}
                        transform={`translate(${n2(lerp(5, 0, rig.splitP))} ${n2(lerp(-4, 0, rig.splitP))})`}
                      >
                        <path
                          fill="var(--pet-mecha-blue, #2655a0)"
                          d="M-10 3L-14 5L-18 18L-10 12Z"
                        />
                        <path stroke="var(--pet-mecha-cyan, #44faff)" d="M-13 7L-17 17" />
                      </g>
                    )}
                  </g>
                )}
              </g>
            </g>
          ))}

          {/* Base torso shell (fades smoothly under clamping mecha chest armor) */}
          {rig.baseFade > 0.02 && (
            <g opacity={n2(rig.baseFade)}>
              <path d="M19 48Q34 42 49 48L46 59Q44 64 34 64T22 59Z" fill={paint('shell')} />
              <path d="M24 48Q34 55 44 48" stroke="#687f9f" fill="none" />
              <path d="M25 56L26 58M42 58L43 56" stroke="#6e819f" />
            </g>
          )}

          {/* Articulated Chest Armor & Shoulder Pauldrons (left & mirrored right) */}
          {[0, 1].map((side) => (
            <g key={side} transform={side ? 'translate(68 0) scale(-1 1)' : undefined}>
              {rig.chestP > 0.02 && (
                <g opacity={n2(clamp(rig.chestP * 1.4))}>
                  <path fill="#20344d" d="M34 45L19 48L22 60L28 64H34" />
                  <g transform={`translate(${n2(chestTx)} 0)`}>
                    <path fill={paint('shell')} d="M20 48L32 49L29 59L25 62L21 59Z" />
                    <path fill="var(--pet-mecha-blue, #2655a0)" d="M19 47L31 49L28 58L21 56Z" />
                    <path stroke="var(--pet-mecha-gold, #ffcb42)" d="M22 51L26 52M22 54L26 55" />
                  </g>
                </g>
              )}
              {rig.shoulderP > 0.02 && (
                <g
                  opacity={n2(clamp(rig.shoulderP * 1.4))}
                  transform={`translate(${n2(shSplitX)} ${n2(shSplitY)}) translate(20 50) rotate(${n2(shRot)}) translate(-20 -50)`}
                >
                  <path
                    fill="var(--pet-mecha-blue, #2655a0)"
                    d="M21 46L11 43L4 50V55L16 56L21 52Z"
                  />
                  <path fill={paint('shell')} d="M21 47L12 42L5 45L2 52L12 49L17 52Z" />
                  {rig.splitP > 0.05 && (
                    <g
                      opacity={n2(clamp(rig.splitP * 1.5))}
                      transform={`translate(${n2(lerp(3, 0, rig.splitP))} ${n2(lerp(3, 0, rig.splitP))})`}
                    >
                      <path
                        fill="var(--pet-mecha-blue, #2655a0)"
                        d="M16 44L9 39L1 43L-2 50L8 46Z"
                      />
                      <path
                        className="site-pet-mecha-vein"
                        stroke="var(--pet-mecha-cyan, #44faff)"
                        d="M4 52L12 51L16 54M2 46L9 42"
                      />
                    </g>
                  )}
                </g>
              )}
            </g>
          ))}

          {/* Shared Signature 4-Point Star Chest Core (grows continuously across 1 -> 2 -> 3) */}
          <g className="site-pet-mecha-core" transform="translate(34 55.5)">
            <circle r={n2(coreR)} fill={paint('visor')} stroke="#25344d" strokeWidth="1.2" />
            {rig.coreBoost > 0.05 && (
              <circle
                className="site-pet-mecha-ring-spin"
                r={n2(coreR - 1.5)}
                fill="none"
                stroke="var(--pet-mecha-cyan, #44faff)"
                strokeWidth="1.1"
                strokeDasharray="7 1.8"
                opacity={n2(rig.coreBoost)}
              />
            )}
            <g transform={`scale(${n2(starScale)})`}>
              <path
                fill={rig.chestP > 0.35 ? 'var(--pet-mecha-cyan, #44faff)' : 'var(--accent)'}
                stroke="none"
                d="M0 -4.2L1.1 -1.1L4.2 0L1.1 1.1L0 4.2L-1.1 1.1L-4.2 0L-1.1 -1.1Z"
              />
              {rig.coreBoost > 0.1 && (
                <path
                  fill="white"
                  stroke="none"
                  opacity={n2(rig.coreBoost)}
                  d="M0 -2.2L.6 -.6L2.2 0L.6 .6L0 2.2L-.6 .6L-2.2 0L-.6 -.6Z"
                />
              )}
            </g>
          </g>

          <MechaHelmet
            paint={paint}
            rig={rig}
            action={action}
            panic={jetpackVariant === 'overdrive'}
            embarrassed={misfire}
            compactSleep={compactSleep}
          />
        </g>
      </g>
    </g>
  );
}

interface MechaHelmetProps {
  paint: Paint;
  rig: MechaRig;
  action: PetActionId;
  panic?: boolean;
  embarrassed?: boolean;
  compactSleep?: boolean;
}

function MechaHelmet({
  paint,
  rig,
  action,
  panic,
  embarrassed,
  compactSleep = false,
}: MechaHelmetProps) {
  const cheekTx = lerp(-10, 0, rig.headArmorP) + lerp(0, -1.6, rig.splitP);
  const browTy = lerp(-9, 0, rig.headArmorP) + lerp(0, -1.6, rig.splitP);
  const chinTy = lerp(7, 0, rig.headArmorP);
  const crestTy = lerp(-10, 0, rig.headArmorP);
  const v1Rot = lerp(56, 0, rig.crest2P);
  const v1Sc = lerp(0.18, 1, clamp(rig.crest2P));
  const v2Rot = lerp(38, 0, rig.crest3P);
  const v2Sc = lerp(0.2, 1, clamp(rig.crest3P));
  const earRot = lerp(45, 0, rig.crest3P);
  const antRot = lerp(0, 24, rig.antStraight);
  const antShiftX = lerp(0, 3, rig.antStraight);
  const veinDash = 40;
  const veinOffset = lerp(veinDash, 0, rig.veinP);
  const specialExpression =
    action === 'dizzy' ||
    action === 'sleep' ||
    action === 'wave' ||
    action === 'dragged' ||
    panic ||
    embarrassed;

  return (
    <g className="site-pet-head">
      {/* Original antenna (pivots upright into forehead crest during 1 -> 2) */}
      {rig.antOpacity > 0.02 && (
        <g className="site-pet-aerial" opacity={n2(rig.antOpacity)}>
          <g transform={`translate(${n2(antShiftX)} 0) rotate(${n2(antRot)} 31 14)`}>
            <Antenna paint={paint} energized />
          </g>
        </g>
      )}

      {/* Base round helmet (fades cleanly under chamfered mecha shell) */}
      {rig.baseFade > 0.02 && (
        <g opacity={n2(rig.baseFade)}>
          <rect x="5" y="23" width="58" height="17" rx="6.5" fill={paint('visor')} />
          <path d="M6 29V34M62 29V34" stroke="var(--accent)" strokeWidth="2.5" />
          <path
            d="M9 31Q9 10 32 10H36Q59 10 59 31Q59 48 39 48H29Q9 48 9 31Z"
            fill={paint('shell')}
          />
          <path d="M16 19Q21 12 35 12" fill="none" stroke="white" strokeWidth="2" />
        </g>
      )}

      {/* Chamfered mecha helmet shell & armored ear pods */}
      {rig.headArmorP > 0.02 && (
        <g opacity={n2(clamp(rig.headArmorP * 1.4))}>
          {[0, 1].map((side) => (
            <g key={side} transform={side ? 'translate(68 0) scale(-1 1)' : undefined}>
              <path fill={paint('visor')} d="M9 23H14V40H8L5 36V27Z" />
              <path stroke="var(--pet-mecha-cyan, #44faff)" strokeWidth="2" d="M8 28V35" />
              <path fill={paint('shell')} d="M34 10H26L16 14L10 22L9 35L15 44L26 48H34" />
            </g>
          ))}
        </g>
      )}

      {/* Wide dark glossy visor screen & face optics */}
      <g className="site-pet-face">
        <rect
          x="13"
          y="17"
          width="42"
          height="27"
          rx="11.5"
          fill={paint('visor')}
          stroke="#617895"
        />
        <path d="M16 30Q16 19 27 19H45Q32 20 16 30" fill={paint('shine')} stroke="none" />
        <path
          d="M22 41Q34 44 46 41"
          stroke={rig.headArmorP > 0.2 ? 'var(--pet-mecha-cyan, #44faff)' : 'var(--accent)'}
          strokeOpacity=".45"
          fill="none"
        />

        {/* Eyes & mouth inside the visor */}
        <g
          fill={rig.eye2P > 0.4 ? 'var(--pet-mecha-cyan, #44faff)' : 'var(--site-pet-led)'}
          stroke="none"
          className="site-pet-eyes"
        >
          {specialExpression
            ? [26, 42].map((ex) => (
                <g key={ex} transform={`translate(${ex} 30)`}>
                  {action === 'dizzy' ? (
                    <path
                      className="site-pet-spiral"
                      d="M0 0c1 -2 3 1 1 2C-3 4 -5 -2 -1 -4C5 -7 8 3 2 5"
                      fill="none"
                      stroke="var(--pet-mecha-cyan, #44faff)"
                      strokeWidth="1.5"
                    />
                  ) : panic ? (
                    <>
                      <ellipse rx="5.2" ry="6" />
                      <circle cy="1" r="2.2" fill="#081428" />
                    </>
                  ) : embarrassed ? (
                    <path
                      d={ex < 34 ? 'M-3 -2L2 0L-3 2' : 'M3 -2L-2 0L3 2'}
                      fill="none"
                      stroke="var(--pet-mecha-cyan, #44faff)"
                      strokeWidth="2"
                    />
                  ) : action === 'sleep' ? (
                    <path d="M-3 1H3" stroke="var(--pet-mecha-cyan, #44faff)" strokeWidth="2" />
                  ) : action === 'wave' ? (
                    <>
                      <path
                        d="M-3 1Q0 -6 3 1"
                        fill="none"
                        stroke="var(--pet-mecha-cyan, #44faff)"
                        strokeWidth="2.6"
                      />
                      <ellipse cy="5" rx="4" ry="1.7" fill="#ff96b0" opacity=".84" />
                    </>
                  ) : (
                    <circle
                      r="3.6"
                      fill="none"
                      stroke="var(--pet-mecha-cyan, #44faff)"
                      strokeWidth="2.1"
                    />
                  )}
                </g>
              ))
            : [26, 42].map((ex, side) => (
                <g key={ex} transform={`translate(${ex} 30)${side ? ' scale(-1 1)' : ''}`}>
                  {1 - rig.eye2P > 0.02 && (
                    <rect
                      className="site-pet-blink"
                      opacity={n2(1 - rig.eye2P)}
                      fill="var(--site-pet-led)"
                      x="-2.6"
                      y="-4.6"
                      width="5.2"
                      height="9.2"
                      rx="2.6"
                    />
                  )}
                  {rig.eye2P > 0.02 && (
                    <g
                      className={rig.transforming ? undefined : 'site-pet-blink'}
                      opacity={n2(rig.eye2P)}
                      fill="var(--pet-mecha-cyan, #44faff)"
                    >
                      <circle r="7" opacity={n2(0.13 + 0.08 * rig.eye3P)} />
                      <path d="M-7 -4L6 0L4 3H-2L-5 1Z" />
                      <path fill="white" d="M-4 -2L4 0L-1 1Z" opacity={n2(1 - rig.eye3P * 0.55)} />
                      {(rig.eye3P > 0.05 || action === 'jetpack') && (
                        <g
                          transform={`scale(${n2(action === 'jetpack' ? 1 : lerp(0.15, 1, rig.eye3P))})`}
                        >
                          <path fill="white" d="M0 -6L1 -1L7 0L1 1L0 6L-1 1L-7 0L-1 -1Z" />
                        </g>
                      )}
                    </g>
                  )}
                </g>
              ))}
          {action === 'dizzy' || embarrassed ? (
            <path
              d="M30 36q2 -3 4 0t4 0"
              stroke="var(--pet-mecha-cyan, #44faff)"
              fill="none"
              strokeWidth="1.5"
            />
          ) : action === 'dragged' || panic ? (
            <ellipse cx="34" cy="35" rx="1.7" ry="2" />
          ) : (
            <path
              d="M31.5 36Q34 38.2 36.5 36"
              fill="none"
              stroke={rig.eye2P > 0.4 ? 'var(--pet-mecha-cyan, #44faff)' : 'var(--site-pet-led)'}
              strokeWidth="1.4"
            />
          )}
        </g>

        {/* Cheek guards, brow plates, Psycho-Frame helmet veins & chin armor */}
        {[0, 1].map((side) => (
          <g key={side} transform={side ? 'translate(68 0) scale(-1 1)' : undefined}>
            {rig.headArmorP > 0.02 && (
              <>
                <g
                  opacity={n2(clamp(rig.headArmorP * 1.4))}
                  transform={`translate(${n2(cheekTx)} 0)`}
                >
                  <path fill={paint('shell')} d="M10 32L16 37L19 42L28 45L23 48L14 44Z" />
                </g>
                <g
                  opacity={n2(clamp(rig.headArmorP * 1.4))}
                  transform={`translate(0 ${n2(browTy)})`}
                >
                  <path
                    fill="var(--pet-mecha-blue, #2655a0)"
                    d="M12 22L17 14L28 13L34 18V22L25 18L18 19Z"
                  />
                </g>
              </>
            )}
            {rig.veinP > 0.03 && (
              <path
                className="site-pet-mecha-vein"
                stroke="var(--pet-mecha-cyan, #44faff)"
                fill="none"
                strokeDasharray={veinDash}
                strokeDashoffset={n2(veinOffset)}
                d="M12 23L19 16L27 16M11 36L16 42L23 45"
              />
            )}
          </g>
        ))}

        {rig.headArmorP > 0.02 && (
          <g opacity={n2(clamp(rig.headArmorP * 1.4))} transform={`translate(0 ${n2(chinTy)})`}>
            <path fill={paint('shell')} d="M26 44H42L38 48H30Z" />
          </g>
        )}
      </g>

      {/* V-Fin blades, Form 3 upper double-V blades, ear sensor fins & center forehead crest */}
      <g className="site-pet-aerial">
        {[0, 1].map((side) => (
          <g key={side} transform={side ? 'translate(68 0) scale(-1 1)' : undefined}>
            {rig.crest2P > 0.02 && (
              <g
                className="site-pet-mecha-vfin"
                opacity={n2(clamp(rig.crest2P * 1.6))}
                transform={`translate(34 17) rotate(${n2(v1Rot)}) scale(${n2(v1Sc)}) translate(-34 -17)`}
              >
                <path fill="var(--pet-mecha-gold, #ffcb42)" d="M34 16L8 -3L16 11L33 21Z" />
                <path stroke="var(--pet-mecha-gold-hi, #fff5ae)" d="M15 4L31 16" />
              </g>
            )}
            {rig.crest3P > 0.02 && !compactSleep && (
              <>
                <g
                  className="site-pet-mecha-vfin-upper"
                  opacity={n2(clamp(rig.crest3P * 1.6))}
                  transform={`translate(33 16) rotate(${n2(v2Rot)}) scale(${n2(v2Sc)}) translate(-33 -16)`}
                >
                  <path fill="var(--pet-mecha-gold, #ffcb42)" d="M32 14L14 -14L18 2L32 19Z" />
                </g>
                <g
                  opacity={n2(clamp(rig.crest3P * 1.6))}
                  transform={`translate(9 26) rotate(${n2(earRot)}) translate(-9 -26)`}
                >
                  <path fill="#285691" d="M7 28L0 12L10 19L11 24Z" />
                </g>
              </>
            )}
          </g>
        ))}

        {rig.headArmorP > 0.02 && (
          <g opacity={n2(clamp(rig.headArmorP * 1.4))} transform={`translate(0 ${n2(crestTy)})`}>
            <path fill="var(--pet-mecha-blue, #2655a0)" d="M29 13L34 9L39 13L37 19L34 22L31 19Z" />
            <path fill="var(--pet-mecha-cyan, #44faff)" d="M34 12L36 15L34 19L32 15Z" />
          </g>
        )}
      </g>
    </g>
  );
}

/* ============================================================================
 * Proposal A: Side-View Walking & Seated Dizzy Poses for Form 2 & Form 3
 * ============================================================================ */

function MechaWalkingPose({ paint, form }: { paint: Paint; form: PetFormId }) {
  const isF3 = form === 3;
  return (
    <g className="site-pet-gait">
      <g className="site-pet-far">
        <MechaWalkingArm paint={paint} near={false} isF3={isF3} />
        <MechaWalkingLeg paint={paint} near={false} isF3={isF3} />
      </g>

      <g transform="rotate(6 34 58)">
        {/* Back thruster pod (Form 2) or full-scale 3/4 swept wing-binders + railgun (Form 3) */}
        {isF3 ? (
          <g className="site-pet-mecha-wing-group">
            {/* Far-side wing-binder depth peek (matching 6-blade silhouette in 3/4 view) */}
            <g className="site-pet-far" opacity=".82">
              <path
                fill="var(--pet-mecha-blue-deep, #21478b)"
                d="M22 48L2 11L-3 -15L14 11Z M21 50L-15 27L-21 9L9 29Z"
              />
              <path
                fill={paint('shell')}
                d="M16 37L3 10L-1 -12L10 9Z M11 43L-12 25L-18 11L-3 26Z"
              />
            </g>
            {/* Full-scale plasma Wings of Light (matching front pose span -34..22, -22..65) */}
            <path
              className="site-pet-mecha-plasma"
              stroke="none"
              fill="var(--pet-mecha-plasma, #19e5ff)"
              opacity=".78"
              d="M18 50L-18 -22L14 40L-34 6L12 49L-32 65L-10 53Z"
            />
            {/* Near-side 3-blade mechanical wing-binders firmly rooted in backpack mount */}
            <path
              fill="var(--pet-mecha-blue-deep, #21478b)"
              d="M19 50L-10 15L-15 -19L8 9Z M18 52L-24 30L-31 9L6 32Z M19 52L-20 65L-28 56L-6 44Z"
            />
            <path
              fill={paint('shell')}
              d="M13 38L-7 10L-13 -16L3 7L2 14Z M6 44L-21 28L-29 12L-10 29L-4 28Z M8 51L-19 62L-25 56L-8 51Z"
            />
            <path
              className="site-pet-mecha-vein"
              stroke="var(--pet-mecha-cyan, #44faff)"
              fill="none"
              d="M8 38L-8 15L-10 4M0 43L-20 31M-6 48L-20 55"
            />
            {/* Full-scale shoulder railgun matching front pose */}
            <path fill={paint('visor')} d="M22 50L4 19L-2 20L0 30L16 52Z" />
            <path fill={paint('shell')} d="M-2 21L4 18L7 24L0 27Z M6 40L10 39L13 45L9 46Z" />
            <path stroke="var(--pet-mecha-cyan, #44faff)" strokeWidth="2" d="M3 28L13 44" />
          </g>
        ) : (
          <g>
            <g className="site-pet-far" opacity=".8">
              <path fill="var(--pet-mecha-blue, #2655a0)" d="M22 50L11 30L16 28L25 46Z" />
            </g>
            <path fill="var(--pet-mecha-blue, #2655a0)" d="M20 53L7 50L1 27L8 29L22 47Z" />
            <path stroke="var(--pet-mecha-cyan, #44faff)" strokeWidth="2" d="M6 33L11 45" />
          </g>
        )}

        {/* Armored backpack mount + mecha torso */}
        <path fill={paint('visor')} d="M16 45L24 44L23 59L15 57Z" />
        <path d="M18 49V54" stroke="var(--pet-mecha-cyan, #44faff)" strokeWidth="1.8" />
        <path d="M21 47L34 42L47 47L46 60L41 64H28L20 59Z" fill={paint('shell')} />
        <path fill="var(--pet-mecha-blue, #2655a0)" d="M26 46L46 47L45 57L28 56Z" />
        <path stroke="var(--pet-mecha-gold, #ffcb42)" d="M31 50L36 51M31 53L36 54" />
        {isF3 && (
          <path
            className="site-pet-mecha-vein"
            stroke="var(--pet-mecha-cyan, #44faff)"
            fill="none"
            d="M25 58L38 60"
          />
        )}
        <g className="site-pet-mecha-core" transform="translate(41 54.5) scale(.78 1)">
          <circle r={isF3 ? 6.1 : 5.3} fill={paint('visor')} />
          <path
            d="M0 -4.5L1.2 -1.2L4.5 0L1.2 1.2L0 4.5L-1.2 1.2L-4.5 0L-1.2 -1.2Z"
            fill="var(--pet-mecha-cyan, #44faff)"
            stroke="none"
          />
          {isF3 && (
            <path
              d="M0 -2.2L.6 -.6L2.2 0L.6 .6L0 2.2L-.6 .6L-2.2 0L-.6 -.6Z"
              fill="white"
              stroke="none"
            />
          )}
        </g>
      </g>

      <MechaWalkingLeg paint={paint} near isF3={isF3} />
      <MechaWalkingArm paint={paint} near isF3={isF3} />

      {/* Side-view 3/4 chamfered Gundam helmet + proper 3/4 swept V-Fin */}
      <g transform="rotate(6 34 58)">
        {/* Far V-Fin blade (peeking cleanly upward-forward from brow crest) */}
        <path fill="var(--pet-mecha-gold, #ffcb42)" d="M46 14L57 -1L52 11L46 17Z" />
        {isF3 && <path fill="var(--pet-mecha-gold, #ffcb42)" d="M46 12L55 -8L51 5L46 15Z" />}

        {/* Chamfered helmet */}
        <path d="M10 30L14 14L33 10L53 14L58 29L56 44L43 48H27L13 43Z" fill={paint('shell')} />
        <path d="M17 18Q23 12 36 12" fill="none" stroke="white" strokeWidth="1.8" />
        <path fill="var(--pet-mecha-blue, #2655a0)" d="M21 14L44 13L56 20L46 21L26 18Z" />
        <path
          d="M25 32Q25 18 42 18L50 19Q58 20 58 31Q58 43 48 44H39Q25 44 25 32Z"
          fill={paint('visor')}
          stroke="#617895"
        />
        <path d="M28 30Q29 19 46 20Q38 21 28 30" fill={paint('shine')} stroke="none" />
        <path
          d="M36 41Q47 44 53 40"
          stroke="var(--pet-mecha-cyan, #44faff)"
          strokeOpacity=".5"
          fill="none"
        />

        {/* Properly angled 3/4 mecha eyes centered at y=0 so blink scales around each pupil */}
        <g
          className="site-pet-eyes"
          fill="var(--pet-mecha-cyan, #44faff)"
          stroke="none"
          transform="translate(0 30)"
        >
          {/* Near eye (left of nose bridge, slopes down-right toward bridge) */}
          <g transform="translate(39.5 0)">
            <g className="site-pet-blink">
              <path d="M-4.6 -3.8L4.6 -1L3 2.6H-2.4L-4.6 0.4Z" />
              <path fill="white" d="M-2.8 -2L3 -0.4L-1 0.8Z" opacity={isF3 ? 0.45 : 1} />
              {isF3 && (
                <path
                  fill="white"
                  d="M0 -4.8L0.9 -0.9L4.6 0L0.9 0.9L0 4.8L-0.9 0.9L-4.6 0L-0.9 -0.9Z"
                />
              )}
            </g>
          </g>
          {/* Far eye (right of nose bridge, slopes down-left toward bridge) */}
          <g transform="translate(52 0)">
            <g className="site-pet-blink">
              <path d="M3.5 -3.6L-3.2 -1L-2 2.5H2.1L3.5 0.3Z" />
              <path fill="white" d="M2 -1.8L-2 -0.4L0.8 0.8Z" opacity={isF3 ? 0.45 : 1} />
              {isF3 && (
                <path
                  fill="white"
                  d="M0 -4.2L0.7 -0.8L3.4 0L0.7 0.8L0 4.2L-0.7 0.8L-3.4 0L-0.7 -0.8Z"
                />
              )}
            </g>
          </g>
          <path
            d="M44.5 5Q46.8 7 49 5"
            fill="none"
            stroke="var(--pet-mecha-cyan, #44faff)"
            strokeWidth="1.4"
          />
        </g>

        {/* Sleek cheek guard + glowing Psycho-Frame helmet veins */}
        <path fill={paint('shell')} d="M21 35L28 40L34 45L24 46L17 41Z" />
        {isF3 && (
          <path
            className="site-pet-mecha-vein"
            stroke="var(--pet-mecha-cyan, #44faff)"
            fill="none"
            d="M17 20L32 16M18 39L29 43"
          />
        )}

        {/* Armored ear pod + Form 3 swept ear fin */}
        {isF3 && <path fill="#285691" d="M12 26L2 14L15 20Z" />}
        <path fill={paint('visor')} d="M10 24L20 25L21 39L12 40L9 33Z" />
        <path fill="var(--pet-mecha-cyan, #44faff)" stroke="none" d="M13.5 28H16.5V36H13.5Z" />

        {/* Near V-Fin blade (sweeping boldly back-up from forehead crest in 3/4 view) */}
        <path
          className="site-pet-mecha-vfin"
          fill="var(--pet-mecha-gold, #ffcb42)"
          d="M45 15L24 -3L31 11L45 19Z"
        />
        <path stroke="var(--pet-mecha-gold-hi, #fff5ae)" d="M29 3L43 15" />
        {isF3 && (
          <path
            className="site-pet-mecha-vfin-upper"
            fill="var(--pet-mecha-gold, #ffcb42)"
            d="M44 13L30 -12L35 3L44 16Z"
          />
        )}
        {/* Forehead crest jewel */}
        <path fill="var(--pet-mecha-blue, #2655a0)" d="M42 12L46 9L50 13L48 18L45 20L42 17Z" />
        <path fill="var(--pet-mecha-cyan, #44faff)" d="M46 11.5L47.5 14.5L46 17.5L44.5 14.5Z" />
      </g>
    </g>
  );
}

function MechaWalkingArm({ paint, near, isF3 }: { paint: Paint; near: boolean; isF3: boolean }) {
  return (
    <g transform={near ? 'translate(24 50)' : 'translate(44 49)'}>
      <g className={near ? 'site-pet-swing site-pet-opposite' : 'site-pet-swing'}>
        <circle r="4.5" fill="#374965" />
        <path fill="var(--pet-mecha-blue, #2655a0)" d="M-5.5 -2.5L0 -5L5.5 -1.5L4.5 3.5H-5Z" />
        <path fill={paint('shell')} d="M-4.5 -1L0 -3.2L4.5 -0.2L3.5 2H-4Z" />
        <circle cy="14" r="3.8" fill={paint('visor')} />
        <path fill={paint('shell')} d="M-4.8 3H4.8L4 12.5H-4Z" />
        <path
          stroke={isF3 ? 'var(--pet-mecha-cyan, #44faff)' : 'var(--pet-mecha-blue, #2655a0)'}
          strokeWidth="2"
          d="M-3.8 8H3.8"
        />
      </g>
    </g>
  );
}

function MechaWalkingLeg({ paint, near, isF3 }: { paint: Paint; near: boolean; isF3: boolean }) {
  return (
    <g
      transform={`translate(${near ? 32 : 36} ${POSE_FLOOR - 16})`}
      className={near ? undefined : 'site-pet-opposite'}
    >
      <g className="site-pet-stride">
        <rect x="-3.5" y="-1" width="7" height="16" rx="3" fill="#233651" />
        <circle r="3.5" fill={paint('visor')} />
        <path fill={paint('shell')} d="M-3.8 3.5H3.8L4.4 11H-3.8Z" />
        <path fill="var(--pet-mecha-blue, #2655a0)" d="M-1.5 5.5H3.6V9.2H-1.5Z" />
        <g transform="translate(0 14)">
          <g className="site-pet-sole">
            <rect x="-5.5" y="1" width="14" height="3" rx="1.4" fill="#102440" />
            <path d="M-6 2V-1.5Q-6 -6 -1 -6H1.5Q4.5 -6 5.5 -3L9 2Z" fill={paint('shell')} />
            <path d="M-3 1H4" stroke="var(--pet-mecha-cyan, #44faff)" strokeWidth="1.7" />
            {isF3 && (
              <path
                d="M-4.5 3.6H7.5"
                stroke="var(--pet-mecha-cyan, #44faff)"
                strokeWidth="1.1"
                opacity=".65"
              />
            )}
          </g>
        </g>
      </g>
    </g>
  );
}

function MechaDizzyPose({ paint, form }: { paint: Paint; form: PetFormId }) {
  const rig = computeMechaRig(form, 'dizzy', 0);
  return (
    <g className="site-pet-dizzy">
      {form === 3 && (
        <g transform="translate(0 10)">
          <MechaBackGearHalf rig={rig} paint={paint} compactSleep={false} />
          <g transform="translate(68 0) scale(-1 1)">
            <MechaBackGearHalf rig={rig} paint={paint} compactSleep={false} />
          </g>
        </g>
      )}
      <g transform={`translate(34 ${POSE_FLOOR})`}>
        <path d="M-13 -19Q-18 -1 0 0Q18 -1 13 -19Z" fill={paint('shell')} />
        <path fill="var(--pet-mecha-blue, #2655a0)" d="M-12 -18H12L10 -8H-10Z" />
        <path stroke="var(--pet-mecha-gold, #ffcb42)" d="M-9 -14H-5M5 -14H9" />
        <circle cy="-12" r={form === 3 ? 6 : 5} fill={paint('visor')} />
        <path
          d="M0 -16L1.2 -13.2L4 -12L1.2 -10.8L0 -8L-1.2 -10.8L-4 -12L-1.2 -13.2Z"
          fill="var(--pet-mecha-cyan, #44faff)"
          stroke="none"
        />
        {[-1, 1].map((side) => (
          <g key={side} transform={`scale(${side} 1)`}>
            <path d="M13 -18Q21 -18 24 -6" fill="none" strokeWidth="9" />
            <path d="M13 -18Q21 -18 24 -6" fill="none" stroke={paint('shell')} strokeWidth="6" />
            <path fill="var(--pet-mecha-blue, #2655a0)" d="M10 -21L19 -19L22 -13L13 -13Z" />
            <circle cx="24" cy="-4" r="4" fill={paint('visor')} />
            <path d="M7 -6L16 -5" strokeWidth="8" />
            <path d="M9 -3Q5 -13 15 -15Q23 -15 22 -5Q21 0 16 0Q11 0 9 -3Z" fill={paint('shell')} />
            <g transform="translate(16 -6) rotate(24)">
              <rect x="-5" y="-6" width="10" height="11" rx="3" fill={paint('visor')} />
              <path d="M-2 -2H2M-2 1H2" stroke="var(--pet-mecha-cyan, #44faff)" />
            </g>
          </g>
        ))}
      </g>
      <g transform="translate(0 10)">
        <MechaHelmet paint={paint} rig={rig} action="dizzy" />
      </g>
      <g transform="translate(34 6)" fill="#ffda52" stroke="#b46a13" strokeWidth=".8">
        <ellipse rx="23" ry="5" fill="none" stroke="#ffdf83" strokeOpacity=".55" />
        {[-20, 0, 20].map((x, i) => (
          <path
            key={x}
            className="site-pet-star"
            transform={`translate(${x} ${i === 1 ? -4 : 3})`}
            style={{ animationDelay: `${-i * 0.6}s` }}
            d="M0 -5L1.6 -1.7L5 -1.4L2.4 1L3 4.5L0 2.8L-3 4.5L-2.4 1L-5 -1.4L-1.6 -1.7Z"
          />
        ))}
      </g>
    </g>
  );
}

/* ============================================================================
 * Form 1 Original Components (Preserved 100% for Base Identity & Tests)
 * ============================================================================ */

interface HelmetProps {
  paint: Paint;
  action: PetCharacterRenderProps['action'];
  panic?: boolean;
  embarrassed?: boolean;
}

function Helmet({ paint, action, panic, embarrassed }: HelmetProps) {
  const energized = action === 'jetpack' || action === 'wave';
  return (
    <g className="site-pet-head">
      <g className="site-pet-aerial">
        <Antenna paint={paint} energized={energized} />
      </g>
      <rect x="5" y="23" width="58" height="17" rx="6.5" fill={paint('visor')} />
      <path d="M6 29V34M62 29V34" stroke="var(--accent)" strokeWidth="2.5" />
      <path d="M9 31Q9 10 32 10H36Q59 10 59 31Q59 48 39 48H29Q9 48 9 31Z" fill={paint('shell')} />
      <path d="M16 19Q21 12 35 12" fill="none" stroke="white" strokeWidth="2" />
      <g className="site-pet-face">
        <rect x="13" y="17" width="42" height="27" rx="12" fill={paint('visor')} stroke="#7188a8" />
        <path d="M16 30Q16 19 27 19H45Q32 20 16 30" fill={paint('shine')} stroke="none" />
        <path d="M22 41Q34 44 46 41" stroke="var(--accent)" strokeOpacity=".45" fill="none" />
        <g fill="var(--site-pet-led)" stroke="none" className="site-pet-eyes">
          {[26, 42].map((x) => (
            <g key={x} transform={`translate(${x} 30)`}>
              {action === 'dizzy' ? (
                <path
                  className="site-pet-spiral"
                  d="M0 0c1 -2 3 1 1 2C-3 4 -5 -2 -1 -4C5 -7 8 3 2 5"
                  fill="none"
                  stroke="var(--site-pet-led)"
                  strokeWidth="1.5"
                />
              ) : panic ? (
                <>
                  <ellipse rx="5.2" ry="6" />
                  <circle cy="1" r="2.2" fill="#081428" />
                </>
              ) : embarrassed ? (
                <path
                  d={x < 34 ? 'M-3 -2L2 0L-3 2' : 'M3 -2L-2 0L3 2'}
                  fill="none"
                  stroke="var(--site-pet-led)"
                  strokeWidth="2"
                />
              ) : action === 'sleep' ? (
                <path d="M-3 1H3" stroke="var(--site-pet-led)" strokeWidth="2" />
              ) : action === 'wave' ? (
                <>
                  <path
                    d="M-3 1Q0 -6 3 1"
                    fill="none"
                    stroke="var(--site-pet-led)"
                    strokeWidth="2.6"
                  />
                  <ellipse cy="5" rx="4" ry="1.7" fill="#ff96b0" opacity=".84" />
                </>
              ) : action === 'jetpack' ? (
                <path d="M0 -6L1.6 -1.6L5 0L1.6 1.6L0 6L-1.6 1.6L-5 0L-1.6 -1.6Z" fill="#efffff" />
              ) : action === 'dragged' ? (
                <circle r="3.6" fill="none" stroke="var(--site-pet-led)" strokeWidth="2.1" />
              ) : (
                <rect
                  className="site-pet-blink"
                  x="-2.6"
                  y="-4.6"
                  width="5.2"
                  height="9.2"
                  rx="2.6"
                />
              )}
            </g>
          ))}
          {action === 'dizzy' || embarrassed ? (
            <path
              d="M30 36q2 -3 4 0t4 0"
              stroke="var(--site-pet-led)"
              fill="none"
              strokeWidth="1.5"
            />
          ) : action === 'dragged' || panic ? (
            <ellipse cx="34" cy="35" rx="1.7" ry="2" />
          ) : (
            <path
              d="M31.5 34Q34 37 36.5 34"
              fill="none"
              stroke="var(--site-pet-led)"
              strokeWidth="1.5"
            />
          )}
        </g>
      </g>
    </g>
  );
}

function DizzyPose({ paint }: { paint: Paint }) {
  return (
    <g className="site-pet-dizzy">
      <g transform={`translate(34 ${POSE_FLOOR})`}>
        <path d="M-13 -19Q-18 -1 0 0Q18 -1 13 -19Z" fill={paint('shell')} />
        <circle cy="-12" r="5" fill={paint('visor')} />
        <path
          d="M0 -15L1 -13L3 -12L1 -11L0 -9L-1 -11L-3 -12L-1 -13Z"
          fill="var(--accent)"
          stroke="none"
        />
        {[-1, 1].map((side) => (
          <g key={side} transform={`scale(${side} 1)`}>
            <path d="M13 -18Q21 -18 24 -6" fill="none" strokeWidth="9" />
            <path d="M13 -18Q21 -18 24 -6" fill="none" stroke={paint('shell')} strokeWidth="6" />
            <circle cx="24" cy="-4" r="4" fill={paint('visor')} />
            <path d="M7 -6L16 -5" strokeWidth="8" />
            <path d="M9 -3Q5 -13 15 -15Q23 -15 22 -5Q21 0 16 0Q11 0 9 -3Z" fill={paint('shell')} />
            <g transform="translate(16 -6) rotate(24)">
              <rect x="-5" y="-6" width="10" height="11" rx="4" fill={paint('visor')} />
              <path d="M-2 -2H2M-2 1H2" stroke="var(--accent)" />
            </g>
          </g>
        ))}
      </g>
      <g transform="translate(0 10)">
        <Helmet paint={paint} action="dizzy" />
      </g>
      <g transform="translate(34 6)" fill="#ffda52" stroke="#b46a13" strokeWidth=".8">
        <ellipse rx="23" ry="5" fill="none" stroke="#ffdf83" strokeOpacity=".55" />
        {[-20, 0, 20].map((x, i) => (
          <path
            key={x}
            className="site-pet-star"
            transform={`translate(${x} ${i === 1 ? -4 : 3})`}
            style={{ animationDelay: `${-i * 0.6}s` }}
            d="M0 -5L1.6 -1.7L5 -1.4L2.4 1L3 4.5L0 2.8L-3 4.5L-2.4 1L-5 -1.4L-1.6 -1.7Z"
          />
        ))}
      </g>
    </g>
  );
}

function WalkingPose({ paint }: { paint: Paint }) {
  // Draw facing right. Only this group is reflected, leaving the shadow and text alone.
  return (
    <g className="site-pet-gait">
      <g className="site-pet-far">
        <WalkingArm paint={paint} near={false} />
        <WalkingLeg paint={paint} near={false} />
      </g>

      <g transform="rotate(6 34 58)">
        <rect x="17" y="44" width="11" height="16" rx="4" fill={paint('visor')} />
        <path d="M18 49V54" stroke="var(--accent)" strokeWidth="2" />
        <path d="M21 47Q34 41 46 47Q51 52 45 60Q42 64 30 63Q20 62 21 47Z" fill={paint('shell')} />
        <path d="M26 47Q37 52 46 48M31 59L35 60" stroke="#7088a5" fill="none" />
        <g transform="translate(41 54.5) scale(.76 1)">
          <circle r="5.3" fill={paint('visor')} />
          <path d="M0 -4L1 -1L4 0L1 1L0 4L-1 1L-4 0L-1 -1Z" fill="var(--accent)" stroke="none" />
        </g>
      </g>

      <WalkingLeg paint={paint} near />
      <WalkingArm paint={paint} near />

      <g transform="rotate(6 34 58)">
        <g transform="translate(-3 -1.5) rotate(-21 31 14)">
          <Antenna paint={paint} />
        </g>
        <path d="M10 30Q10 10 33 10Q57 9 58 29Q60 47 42 48H30Q10 48 10 30Z" fill={paint('shell')} />
        <path d="M17 19Q23 12 36 12" fill="none" stroke="white" strokeWidth="2" />
        <path
          d="M25 32Q25 17 42 17L50 18Q58 19 58 31Q58 44 48 44H39Q25 44 25 32Z"
          fill={paint('visor')}
          stroke="#7188a8"
        />
        <path d="M28 30Q29 18 46 19Q38 20 28 30" fill={paint('shine')} stroke="none" />
        <path d="M36 41Q47 44 53 40" stroke="var(--accent)" strokeOpacity=".5" fill="none" />
        <g
          className="site-pet-eyes"
          fill="var(--site-pet-led)"
          stroke="none"
          transform="translate(0 30)"
        >
          <rect className="site-pet-blink" x="37" y="-4.6" width="5" height="9.2" rx="2.5" />
          <rect className="site-pet-blink" x="50" y="-4.1" width="3.7" height="8.2" rx="1.85" />
          <path d="M44 4Q46 6.8 48 4" fill="none" stroke="var(--site-pet-led)" strokeWidth="1.5" />
        </g>
        <ellipse cx="16" cy="32" rx="8" ry="9.5" fill={paint('visor')} />
        <ellipse cx="15" cy="32" rx="5.8" ry="7.5" fill={paint('shell')} />
        <ellipse cx="15" cy="32" rx="3" ry="4.2" fill="var(--accent)" />
      </g>
    </g>
  );
}

function WalkingArm({ paint, near }: { paint: Paint; near: boolean }) {
  return (
    <g transform={near ? 'translate(24 50)' : 'translate(44 49)'}>
      <g className={near ? 'site-pet-swing site-pet-opposite' : 'site-pet-swing'}>
        <circle r="4.5" fill="#33445f" />
        <circle cy="14" r="4" fill={paint('visor')} />
        <rect x="-5" width="10" height="12" rx="5" fill={paint('shell')} />
        <path d="M-4 7Q0 8 4 7" stroke="var(--accent)" strokeWidth="2" />
        <path d="M-2 14L-1 13" stroke="#bccfe6" />
      </g>
    </g>
  );
}

function WalkingLeg({ paint, near }: { paint: Paint; near: boolean }) {
  return (
    <g
      transform={`translate(${near ? 32 : 36} ${POSE_FLOOR - 16})`}
      className={near ? undefined : 'site-pet-opposite'}
    >
      <g className="site-pet-stride">
        <rect x="-3.5" y="-1" width="7" height="16" rx="3.5" fill="#354361" />
        <circle r="3.5" fill={paint('visor')} />
        <g transform="translate(0 14)">
          <g className="site-pet-sole">
            <rect x="-5.5" y="1" width="14" height="3" rx="1.5" fill="#102440" />
            <path d="M-6 2V-1Q-6 -6 -1 -6H1Q4 -6 5 -3Q9 -3 9 2Z" fill={paint('shell')} />
            <path d="M-3 1H3" stroke="var(--accent)" strokeWidth="1.6" />
          </g>
        </g>
      </g>
    </g>
  );
}
