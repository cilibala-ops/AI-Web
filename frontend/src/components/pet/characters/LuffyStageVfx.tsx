import { memo, useId } from 'react';
import type { PetActionId, PetDirection, PetFormId, PetSkillId, PetViewport } from '../types';

const clamp = (v: number, lo = 0, hi = 1) => Math.max(lo, Math.min(hi, v));
const seg = (t: number, a: number, b: number) => clamp((t - a) / (b - a));
const smooth = (t: number) => t * t * (3 - 2 * t);
const easeOutCubic = (t: number) => 1 - (1 - t) ** 3;
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const n2 = (n: number) => Number(n.toFixed(2));

interface Props {
  action: PetActionId;
  form: PetFormId;
  skillId?: PetSkillId;
  transformFrom?: PetFormId;
  transformTo?: PetFormId;
  direction: PetDirection;
  x: number;
  y: number;
  progress: number;
  viewport: PetViewport;
}

/**
 * Full-viewport weather & skill VFX overlay for Luffy.
 * Renders real anime sky weather (thunderclouds, sky-to-hand lightning bolts,
 * hurled ground electric impacts, Conqueror's Haki storms, Drums of Liberation
 * sunrise waves, rubberized trampoline floor, Mach shockwave cones, etc.)
 * strictly inside the click-through pet stage (`pointer-events-none`).
 */
