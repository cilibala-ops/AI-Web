import { memo, useId } from 'react';
import type { PetCharacterRenderProps } from '../types';

export const AstroBotSvg = memo(function AstroBotSvg({
  action, direction, y, petHeight, progress, thrusterActive,
}: PetCharacterRenderProps) {
  const id = useId();
  const paint = (name: string) => `url(#${id}-${name})`;
  const shadow = 1 / (1 + y / 130);
  const crouch = action === 'jetpack' && progress < 0.2
    ? Math.min(1, progress / 0.1, (0.2 - progress) / 0.05) : 0;
  const energized = action === 'jetpack' || action === 'wave';

  return (
    <svg viewBox="0 0 68 78" aria-hidden="true" className="site-pet-robot pointer-events-none h-full w-full overflow-visible"
      data-action={action} data-direction={direction} strokeLinecap="round" strokeLinejoin="round">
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

      <g transform={`translate(34 ${74 + y * 78 / petHeight}) scale(${shadow})`} opacity={shadow}>
        <ellipse rx="26" ry="3.4" fill="#020817" opacity=".24" />
        <ellipse rx="18" ry="2" fill="#020817" opacity=".44" />
        <ellipse rx="30" ry="5" fill={paint('halo')} opacity={thrusterActive ? 0.9 : 0.22} />
      </g>

      <g className="site-pet-chassis" stroke="#293953" strokeWidth="1.25">
        {[25, 43].map((x, i) => (
          <g key={x} transform={`translate(${x} 61)`}>
            <g className={`site-pet-boot site-pet-side-${i}`}>
              {thrusterActive && (
                <g transform="translate(0 11)" stroke="none">
                  <g className="site-pet-flame">
                    <path d="M-6 0Q-8 9 0 24Q8 9 6 0Z" fill={paint('fire')} />
                    <path d="M-4.5 0Q-5 7 0 16Q5 7 4.5 0Z" fill={paint('ice')} />
                    <path d="M-2.5 0L0 9L2.5 0Z" fill="white" />
                  </g>
                  <circle className="site-pet-spark" cx="-4" cy="6" r="1" fill="#ffcf63" />
                  <circle className="site-pet-spark" cx="4" cy="10" r=".85" fill="#b2fcff" />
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
                  <rect x="-5" y="1" width="10" height="13" rx="5" transform="rotate(34)" fill={paint('shell')} />
                  <path d="M-9 5L-3 9" stroke="var(--accent)" strokeWidth="2" />
                  <circle cx="-8" cy="12" r="4" fill={paint('visor')} />
                  <path d="M-10 11L-9 10" stroke="#bccfe6" />
                </g>
              </g>
            ))}
            <path d="M19 48Q34 42 49 48L46 59Q44 64 34 64T22 59Z" fill={paint('shell')} />
            <path d="M24 48Q34 55 44 48" stroke="#687f9f" fill="none" />
            <circle cx="34" cy="55.5" r="5.4" fill={paint('visor')} />
            <path d="M34 52L35 54.5L38 55.5L35 56.5L34 59L33 56.5L30 55.5L33 54.5Z"
              fill="var(--accent)" stroke="none" />
            <path d="M25 56L26 58M42 58L43 56" stroke="#6e819f" />

            <g className="site-pet-head">
              <g className="site-pet-aerial">
                <path d="M31 14L27 5" strokeWidth="3" />
                <circle cx="27" cy="5" r="8" fill={paint('halo')} stroke="none"
                  className={energized ? 'site-pet-pulse site-pet-fast' : 'site-pet-pulse'} />
                <circle cx="27" cy="5" r="3.2" fill="var(--accent)" />
                <circle cx="26" cy="4" r="1.15" fill="white" stroke="none" />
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
                  {[26, 42].map(x => (
                    <g key={x} transform={`translate(${x} 30)`}>
                      {action === 'sleep' ? (
                        <path d="M-3 1H3" stroke="var(--site-pet-led)" strokeWidth="2" />
                      ) : action === 'wave' ? (
                        <>
                          <path d="M-3 1Q0 -6 3 1" fill="none" stroke="var(--site-pet-led)" strokeWidth="2.6" />
                          <ellipse cy="5" rx="4" ry="1.7" fill="#ff96b0" opacity=".84" />
                        </>
                      ) : action === 'jetpack' ? (
                        <path d="M0 -6L1.6 -1.6L5 0L1.6 1.6L0 6L-1.6 1.6L-5 0L-1.6 -1.6Z" fill="#efffff" />
                      ) : action === 'dragged' ? (
                        <circle r="3.6" fill="none" stroke="var(--site-pet-led)" strokeWidth="2.1" />
                      ) : (
                        <rect className="site-pet-blink" x="-2.6" y="-4.6" width="5.2" height="9.2" rx="2.6" />
                      )}
                    </g>
                  ))}
                  {action === 'dragged' ? <ellipse cx="34" cy="35" rx="1.7" ry="2" />
                    : <path d="M31.5 34Q34 37 36.5 34" fill="none" stroke="var(--site-pet-led)" strokeWidth="1.5" />}
                </g>
              </g>
            </g>
          </g>
        </g>
      </g>
      {action === 'sleep' && (
        <text x="45" y="12" className="site-pet-zzz" fontSize="11" fontWeight="bold" fill="var(--ink)">Zzz</text>
      )}
    </svg>
  );
});
