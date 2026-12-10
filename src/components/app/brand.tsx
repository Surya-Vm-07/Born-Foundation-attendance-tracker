import Link from "next/link";

/**
 * Wordmark placeholder. To use the official logo, drop it at /public/brand/logo.svg
 * and replace the <svg> below with <Image src="/brand/logo.svg" width={28} height={28} alt="" />.
 */
export function BrandMark({ href = "/" }: { href?: string }) {
  return (
    <Link href={href} className="flex items-center gap-2 font-semibold tracking-tight">
      <svg viewBox="0 0 32 32" className="size-7 shrink-0" aria-hidden>
        <rect width="32" height="32" rx="8" fill="currentColor" opacity="0.15" />
        <path d="M10 8h7.5a5 5 0 0 1 2.9 9.07A5.5 5.5 0 0 1 18 27h-8z M14 12v4h3.2a2 2 0 0 0 0-4z M14 19.5v4h3.7a2 2 0 0 0 0-4z" fill="currentColor" fillRule="evenodd" />
      </svg>
      <span className="leading-tight">
        Born Foundation
        <span className="block text-[11px] font-medium opacity-80">Attendance</span>
      </span>
    </Link>
  );
}