export const LuffyStageVfx = memo(function LuffyStageVfx({
  action,
  form,
  skillId,
  transformTo,
  direction,
  x,
  y,
  progress,
  viewport,
}: Props) {
  const id = useId();
  const { width, height, petWidth, petHeight } = viewport;
  if (width <= 0 || height <= 0) return null;
  if (action !== 'skill' && action !== 'transform') return null;

  const t = clamp(progress);
  const dir = direction === 'left' ? -1 : 1;
  const cx = x + petWidth / 2;
  const floorY = height;
  const bodyY = floorY - y - petHeight * 0.65;
  const headY = floorY - y - petHeight * 1.25;

  return (
    <svg
      aria-hidden="true"
      className="site-pet-stage-vfx pointer-events-none fixed inset-0 h-full w-full overflow-visible"
      data-vfx={
        action === 'skill'
          ? skillId
          : `transform-${transformTo ?? (form === 1 ? 2 : form === 2 ? 3 : 1)}`
      }
      viewBox={`0 0 ${width} ${height}`}
      preserveAspectRatio="none"
    >
      <defs>
        <linearGradient id={id + '-cloud-dark'} x1="0" y1="0" x2="0" y2="1">
          <stop stopColor="#475569" />
          <stop offset=".45" stopColor="#1e293b" />
          <stop offset="1" stopColor="#0f172a" />
        </linearGradient>
        <radialGradient id={id + '-cloud-glow'}>
          <stop stopColor="#fef08a" stopOpacity=".85" />
          <stop offset=".55" stopColor="#f59e0b" stopOpacity=".32" />
          <stop offset="1" stopColor="#f59e0b" stopOpacity="0" />
        </radialGradient>
        <linearGradient id={id + '-sky-veil'} x1="0" y1="0" x2="0" y2="1">
          <stop stopColor="#0f172a" stopOpacity=".46" />
          <stop offset=".6" stopColor="#1e293b" stopOpacity=".18" />
          <stop offset="1" stopColor="#0f172a" stopOpacity="0" />
        </linearGradient>
        <linearGradient id={id + '-bolt-gold'} x1="0" y1="0" x2="0" y2="1">
          <stop stopColor="#ffffff" />
          <stop offset=".35" stopColor="#fef08a" />
          <stop offset=".75" stopColor="#facc15" />
          <stop offset="1" stopColor="#f59e0b" />
        </linearGradient>
        <radialGradient id={id + '-bolt-flash'}>
          <stop stopColor="#ffffff" stopOpacity=".95" />
          <stop offset=".4" stopColor="#fde047" stopOpacity=".65" />
          <stop offset="1" stopColor="#f59e0b" stopOpacity="0" />
        </radialGradient>
        <radialGradient id={id + '-haki-blast'}>
          <stop stopColor="#ffffff" stopOpacity=".9" />
          <stop offset=".35" stopColor="#f43f5e" stopOpacity=".65" />
          <stop offset=".75" stopColor="#1e1b4b" stopOpacity=".3" />
          <stop offset="1" stopColor="#1e1b4b" stopOpacity="0" />
        </radialGradient>
        <radialGradient id={id + '-nika-sun'}>
          <stop stopColor="#fef08a" stopOpacity=".42" />
          <stop offset=".5" stopColor="#c084fc" stopOpacity=".22" />
          <stop offset="1" stopColor="#c084fc" stopOpacity="0" />
        </radialGradient>
        <radialGradient id={id + '-steam-puff'}>
          <stop stopColor="#ffffff" stopOpacity=".85" />
          <stop offset=".65" stopColor="#e2e8f0" stopOpacity=".45" />
          <stop offset="1" stopColor="#cbd5e1" stopOpacity="0" />
        </radialGradient>
      </defs>

      {/* --- Gear 5: 手抓雷电 (Thunderclouds roll in -> Sky bolt strikes Luffy -> Hurls lightning down into ground explosion!) --- */}
      {action === 'skill' && skillId === 'luffy-g5-lightning' && (
        <LightningWeatherVfx
          id={id}
          cx={cx}
          headY={headY}
          bodyY={bodyY}
          floorY={floorY}
          width={width}
          height={height}
          dir={dir}
          t={t}
        />
      )}

      {/* --- Gear 5: 猿神枪 (Storm clouds + black-red Conqueror's Haki sky arcs + ground crater shockwave!) --- */}
      {action === 'skill' && skillId === 'luffy-g5-bajrang' && (
        <BajrangWeatherVfx
          id={id}
          cx={cx}
          headY={headY}
          floorY={floorY}
          width={width}
          height={height}
          dir={dir}
          t={t}
        />
      )}

      {/* --- Gear 5: 解放之鼓 (Sunrise glow + wide screen Drums of Liberation shockwave rings + 咚咚哒哒!) --- */}
      {action === 'skill' && skillId === 'luffy-g5-drums' && (
        <DrumsStageVfx id={id} cx={cx} bodyY={bodyY} t={t} />
      )}

      {/* --- Gear 5: 橡胶蹦床 (Real elastic rubberized viewport floor bending & snapping!) --- */}
      {action === 'skill' && skillId === 'luffy-g5-jump-rope' && (
        <RubberFloorVfx cx={cx} floorY={floorY} t={t} />
      )}

      {/* --- Gear 5: 卡通惊吓 (Radial manga shock lines & comic !?) --- */}
      {action === 'skill' && skillId === 'luffy-g5-toon-pop' && (
        <ToonShockVfx cx={cx} bodyY={bodyY} t={t} />
      )}

      {/* --- Gear 4: 猿王枪 / 群鸦炮 / 大蛇炮 / 狮子火箭炮 (Full-reach shockwave cannons & zigzag beams!) --- */}
      {action === 'skill' && skillId === 'luffy-g4-kong-gun' && (
        <DirectionalShockwaveVfx id={id} cx={cx} bodyY={bodyY} dir={dir} t={t} variant="kong" />
      )}
      {action === 'skill' && skillId === 'luffy-g4-kong-organ' && (
        <BarrageImpactVfx id={id} cx={cx} bodyY={bodyY} dir={dir} t={t} color="#f43f5e" />
      )}
      {action === 'skill' && skillId === 'luffy-g4-culverin' && (
        <CulverinTrailVfx id={id} cx={cx} bodyY={bodyY} dir={dir} t={t} />
      )}
      {action === 'skill' && skillId === 'luffy-g4-leo-bazooka' && (
        <DirectionalShockwaveVfx id={id} cx={cx} bodyY={bodyY} dir={dir} t={t} variant="leo" />
      )}

      {/* --- Form 1: 二档蒸汽 / 喷气乱打 / 三档象枪 / 橡胶大气球 / 大口啃肉 --- */}
      {action === 'skill' && skillId === 'luffy-g2-steam' && (
        <Gear2SteamStageVfx id={id} cx={cx} floorY={floorY} bodyY={bodyY} t={t} />
      )}
      {action === 'skill' && skillId === 'luffy-g2-jet-pistol' && (
        <BarrageImpactVfx id={id} cx={cx} bodyY={bodyY} dir={dir} t={t} color="#fb7185" />
      )}
      {action === 'skill' && skillId === 'luffy-g3-gigant-pistol' && (
        <DirectionalShockwaveVfx id={id} cx={cx} bodyY={bodyY} dir={dir} t={t} variant="elephant" />
      )}
      {action === 'skill' && skillId === 'luffy-g3-balloon' && (
        <BalloonWaveVfx cx={cx} bodyY={bodyY} floorY={floorY} t={t} />
      )}
      {action === 'skill' && skillId === 'luffy-eat-meat' && (
        <EatMeatSparklesVfx cx={cx} headY={headY} t={t} />
      )}

      {/* --- Three-stage Transform Weather & Awakening Auras --- */}
      {action === 'transform' && (
        <TransformStageVfx
          id={id}
          cx={cx}
          bodyY={bodyY}
          headY={headY}
          floorY={floorY}
          to={transformTo ?? (form === 1 ? 2 : form === 2 ? 3 : 1)}
          t={t}
        />
      )}
    </svg>
  );
});

function ThunderCloud({
  id,
  cx,
  cy,
  scale,
  fill,
  rimFlash,
}: {
  id: string;
  cx: number;
  cy: number;
  scale: number;
  fill: string;
  rimFlash: number;
}) {
  return (
    <g transform={`translate(${n2(cx)} ${n2(cy)}) scale(${n2(scale)})`}>
      <path
        d="M-122 20 C-152 20 -158 -14 -126 -24 C-118 -58 -72 -72 -38 -50 C-14 -82 46 -78 66 -46 C102 -56 140 -30 130 6 C152 14 144 36 112 36 L-106 36 C-130 36 -136 24 -122 20 Z"
        fill={fill}
        stroke={rimFlash > 0.14 ? '#fde047' : '#334155'}
        strokeOpacity={rimFlash > 0.14 ? 0.72 : 0.6}
        strokeWidth={n2(1.2 + rimFlash * 1.4)}
      />
      <path
        d="M-92 14 C-78 -6 -42 -12 -18 4 C4 -16 48 -14 68 8 C92 4 110 14 106 28 L-88 28 C-102 28 -102 18 -92 14 Z"
        fill="#0f172a"
        opacity=".42"
      />
      {rimFlash > 0.08 && (
        <ellipse
          cx="0"
          cy="10"
          rx="96"
          ry="28"
          fill={`url(#${id}-cloud-glow)`}
          opacity={n2(rimFlash * 0.85)}
        />
      )}
    </g>
  );
}

