import { memo, useId } from 'react';
import type { PetActionId, PetCharacterRenderProps } from '../types';

// Both poses plant their soles at 74 in local coordinates. The outline fills
// the last half unit between the contact plane and the edge of the viewBox.
const POSE_FLOOR = 74;
const GROUND_Y = 77.5;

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

export const AstroBotSvg = memo(function AstroBotSvg({
  action,
  previousAction,
  direction,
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
  return (
    <svg
      viewBox="0 0 68 78"
      aria-hidden="true"
      className="site-pet-robot pointer-events-none h-full w-full overflow-visible"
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
        <linearGradient id={id + '-fire'} x2="0" y2="1">
          <stop stopColor="#fff5a0" />
          <stop offset=".45" stopColor="#ffb535" />
          <stop offset="1" stopColor="#ff6521" stopOpacity=".1" />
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
        <ellipse rx="30" ry="5" fill={paint('halo')} opacity={burning ? 0.9 : 0.22} />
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
                <path d="M0 0Q6 8 14 6L11 4Q19 5 23 0Z" fill={paint('fire')} />
                <path d="M0 0Q6 5 17 0Z" fill={paint('ice')} />
              </g>
            </g>
          ))}
      </g>

      <g
        className="site-pet-chassis"
        stroke="#293953"
        strokeWidth="1.25"
        style={squashX || squashY ? { transform: `scale(${scaleX}, ${scaleY})` } : undefined}
      >
        <g className="site-pet-pose" data-entry={poseEntry(action, previousAction)}>
          <g transform={`rotate(${tilt} 34 42) translate(0 ${GROUND_Y - POSE_FLOOR})`}>
            {action === 'walk' ? (
              <g transform={direction === 'left' ? 'translate(68 0) scale(-1 1)' : undefined}>
                <WalkingPose paint={paint} />
              </g>
            ) : action === 'dizzy' ? (
              <DizzyPose paint={paint} />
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
              <g transform="translate(0 11)" stroke="none">
                <g className="site-pet-flame">
                  <path d="M-6 0Q-8 9 0 24Q8 9 6 0Z" fill={paint('fire')} />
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
                  [-8, 0, 8].map((x, n) => (
                    <path
                      key={x}
                      className="site-pet-spark"
                      d={`M${x} 12v5`}
                      stroke={n === 1 ? '#fff' : '#ffbe48'}
                      strokeWidth="1.6"
                      style={{ animationDelay: `${-n * 0.09}s` }}
                    />
                  ))}
              </g>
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
