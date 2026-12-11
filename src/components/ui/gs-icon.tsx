import * as React from 'react'
import { cn } from '@/lib/utils'

interface GsIconProps extends React.SVGProps<SVGSVGElement> {
  /** Draw a circle around the "Gs" (like a coin/badge). Plain text looks better in small buttons. */
  circled?: boolean
}

/**
 * Paraguayan guaraní sign ("Gs") as an icon: replaces the dollar-sign icons.
 * Sized with h-/w- classes and coloured with `currentColor`, exactly like a lucide icon.
 */
export function GsIcon({ circled = false, className, ...props }: GsIconProps) {
  return (
    <svg
      viewBox="0 0 24 24"
      className={cn('h-4 w-4 shrink-0', className)}
      fill="none"
      role="img"
      aria-label="Guaraníes"
      {...props}
    >
      {circled && <circle cx="12" cy="12" r="10.25" stroke="currentColor" strokeWidth="1.75" />}
      <text
        x="12"
        y={circled ? 15.6 : 17}
        textAnchor="middle"
        fontSize={circled ? 10.5 : 15}
        fontWeight={700}
        fill="currentColor"
        stroke="none"
        style={{ fontFamily: 'inherit' }}
      >
        Gs
      </text>
    </svg>
  )
}