function LightningWeatherVfx({
  id,
  cx,
  headY,
  bodyY,
  floorY,
  width,
  height,
  dir,
  t,
}: {
  id: string;
  cx: number;
  headY: number;
  bodyY: number;
  floorY: number;
  width: number;
  height: number;
  dir: number;
  t: number;
}) {
  // Phase 1 (0..0.22): Dark storm sky & cumulonimbus thunderclouds roll in HIGH overhead
  // Phase 2 (0.20..0.46): Giant golden sky lightning strikes straight down from sky clouds into Luffy's hand!
  // Phase 3 (0.44..0.68): Caught bolt crackles & winds up in his grip
  // Phase 4 (0.66..0.98): Hurls blazing lightning diagonally down to smash the floor in an electric blast!
  const cloudIn = smooth(seg(t, 0, 0.22));
  const cloudOut = 1 - smooth(seg(t, 0.86, 1));
  const cloudAlpha = cloudIn * cloudOut;
  // Place storm clouds high in the upper sky (below top nav, clear of hero buttons & speech bubble)
  const cloudY = clamp(Math.min(height * 0.18, headY - 260), 76, Math.max(76, headY - 150));
  const cloudX = clamp(cx + dir * 28, 170, Math.max(170, width - 170));

  const strikeIn = seg(t, 0.2, 0.3);
  const strikeFade = 1 - seg(t, 0.44, 0.54);
  const strikeVis = strikeIn * strikeFade;
  const handX = cx + dir * 12;
  const handY = headY - 6;

  // Held crackling lightning charge while Luffy laughs & aims diagonally down (Frames 2-3: 0.44..0.68)
  const holdVis = seg(t, 0.42, 0.5) * (1 - seg(t, 0.66, 0.72));

  // Blazing hurled spear plunges diagonally from Luffy's hand to the floor (Frame 4: 0.62..0.78)
  const hurlP = easeOutCubic(seg(t, 0.62, 0.78));
  const impactP = seg(t, 0.68, 0.98);
  const impactX = clamp(cx + dir * Math.min(250, width * 0.28), 44, width - 44);
  const impactY = floorY - 6;

  const rimFlash = Math.max(
    strikeVis * (0.65 + 0.35 * Math.sin(t * 75)),
    holdVis * 0.4,
    impactP > 0 && impactP < 0.65 ? (1 - impactP / 0.65) * 0.95 : 0
  );

  return (
    <g data-weather="thunderstorm">
      {/* Subtle overhead storm sky veil so the sky noticeably darkens into thunderstorm weather */}
      {cloudAlpha > 0.02 && (
        <rect
          x="0"
          y="0"
          width={width}
          height={n2(Math.min(height * 0.48, cloudY + 210))}
          fill={`url(#${id}-sky-veil)`}
          opacity={n2(cloudAlpha * (0.85 + rimFlash * 0.15))}
        />
      )}

      {/* Rolling high-altitude dark storm cloud bank + slanting storm rain streaks */}
      {cloudAlpha > 0.02 && (
        <g opacity={n2(cloudAlpha * 0.95)}>
          <g stroke="#64748b" strokeWidth="1.3" strokeLinecap="round" opacity=".42">
            {[-110, -72, -32, 8, 48, 88, 122].map((dx, i) => {
              const drop = ((t * 4.5 + i * 0.19) % 1) * 145;
              const rx = cloudX + dx - drop * 0.22;
              const ry = cloudY + 28 + drop;
              return <line key={dx} x1={n2(rx)} y1={n2(ry)} x2={n2(rx - 5)} y2={n2(ry + 18)} />;
            })}
          </g>
          <ThunderCloud
            id={id}
            cx={cloudX - 96}
            cy={cloudY + 14}
            scale={0.74 * lerp(0.76, 1, cloudIn)}
            fill={`url(#${id}-cloud-dark)`}
            rimFlash={rimFlash * 0.65}
          />
          <ThunderCloud
            id={id}
            cx={cloudX + 102}
            cy={cloudY + 18}
            scale={0.7 * lerp(0.76, 1, cloudIn)}
            fill={`url(#${id}-cloud-dark)`}
            rimFlash={rimFlash * 0.65}
          />
          <ThunderCloud
            id={id}
            cx={cloudX}
            cy={cloudY}
            scale={1.04 * lerp(0.74, 1, cloudIn)}
            fill={`url(#${id}-cloud-dark)`}
            rimFlash={rimFlash}
          />
          {rimFlash > 0.2 && (
            <path
              d={`M${n2(cloudX - 68)} ${n2(cloudY - 6)} L${n2(cloudX - 24)} ${n2(cloudY + 6)} L${n2(cloudX + 12)} ${n2(cloudY - 4)} L${n2(cloudX + 64)} ${n2(cloudY + 8)}`}
              fill="none"
              stroke="#fef08a"
              strokeWidth="2.4"
              strokeLinecap="round"
              opacity={n2(rimFlash * 0.85)}
            />
          )}
        </g>
      )}

      {/* Sky-to-hand descending golden lightning bolt streaking all the way from the upper storm cloud */}
      {strikeVis > 0.03 && (
        <g data-vfx-part="sky-bolt" opacity={n2(strikeVis)}>
          {(() => {
            const sy = cloudY + 28;
            const d = `M${n2(cloudX)} ${n2(sy)} L${n2(lerp(cloudX, handX, 0.22) - 28)} ${n2(lerp(sy, handY, 0.22))} L${n2(lerp(cloudX, handX, 0.44) + 24)} ${n2(lerp(sy, handY, 0.44))} L${n2(lerp(cloudX, handX, 0.68) - 22)} ${n2(lerp(sy, handY, 0.68))} L${n2(lerp(cloudX, handX, 0.86) + 12)} ${n2(lerp(sy, handY, 0.86))} L${n2(handX)} ${n2(handY)}`;
            return (
              <>
                <path
                  d={d}
                  fill="none"
                  stroke="#92400e"
                  strokeWidth="16"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  opacity=".42"
                />
                <path
                  d={d}
                  fill="none"
                  stroke="#f59e0b"
                  strokeWidth="10.5"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  opacity=".78"
                />
                <path
                  d={d}
                  fill="none"
                  stroke={`url(#${id}-bolt-gold)`}
                  strokeWidth="5.2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
                <path
                  d={`M${n2(lerp(cloudX, handX, 0.44) + 24)} ${n2(lerp(sy, handY, 0.44))} L${n2(lerp(cloudX, handX, 0.56) + 56)} ${n2(lerp(sy, handY, 0.54))} L${n2(lerp(cloudX, handX, 0.62) + 46)} ${n2(lerp(sy, handY, 0.64))}`}
                  fill="none"
                  stroke="#f59e0b"
                  strokeWidth="4.5"
                  strokeLinecap="round"
                  opacity=".7"
                />
              </>
            );
          })()}
          <circle
            cx={n2(handX)}
            cy={n2(handY)}
            r={n2(34 * strikeVis)}
            fill={`url(#${id}-bolt-flash)`}
          />
        </g>
      )}

      {/* Crackling golden arcs dancing around Luffy while holding & aiming the rubbery lightning */}
      {holdVis > 0.03 && (
        <g
          fill="none"
          strokeLinecap="round"
          opacity={n2(holdVis * (0.75 + 0.25 * Math.sin(t * 85)))}
        >
          {[-1, 1].map((side) => {
            const sx = handX + side * 38;
            const sy = handY + 12;
            const d = `M${n2(handX)} ${n2(handY)} L${n2(sx - side * 12)} ${n2(sy - 14)} L${n2(sx)} ${n2(sy + 4)}`;
            return (
              <g key={side}>
                <path d={d} stroke="#b45309" strokeWidth="6" opacity=".68" />
                <path d={d} stroke="#fef08a" strokeWidth="2.6" />
              </g>
            );
          })}
        </g>
      )}

      {/* Hurled lightning spear plunging diagonally down to the floor */}
      {hurlP > 0.02 && impactP < 0.82 && (
        <g data-vfx-part="hurled-bolt" opacity={n2(1 - seg(impactP, 0.42, 0.82))}>
          {(() => {
            const x1 = lerp(handX, impactX, Math.max(0, hurlP - 0.62));
            const y1 = lerp(bodyY - 30, impactY, Math.max(0, hurlP - 0.62));
            const x2 = lerp(handX, impactX, hurlP);
            const y2 = lerp(bodyY - 30, impactY, hurlP);
            const mx1 = lerp(x1, x2, 0.33) + dir * 16;
            const my1 = lerp(y1, y2, 0.33) - 18;
            const mx2 = lerp(x1, x2, 0.66) - dir * 14;
            const my2 = lerp(y1, y2, 0.66) + 16;
            const d = `M${n2(x1)} ${n2(y1)} L${n2(mx1)} ${n2(my1)} L${n2(mx2)} ${n2(my2)} L${n2(x2)} ${n2(y2)}`;
            return (
              <>
                <path
                  d={d}
                  fill="none"
                  stroke="#92400e"
                  strokeWidth="16"
                  strokeLinecap="round"
                  opacity=".46"
                />
                <path
                  d={d}
                  fill="none"
                  stroke="#f59e0b"
                  strokeWidth="11"
                  strokeLinecap="round"
                  opacity=".82"
                />
                <path
                  d={d}
                  fill="none"
                  stroke={`url(#${id}-bolt-gold)`}
                  strokeWidth="5.6"
                  strokeLinecap="round"
                />
              </>
            );
          })()}
        </g>
      )}

      {/* High-contrast ground electric explosion & crater where the thrown lightning smashes! */}
      {impactP > 0.01 && impactP < 0.99 && (
        <g data-vfx-part="ground-blast" opacity={n2(1 - seg(impactP, 0.55, 0.99))}>
          <ellipse
            cx={n2(impactX)}
            cy={n2(impactY)}
            rx={n2(28 + easeOutCubic(impactP) * 76)}
            ry={n2(6 + easeOutCubic(impactP) * 14)}
            fill="#1e293b"
            opacity={n2(0.45 * (1 - impactP))}
          />
          <circle
            cx={n2(impactX)}
            cy={n2(impactY - 12)}
            r={n2(28 + easeOutCubic(impactP) * 86)}
            fill={`url(#${id}-bolt-flash)`}
          />
          <ellipse
            cx={n2(impactX)}
            cy={n2(impactY)}
            rx={n2(24 + easeOutCubic(impactP) * 126)}
            ry={n2(7 + easeOutCubic(impactP) * 24)}
            fill="none"
            stroke="#b45309"
            strokeWidth={n2(lerp(8, 2, impactP))}
            opacity=".78"
          />
          <ellipse
            cx={n2(impactX)}
            cy={n2(impactY)}
            rx={n2(24 + easeOutCubic(impactP) * 126)}
            ry={n2(7 + easeOutCubic(impactP) * 24)}
            fill="none"
            stroke="#fef08a"
            strokeWidth={n2(lerp(4.2, 1.1, impactP))}
          />
          {[-56, -24, 22, 54].map((dx, i) => {
            const d = `M${n2(impactX)} ${n2(impactY)} L${n2(impactX + dx * 0.55)} ${n2(impactY - 36 - (i % 2) * 22)} L${n2(impactX + dx * (0.9 + impactP * 0.7))} ${n2(impactY - 68 - impactP * 44)}`;
            return (
              <g key={dx} fill="none" strokeLinecap="round">
                <path d={d} stroke="#b45309" strokeWidth="6.2" opacity=".78" />
                <path d={d} stroke="#facc15" strokeWidth="3.2" />
                <path d={d} stroke="#ffffff" strokeWidth="1.4" />
              </g>
            );
          })}
        </g>
      )}
    </g>
  );
}

