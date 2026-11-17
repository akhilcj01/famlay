/**
 * The Famlay mark: two bet slips fanned like a parlay, the front one carrying an F. "Stealth"
 * colours: dark slip, teal outline and letter, teal slip behind. Pure SVG with fixed colours, so
 * it renders the same in the header, the share image and the generated app icons.
 */
export const LOGO = { tile: "#070d10", slip: "#0c1f25", ink: "#19d3c5" } as const;

const BACK = "M22 9H46a2 2 0 0 1 2 2V55l-4.67-4-4.67 4-4.66-4-4.67 4-4.66-4L20 55V11a2 2 0 0 1 2-2z";
const FRONT = "M18 9H42a2 2 0 0 1 2 2V55l-4.67-4-4.67 4-4.66-4-4.67 4-4.66-4L16 55V11a2 2 0 0 1 2-2z";
const LETTER = "M0 0H22L19.5 7H8V11H14.5L18 14.2L14.5 17.5H8V26H0z";

export function LogoMark({ size = 28, tile = false }: { size?: number; tile?: boolean }) {
  return (
    <svg width={size} height={size} viewBox="0 0 64 64" aria-hidden="true" focusable="false">
      {tile && <rect width="64" height="64" rx="15" fill={LOGO.tile} />}
      <g transform="rotate(11 32 34)">
        <path d={BACK} fill={LOGO.ink} />
      </g>
      <g transform="rotate(-9 32 34)">
        <path d={FRONT} fill={LOGO.slip} stroke={LOGO.ink} strokeWidth="1.4" strokeLinejoin="round" />
        <g transform="translate(24.5,14) skewX(-10) scale(0.62)">
          <path d={LETTER} fill={LOGO.ink} />
        </g>
        <path d="M21 37.5h18M21 44h12" fill="none" stroke={LOGO.ink} strokeWidth="2.4" strokeLinecap="round" opacity="0.55" />
      </g>
    </svg>
  );
}
