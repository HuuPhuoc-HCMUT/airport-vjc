// Same artwork as public/logo.svg, inline so the wordmark follows the header's text colour.
export default function Logo({ size = 36 }: { size?: number }) {
  return (
    <span className="logo" aria-label="VJ TurnSync">
      <svg width={size} height={size} viewBox="0 0 128 128" aria-hidden="true">
        <rect width="128" height="128" rx="28" fill="#0b2a4a" stroke="#ffc20e" strokeWidth="3" />
        <g fill="none" stroke="#ffc20e" strokeWidth="7" strokeLinecap="round">
          <path d="M20.77 48.27 A46 46 0 0 1 107.23 48.27" />
          <path d="M107.23 79.73 A46 46 0 0 1 20.77 79.73" />
        </g>
        <g fill="#ffc20e"><path d="M110.31 56.73 L113.81 45.88 L100.65 50.66 Z" /><path d="M17.69 71.27 L14.19 82.12 L27.35 77.34 Z" /></g>
        <g transform="translate(64 64) rotate(45) translate(-28 -28) scale(.56)" fill="#fff">
          <path d="M50 8 C53 8 55 14 55 22 L55 42 L92 62 L92 69 L55 58 L55 78 L66 87 L66 92 L50 88 L34 92 L34 87 L45 78 L45 58 L8 69 L8 62 L45 42 L45 22 C45 14 47 8 50 8 Z" />
        </g>
      </svg>
      <b>VJ <span>TurnSync</span></b>
    </span>
  );
}
