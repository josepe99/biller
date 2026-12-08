'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { ScanLine } from 'lucide-react'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle
} from '@/components/ui/dialog'
import { parseScannedCode } from '@/lib/utils/scan'

interface BarcodeScannerDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  /** Called once with the normalized code; the dialog closes itself afterwards. */
  onScan: (code: string) => void
}

/**
 * Camera scanner for barcodes (EAN/UPC/Code128/...) and QR codes.
 * Needs HTTPS or localhost for camera access. No permissions required in the app.
 * (USB/Bluetooth hardware scanners already work: they type into the focused input + Enter.)
 */
export function BarcodeScannerDialog({ open, onOpenChange, onScan }: BarcodeScannerDialogProps) {
  const videoRef = useRef<HTMLVideoElement>(null)
  const controlsRef = useRef<{ stop: () => void } | null>(null)
  const handledRef = useRef(false)
  const [error, setError] = useState<string | null>(null)
  const [devices, setDevices] = useState<MediaDeviceInfo[]>([])
  const [deviceId, setDeviceId] = useState<string | undefined>()

  const stop = useCallback(() => {
    controlsRef.current?.stop()
    controlsRef.current = null
  }, [])

  useEffect(() => {
    if (!open) return
    let cancelled = false
    handledRef.current = false
    setError(null)

    async function start() {
      if (!navigator.mediaDevices?.getUserMedia) {
        setError('La cámara no está disponible. Usa HTTPS o localhost.')
        return
      }
      try {
        const { BrowserMultiFormatReader } = await import('@zxing/browser')
        const reader = new BrowserMultiFormatReader(undefined, {
          delayBetweenScanAttempts: 80
        })
        const controls = await reader.decodeFromVideoDevice(
          deviceId,
          videoRef.current!,
          (result) => {
            if (!result || handledRef.current) return
            const code = parseScannedCode(result.getText())
            if (!code) return
            handledRef.current = true
            stop()
            onScan(code)
            onOpenChange(false)
          }
        )
        if (cancelled) {
          controls.stop()
          return
        }
        controlsRef.current = controls
        const cams = (await navigator.mediaDevices.enumerateDevices()).filter(
          (d) => d.kind === 'videoinput'
        )
        if (!cancelled) setDevices(cams)
      } catch (e: any) {
        if (cancelled) return
        setError(
          e?.name === 'NotAllowedError'
            ? 'Permiso de cámara denegado. Habilítalo en el navegador.'
            : e?.name === 'NotFoundError'
              ? 'No se encontró ninguna cámara.'
              : 'No se pudo iniciar la cámara.'
        )
      }
    }

    start()
    return () => {
      cancelled = true
      stop()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, deviceId])

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-[480px]">
        <DialogHeader>
          <DialogTitle>Escanear código</DialogTitle>
          <DialogDescription>
            Apunta la cámara al código de barras o QR del producto.
          </DialogDescription>
        </DialogHeader>
        <div className="relative aspect-video w-full overflow-hidden rounded-md bg-black">
          <video ref={videoRef} className="h-full w-full object-cover" muted playsInline />
          <div className="pointer-events-none absolute inset-x-8 top-1/2 h-0.5 -translate-y-1/2 bg-orange-500/80" />
        </div>
        {error && <p className="text-sm text-destructive">{error}</p>}
        {devices.length > 1 && (
          <select
            className="p-2 border rounded-md text-sm"
            value={deviceId ?? ''}
            onChange={(e) => setDeviceId(e.target.value || undefined)}
          >
            <option value="">Cámara predeterminada</option>
            {devices.map((d, idx) => (
              <option key={d.deviceId} value={d.deviceId}>
                {d.label || `Cámara ${idx + 1}`}
              </option>
            ))}
          </select>
        )}
      </DialogContent>
    </Dialog>
  )
}

interface ScanButtonProps {
  onScan: (code: string) => void
  className?: string
  disabled?: boolean
}

/** Button + dialog. Drop next to any search input. */
export function ScanButton({ onScan, className, disabled }: ScanButtonProps) {
  const [open, setOpen] = useState(false)
  return (
    <>
      <Button
        type="button"
        variant="outline"
        onClick={() => setOpen(true)}
        disabled={disabled}
        className={className}
        title="Escanear código de barras o QR"
        aria-label="Escanear código de barras o QR"
      >
        <ScanLine className="h-4 w-4" />
      </Button>
      <BarcodeScannerDialog open={open} onOpenChange={setOpen} onScan={onScan} />
    </>
  )
}