function BajrangWeatherVfx({
  id,
  cx,
  headY,
  floorY,
  width,
  height,
  dir,
  t,
}: {
  id: string;
  cx: number;
  headY: number;
  floorY: number;
  width: number;
  height: number;
  dir: number;
  t: number;
}) {
  const cloudAlpha = smooth(seg(t, 0, 0.22)) * (1 - smooth(seg(t, 0.86, 1)));
  const cloudY = clamp(Math.min(height * 0.18, headY - 250), 76, Math.max(76, headY - 150));
  const impactX = clamp(cx + dir * 110, 48, width - 48);
  const smashP = seg(t, 0.6, 0.96);
  const hakiArc = t > 0.18 && t < 0.88;

  return (
    <g data-weather="haki-storm">
      {cloudAlpha > 0.02 && (
        <g opacity={n2(cloudAlpha * 0.92)}>
          <rect
            x="0"
            y="0"
            width={width}
            height={n2(Math.min(height * 0.44, cloudY + 190))}
            fill={`url(#${id}-sky-veil)`}
            opacity=".75"
          />
          <ThunderCloud
            id={id}
            cx={clamp(cx + dir * 48, 160, Math.max(160, width - 160))}
            cy={cloudY}
            scale={0.98}
            fill={`url(#${id}-cloud-dark)`}
            rimFlash={smashP > 0 && smashP < 0.5 ? 0.85 : 0.25}
          />
        </g>
      )}
      {/* Crackling Black-Red Conqueror's Haki lightning arcs */}
      {hakiArc && (
        <g fill="none" strokeLinecap="round" opacity={n2(0.75 + 0.25 * Math.sin(t * 70))}>
          {[-1, 1].map((side) => {
            const sx = cx + dir * 34 + side * 62;
            const sy = headY - 38;
            const d = `M${n2(sx)} ${n2(sy - 32)} L${n2(sx - side * 24)} ${n2(sy - 4)} L${n2(sx + side * 12)} ${n2(sy + 14)} L${n2(cx + dir * 30)} ${n2(sy + 34)}`;
            return (
              <g key={side}>
                <path d={d} stroke="#0f172a" strokeWidth="5.5" />
                <path d={d} stroke="#f43f5e" strokeWidth="2.4" />
              </g>
            );
          })}
        </g>
      )}
      {/* Colossal ground smash shockwave */}
      {smashP > 0.01 && smashP < 0.99 && (
        <g opacity={n2(1 - smashP)}>
          <circle
            cx={n2(impactX)}
            cy={n2(floorY - 12)}
            r={n2(28 + easeOutCubic(smashP) * 110)}
            fill={`url(#${id}-haki-blast)`}
          />
          <ellipse
            cx={n2(impactX)}
            cy={n2(floorY - 4)}
            rx={n2(30 + easeOutCubic(smashP) * 155)}
            ry={n2(8 + easeOutCubic(smashP) * 28)}
            fill="none"
            stroke="#f43f5e"
            strokeWidth={n2(lerp(5, 0.9, smashP))}
          />
          <ellipse
            cx={n2(impactX)}
            cy={n2(floorY - 4)}
            rx={n2(18 + easeOutCubic(smashP) * 110)}
            ry={n2(5 + easeOutCubic(smashP) * 18)}
            fill="none"
            stroke="#fef08a"
            strokeWidth="2"
          />
        </g>
      )}
    </g>
  );
}

