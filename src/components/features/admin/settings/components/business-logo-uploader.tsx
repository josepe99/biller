'use client'

import { useRef } from 'react'
import { ImageUp } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { LOGO } from '@/settings'

interface Props {
  /** Current logo URL (empty = app logo) */
  logo: string
  canEdit: boolean
  uploading: boolean
  onFile: (file: File) => void
}

/** Logo preview with a "change logo" button that opens the file picker. */
export function BusinessLogoUploader({ logo, canEdit, uploading, onFile }: Props) {
  const fileRef = useRef<HTMLInputElement>(null)
  return (
    <div className="flex items-center gap-3 lg:flex-col lg:items-start">
      <div className="flex h-24 w-24 items-center justify-center overflow-hidden rounded-lg border bg-muted/30">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={logo || LOGO} alt="Logo del negocio" className="max-h-full max-w-full object-contain" />
      </div>
      {canEdit && (
        <div className="space-y-1">
          <input
            ref={fileRef}
            type="file"
            accept="image/png,image/jpeg,image/webp,image/svg+xml"
            className="hidden"
            onChange={(e) => {
              const file = e.target.files?.[0]
              if (file) onFile(file)
              e.target.value = ''
            }}
          />
          <Button type="button" variant="outline" size="sm" disabled={uploading} onClick={() => fileRef.current?.click()}>
            <ImageUp className="mr-1 h-4 w-4" /> {uploading ? 'Subiendo…' : 'Cambiar logo'}
          </Button>
          <p className="text-xs text-muted-foreground">PNG, JPG, WEBP o SVG · máx. 5 MB</p>
        </div>
      )}
    </div>
  )
}
