import type { SVGProps } from 'react'

/**
 * Geometric Philippine Peso (₱) icon matching Lucide icon sizing & stroke weight.
 */
export function PesoIcon({ className = 'h-4 w-4', ...props }: SVGProps<SVGSVGElement>) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={2.1}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      className={className}
      {...props}
    >
      <path d="M7 20V5h6a4.5 4.5 0 0 1 0 9H7" />
      <path d="M4.5 8.5h13" />
      <path d="M4.5 11.5h13" />
    </svg>
  )
}