function DrumsStageVfx({ id, cx, bodyY, t }: { id: string; cx: number; bodyY: number; t: number }) {
  const glow = Math.sin(Math.PI * t);
  return (
    <g>
      <circle
        cx={n2(cx)}
        cy={n2(bodyY - 24)}
        r={n2(120 + glow * 60)}
        fill={`url(#${id}-nika-sun)`}
        opacity={n2(glow * 0.9)}
      />
      {[0, 1, 2, 3].map((i) => {
        const phase = (t * 3 + i / 4) % 1;
        return (
          <circle
            key={i}
            cx={n2(cx)}
            cy={n2(bodyY - 20)}
            r={n2(24 + easeOutCubic(phase) * 175)}
            fill="none"
            stroke={
              i % 2 === 0
                ? 'var(--pet-luffy-nika-gold, #fde047)'
                : 'var(--pet-luffy-nika-violet, #c084fc)'
            }
            strokeWidth={n2(lerp(3.2, 0.7, phase))}
            opacity={n2((1 - phase) * 0.85)}
          />
        );
      })}
      {[
        { ch: '咚', dx: -82, dy: -66, p: 0 },
        { ch: '咚', dx: 84, dy: -74, p: 0.25 },
        { ch: '哒', dx: -96, dy: 4, p: 0.5 },
        { ch: '哒', dx: 92, dy: -6, p: 0.75 },
      ].map((b, idx) => {
        const hop = Math.sin((t + b.p) * Math.PI * 8) * 10;
        return (
          <text
            key={idx}
            x={n2(cx + b.dx)}
            y={n2(bodyY + b.dy - hop)}
            fontSize="18"
            fontWeight="900"
            fill="var(--pet-luffy-nika-gold, #fde047)"
            stroke="var(--pet-luffy-g5-outline, #332255)"
            strokeWidth=".9"
            textAnchor="middle"
            opacity={n2(glow)}
          >
            {b.ch}
          </text>
        );
      })}
    </g>
  );
}

