/**
 * Brand primitives for the public site (homepage, legal pages, auth screens).
 *
 * The contact details live here once so the header, footer, CTAs and floating support links can
 * never disagree about how to reach the business. The WhatsApp line is the one contact route the
 * business actually operates today; the support email is editable per deployment through the
 * landing CMS and is passed in where it is shown.
 */

export const SUPPORT_PHONE_DISPLAY = "+254 703 605 266";
export const SUPPORT_WHATSAPP_NUMBER = "254703605266";

export function whatsappLink(message: string): string {
  return `https://wa.me/${SUPPORT_WHATSAPP_NUMBER}?text=${encodeURIComponent(message)}`;
}

/** Option B — Hex-Grid Network Core mark for MashupHost (Indigo -> Cyan gradient). */
export function LogoMark({ size = 32, className = "" }: { size?: number; className?: string }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 96 96"
      fill="none"
      aria-hidden="true"
      className={className}
    >
      <defs>
        <linearGradient id="mhHexMark" x1="12" y1="8" x2="84" y2="88" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#4F46E5" />
          <stop offset="100%" stopColor="#06B6D4" />
        </linearGradient>
      </defs>
      <polygon points="48,6 84,27 84,69 48,90 12,69 12,27" fill="url(#mhHexMark)" />
      <path
        d="M48 20V48M48 48L72 62M48 48L24 62"
        stroke="#FFFFFF"
        strokeWidth="5"
        strokeLinecap="round"
        opacity="0.95"
      />
      <circle cx="48" cy="48" r="9.5" fill="#FFFFFF" />
      <circle cx="48" cy="48" r="4" fill="#4F46E5" />
    </svg>
  );
}

export function Logo({ inverted = false, className = "" }: { inverted?: boolean; className?: string }) {
  return (
    <span className={`inline-flex items-center gap-2.5 ${className}`}>
      <LogoMark />
      <span
        className={`text-[1.2rem] font-bold tracking-[-0.02em] ${inverted ? "text-white" : "text-slate-950"}`}
      >
        Mashup
        <span className="bg-gradient-to-r from-indigo-500 to-cyan-500 bg-clip-text text-transparent">
          Host
        </span>
      </span>
    </span>
  );
}
