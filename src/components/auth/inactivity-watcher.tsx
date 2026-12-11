'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { useAuth } from '@/components/auth/auth-provider'
import { useCashRegister } from '@/components/checkout/CashRegisterContext'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle
} from '@/components/ui/dialog'
import {
  getInactivityConfigAction,
  logoutForInactivityAction,
  touchSessionAction
} from '@/lib/actions/inactivity'
import type { InactivityConfig } from '@/lib/constants/inactivity'
import { clearSessionCookie } from '@/lib/utils/client-cookies'

const ACTIVITY_EVENTS = ['mousemove', 'mousedown', 'keydown', 'touchstart', 'scroll', 'click'] as const
const HEARTBEAT_MS = 60_000

/**
 * Logs the user out (and closes their open cash register, if configured) after the idle
 * time set in Admin > Configuraciones. Shows a countdown warning first.
 * The server runs the same check every minute, so it also applies when the tab is closed.
 */
export function InactivityWatcher() {
  const { sessionId, clearAuth } = useAuth()
  const { setCashRegister } = useCashRegister()
  const [config, setConfig] = useState<InactivityConfig | null>(null)
  const [secondsLeft, setSecondsLeft] = useState<number | null>(null)

  const lastActivity = useRef(Date.now())
  const lastHeartbeat = useRef(0)
  const hasNewActivity = useRef(false)
  const warningShown = useRef(false)
  const loggingOut = useRef(false)

  useEffect(() => {
    if (!sessionId) return
    getInactivityConfigAction().then(setConfig).catch(() => setConfig(null))
  }, [sessionId])

  const logout = useCallback(async () => {
    if (loggingOut.current) return
    loggingOut.current = true
    try {
      await logoutForInactivityAction(sessionId ?? undefined)
    } catch (error) {
      console.error('Inactivity logout error:', error)
    }
    setCashRegister(null)
    clearAuth()
    clearSessionCookie()
    window.location.href = '/login?reason=inactive'
  }, [sessionId, clearAuth, setCashRegister])

  const stayConnected = useCallback(() => {
    lastActivity.current = Date.now()
    warningShown.current = false
    hasNewActivity.current = false
    lastHeartbeat.current = Date.now()
    setSecondsLeft(null)
    if (sessionId) touchSessionAction(sessionId).catch(() => {})
  }, [sessionId])

  useEffect(() => {
    if (!sessionId || !config?.enabled) return

    const onActivity = () => {
      if (warningShown.current) return // must confirm explicitly once the warning is up
      lastActivity.current = Date.now()
      hasNewActivity.current = true
    }
    ACTIVITY_EVENTS.forEach((e) => window.addEventListener(e, onActivity, { passive: true }))

    const timeoutMs = config.timeoutMinutes * 60_000
    const warningMs = Math.min(config.warningSeconds * 1000, timeoutMs / 2)

    const tick = () => {
      if (loggingOut.current) return
      const now = Date.now()
      const idle = now - lastActivity.current

      if (idle >= timeoutMs) {
        void logout()
        return
      }
      if (warningMs > 0 && idle >= timeoutMs - warningMs) {
        warningShown.current = true
        setSecondsLeft(Math.max(1, Math.ceil((timeoutMs - idle) / 1000)))
        return
      }
      if (hasNewActivity.current && now - lastHeartbeat.current >= HEARTBEAT_MS) {
        hasNewActivity.current = false
        lastHeartbeat.current = now
        touchSessionAction(sessionId).catch(() => {})
      }
    }

    const interval = setInterval(tick, 1000)
    // Phones/laptops that slept: re-evaluate immediately when the tab comes back.
    document.addEventListener('visibilitychange', tick)

    return () => {
      clearInterval(interval)
      document.removeEventListener('visibilitychange', tick)
      ACTIVITY_EVENTS.forEach((e) => window.removeEventListener(e, onActivity))
    }
  }, [sessionId, config, logout])

  return (
    <Dialog open={secondsLeft !== null} onOpenChange={() => {}}>
      <DialogContent className="sm:max-w-[26.25rem]" onInteractOutside={(e) => e.preventDefault()}>
        <DialogHeader>
          <DialogTitle>¿Sigues ahí?</DialogTitle>
          <DialogDescription>
            Por inactividad, la sesión se cerrará en <strong>{secondsLeft}</strong> segundos
            {config?.autoCloseCashRegister ? ' y la caja abierta se cerrará automáticamente' : ''}.
          </DialogDescription>
        </DialogHeader>
        <DialogFooter className="gap-2 sm:gap-0">
          <Button variant="outline" onClick={() => void logout()}>
            Cerrar sesión ahora
          </Button>
          <Button className="bg-orange-500 hover:bg-orange-600 text-white" onClick={stayConnected}>
            Seguir conectado
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