function RubberFloorVfx({ cx, floorY, t }: { cx: number; floorY: number; t: number }) {
  // Floor visibly stretches upward & snaps downward like a real cartoon rubber trampoline!
  const pull1 = Math.sin(Math.PI * seg(t, 0.04, 0.22)) * -22;
  const snap1 = Math.sin(Math.PI * seg(t, 0.44, 0.6)) * 16;
  const pull2 = Math.sin(Math.PI * seg(t, 0.54, 0.72)) * -18;
  const curve = pull1 + snap1 + pull2;
  const alpha = Math.sin(Math.PI * t);
  return (
    <g opacity={n2(alpha * 0.92)}>
      <path
        d={`M${n2(cx - 125)} ${n2(floorY - 2)} Q${n2(cx)} ${n2(floorY - 2 + curve)} ${n2(cx + 125)} ${n2(floorY - 2)}`}
        fill="none"
        stroke="var(--pet-luffy-nika-gold, #fde047)"
        strokeWidth="4.5"
        strokeLinecap="round"
      />
      <path
        d={`M${n2(cx - 95)} ${n2(floorY - 2)} Q${n2(cx)} ${n2(floorY - 2 + curve * 0.7)} ${n2(cx + 95)} ${n2(floorY - 2)}`}
        fill="none"
        stroke="#ffffff"
        strokeWidth="2"
        strokeLinecap="round"
      />
    </g>
  );
}

function ToonShockVfx({ cx, bodyY, t }: { cx: number; bodyY: number; t: number }) {
  const show = seg(t, 0.16, 0.3) * (1 - seg(t, 0.72, 0.88));
  if (show <= 0.02) return null;
  return (
    <g opacity={n2(show)}>
      {[0, 30, 60, 120, 150, 210, 240, 300, 330].map((deg) => {
        const rad = (deg * Math.PI) / 180;
        return (
          <line
            key={deg}
            x1={n2(cx + Math.cos(rad) * 58)}
            y1={n2(bodyY - 18 + Math.sin(rad) * 58)}
            x2={n2(cx + Math.cos(rad) * 96)}
            y2={n2(bodyY - 18 + Math.sin(rad) * 96)}
            stroke="var(--pet-luffy-nika-gold, #fde047)"
            strokeWidth="2.6"
            strokeLinecap="round"
          />
        );
      })}
      <text
        x={n2(cx - 64)}
        y={n2(bodyY - 76)}
        fontSize="22"
        fontWeight="900"
        fill="var(--pet-luffy-crimson, #e11d48)"
        stroke="var(--pet-luffy-g5-outline, #2b1a4d)"
        strokeWidth="1"
        paintOrder="stroke"
      >
        !
      </text>
      <text
        x={n2(cx + 58)}
        y={n2(bodyY - 78)}
        fontSize="22"
        fontWeight="900"
        fill="var(--pet-luffy-nika-gold, #d97706)"
        stroke="var(--pet-luffy-g5-outline, #2b1a4d)"
        strokeWidth="1"
        paintOrder="stroke"
      >
        ?
      </text>
    </g>
  );
}

