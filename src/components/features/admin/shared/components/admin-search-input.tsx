'use client'

import { useEffect, useRef, useState } from 'react'
import { Loader2, Search, X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { useUrlParams } from '../use-url-params'

const SEARCH_DEBOUNCE_MS = 400

export interface AdminSearchProps {
  /** Current `?search=` value (read by the server page) */
  value: string
  placeholder?: string
  /** URL param name (default `search`) */
  param?: string
}

/** Search-as-you-type box: writes `?search=` to the URL after a short pause and resets to page 1. */
export function AdminSearchInput({ value, placeholder = 'Buscar...', param = 'search' }: AdminSearchProps) {
  const { setParams, pending } = useUrlParams()
  const [text, setText] = useState(value)
  const firstRender = useRef(true)

  // Back/forward navigation changes the URL value: show it
  useEffect(() => setText(value), [value])

  useEffect(() => {
    if (firstRender.current) {
      firstRender.current = false
      return
    }
    if (text.trim() === value.trim()) return
    const timer = setTimeout(() => setParams({ [param]: text.trim() }), SEARCH_DEBOUNCE_MS)
    return () => clearTimeout(timer)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [text])

  return (
    <div className="relative min-w-[13.75rem] flex-1">
      <Search className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
      <Input
        aria-label={placeholder}
        placeholder={placeholder}
        value={text}
        onChange={(e) => setText(e.target.value)}
        className="h-9 pl-8 pr-8"
      />
      {pending ? (
        <Loader2 className="absolute right-2.5 top-1/2 h-4 w-4 -translate-y-1/2 animate-spin text-muted-foreground" />
      ) : (
        text && (
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className="absolute right-1 top-1/2 h-7 w-7 -translate-y-1/2"
            aria-label="Limpiar búsqueda"
            onClick={() => {
              setText('')
              setParams({ [param]: null })
            }}
          >
            <X className="h-4 w-4" />
          </Button>
        )
      )}
    </div>
  )
}