function DirectionalShockwaveVfx({
  id,
  cx,
  bodyY,
  dir,
  t,
  variant,
}: {
  id: string;
  cx: number;
  bodyY: number;
  dir: number;
  t: number;
  variant: 'kong' | 'leo' | 'elephant';
}) {
  const start = variant === 'elephant' ? 0.54 : 0.38;
  const p = seg(t, start, 0.92);
  if (p <= 0.01 || p >= 0.99) return null;
  const travel = easeOutCubic(p) * (variant === 'elephant' ? 190 : 240);
  const bx = cx + dir * (48 + travel);
  const by = bodyY - 8;
  return (
    <g opacity={n2(1 - p)}>
      <circle cx={n2(bx)} cy={n2(by)} r={n2(22 + p * 44)} fill={`url(#${id}-haki-blast)`} />
      {[0, -28].map((offset, idx) => (
        <ellipse
          key={idx}
          cx={n2(bx + dir * offset)}
          cy={n2(by)}
          rx={n2(8 + p * 18)}
          ry={n2((variant === 'leo' ? 32 : 24) + p * 42)}
          fill="none"
          stroke={idx === 0 ? '#f43f5e' : '#ffffff'}
          strokeWidth={n2(lerp(4.2, 0.8, p))}
        />
      ))}
      {[-22, 0, 22].map((dy) => (
        <line
          key={dy}
          x1={n2(cx + dir * 32)}
          y1={n2(by + dy)}
          x2={n2(bx - dir * 12)}
          y2={n2(by + dy * 1.4)}
          stroke="#ffffff"
          strokeWidth="1.8"
          opacity=".65"
        />
      ))}
    </g>
  );
}

function BarrageImpactVfx({
  id,
  cx,
  bodyY,
  dir,
  t,
  color,
}: {
  id: string;
  cx: number;
  bodyY: number;
  dir: number;
  t: number;
  color: string;
}) {
  const active = seg(t, 0.18, 0.84);
  if (active <= 0.01 || active >= 0.99) return null;
  return (
    <g>
      {[0, 1, 2, 3, 4].map((i) => {
        const phase = (t * 6.5 + i * 0.23) % 1;
        const ix = cx + dir * (78 + i * 26 + phase * 36);
        const iy = bodyY - 32 + ((i * 29) % 62);
        return (
          <g key={i} opacity={n2((1 - phase) * 0.9)}>
            <circle
              cx={n2(ix)}
              cy={n2(iy)}
              r={n2(8 + phase * 22)}
              fill={`url(#${id}-steam-puff)`}
            />
            <ellipse
              cx={n2(ix)}
              cy={n2(iy)}
              rx={n2(5 + phase * 10)}
              ry={n2(11 + phase * 20)}
              fill="none"
              stroke={color}
              strokeWidth="2.2"
            />
          </g>
        );
      })}
    </g>
  );
}

function CulverinTrailVfx({
  id,
  cx,
  bodyY,
  dir,
  t,
}: {
  id: string;
  cx: number;
  bodyY: number;
  dir: number;
  t: number;
}) {
  const p = seg(t, 0.24, 0.88);
  if (p <= 0.01 || p >= 0.99) return null;
  const p0x = cx + dir * 40;
  const p0y = bodyY - 8;
  const p1x = cx + dir * 125;
  const p1y = bodyY - 8;
  const p2x = cx + dir * 125;
  const p2y = bodyY - 96;
  const p3x = cx + dir * 215;
  const p3y = bodyY - 96;
  const alpha = 1 - seg(p, 0.65, 1);
  return (
    <g opacity={n2(alpha)}>
      <path
        d={`M${n2(p0x)} ${n2(p0y)} L${n2(p1x)} ${n2(p1y)} L${n2(p2x)} ${n2(p2y)} L${n2(p3x)} ${n2(p3y)}`}
        fill="none"
        stroke="#f43f5e"
        strokeWidth="4"
        strokeDasharray="10 6"
      />
      {[
        [p1x, p1y],
        [p2x, p2y],
      ].map(([px, py], i) => (
        <circle
          key={i}
          cx={n2(px)}
          cy={n2(py)}
          r={n2(12 + p * 14)}
          fill="none"
          stroke="#facc15"
          strokeWidth="2.4"
        />
      ))}
      <circle cx={n2(p3x)} cy={n2(p3y)} r={n2(16 + p * 34)} fill={`url(#${id}-haki-blast)`} />
    </g>
  );
}

function Gear2SteamStageVfx({
  id,
  cx,
  floorY,
  bodyY,
  t,
}: {
  id: string;
  cx: number;
  floorY: number;
  bodyY: number;
  t: number;
}) {
  const steam = Math.sin(Math.PI * seg(t, 0.15, 0.94));
  if (steam <= 0.02) return null;
  return (
    <g opacity={n2(steam * 0.85)}>
      <ellipse
        cx={n2(cx)}
        cy={n2(floorY - 4)}
        rx={n2(36 + steam * 68)}
        ry={n2(8 + steam * 12)}
        fill="none"
        stroke="#fb7185"
        strokeWidth="2.2"
      />
      {[-54, -24, 18, 52].map((dx, i) => {
        const lift = ((t * 2.2 + i * 0.25) % 1) * 110;
        return (
          <circle
            key={dx}
            cx={n2(cx + dx)}
            cy={n2(bodyY + 24 - lift)}
            r={n2(14 + (i % 2) * 8)}
            fill={`url(#${id}-steam-puff)`}
            opacity={n2(1 - lift / 110)}
          />
        );
      })}
    </g>
  );
}

function BalloonWaveVfx({
  cx,
  bodyY,
  floorY,
  t,
}: {
  cx: number;
  bodyY: number;
  floorY: number;
  t: number;
}) {
  const p = seg(t, 0.25, 0.85);
  if (p <= 0.01 || p >= 0.99) return null;
  return (
    <g fill="none" opacity={n2(Math.sin(Math.PI * p) * 0.75)}>
      <circle
        cx={n2(cx)}
        cy={n2(bodyY)}
        r={n2(46 + Math.sin(p * Math.PI * 4) * 12)}
        stroke="#facc15"
        strokeWidth="2.2"
        strokeDasharray="8 6"
      />
      <ellipse cx={n2(cx)} cy={n2(floorY - 4)} rx="44" ry="8" stroke="#e2e8f0" strokeWidth="1.8" />
    </g>
  );
}

function EatMeatSparklesVfx({ cx, headY, t }: { cx: number; headY: number; t: number }) {
  const show = Math.sin(Math.PI * seg(t, 0.12, 0.88));
  if (show <= 0.02) return null;
  return (
    <g fill="#facc15" opacity={n2(show)}>
      {[
        { dx: -46, dy: -6, s: 1 },
        { dx: 48, dy: -16, s: 1.15 },
        { dx: -28, dy: -44, s: 0.85 },
        { dx: 34, dy: -48, s: 0.9 },
      ].map((sp, i) => {
        const bob = Math.sin(t * Math.PI * 8 + i) * 7;
        return (
          <path
            key={i}
            transform={`translate(${n2(cx + sp.dx)} ${n2(headY + sp.dy - bob)}) scale(${sp.s})`}
            d="M0 -8 L2.2 -2.2 L8 0 L2.2 2.2 L0 8 L-2.2 2.2 L-8 0 L-2.2 -2.2 Z"
          />
        );
      })}
    </g>
  );
}

function TransformStageVfx({
  id,
  cx,
  bodyY,
  headY,
  floorY,
  to,
  t,
}: {
  id: string;
  cx: number;
  bodyY: number;
  headY: number;
  floorY: number;
  to: PetFormId;
  t: number;
}) {
  const ring = seg(t, 0.2, 0.92);
  const flash = Math.sin(Math.PI * seg(t, 0.38, 0.66));
  const color = to === 3 ? '#fde047' : to === 2 ? '#f43f5e' : '#38bdf8';
  return (
    <g>
      {to === 3 && t > 0.15 && (
        <circle
          cx={n2(cx)}
          cy={n2(bodyY - 20)}
          r={n2(90 + t * 110)}
          fill={`url(#${id}-nika-sun)`}
          opacity={n2(1 - seg(t, 0.78, 1))}
        />
      )}
      {ring > 0.01 && ring < 0.99 && (
        <g fill="none" opacity={n2(1 - ring)}>
          <circle
            cx={n2(cx)}
            cy={n2(bodyY)}
            r={n2(24 + easeOutCubic(ring) * 160)}
            stroke={color}
            strokeWidth={n2(lerp(5, 0.9, ring))}
          />
          <ellipse
            cx={n2(cx)}
            cy={n2(floorY - 4)}
            rx={n2(28 + easeOutCubic(ring) * 145)}
            ry={n2(7 + easeOutCubic(ring) * 24)}
            stroke={color}
            strokeWidth="2.2"
          />
        </g>
      )}
      {to === 3 && t > 0.35 && t < 0.85 && (
        <g fill="none" strokeLinecap="round">
          {[-1, 1].map((side) => {
            const d = `M${n2(cx + side * 78)} ${n2(headY - 75)} L${n2(cx + side * 44)} ${n2(headY - 26)} L${n2(cx + side * 62)} ${n2(headY - 10)} L${n2(cx + side * 26)} ${n2(bodyY)}`;
            return (
              <g key={side}>
                <path d={d} stroke="#7c3aed" strokeWidth="5" />
                <path d={d} stroke="#fef08a" strokeWidth="2.4" />
              </g>
            );
          })}
        </g>
      )}
      {flash > 0.04 && (
        <circle
          cx={n2(cx)}
          cy={n2(bodyY - 12)}
          r={n2(34 + flash * 66)}
          fill={to === 3 ? '#ffffff' : color}
          opacity={n2(flash * 0.55)}
        />
      )}
    </g>
  );
}
