'use client'

import { useEffect, useState } from 'react'
import { Eye, EyeOff } from 'lucide-react'
import { ThemeToggle } from '@/components/theme-toggle'
import { sessionManager } from '@/lib/utils/session-manager'
import Image from 'next/image'
import { LOGO } from '@/settings'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { loginAction } from '@/lib/actions/auth'
import { setSessionCookie, clearSessionCookie } from '@/lib/utils/client-cookies'

export function LoginForm() {
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [showPassword, setShowPassword] = useState(false)
  const [error, setError] = useState('')
  const [isLoading, setIsLoading] = useState(false)
  const [checkingSession, setCheckingSession] = useState(true)
  const [inactive, setInactive] = useState(false)

  useEffect(() => {
    setInactive(new URLSearchParams(window.location.search).get('reason') === 'inactive')
  }, [])

  // Already logged in? Skip the form and go straight to the app.
  useEffect(() => {
    let cancelled = false
    const redirectTo = new URLSearchParams(window.location.search).get('redirect') || '/'

    async function checkExistingSession() {
      if (!sessionManager.hasSession()) {
        setCheckingSession(false)
        return
      }
      const result = await sessionManager.validateSession()
      if (cancelled) return
      if (result.success) {
        window.location.replace(redirectTo)
      } else {
        // Stale session: clear it so the form shows and the cookie doesn't linger
        sessionManager.clearSession()
        clearSessionCookie()
        setCheckingSession(false)
      }
    }
    checkExistingSession()
    return () => {
      cancelled = true
    }
  }, [])

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    setError('')
    setIsLoading(true)

    try {
      // Call server action
      const result = await loginAction(email, password)

      if (result.success && result.session && result.user) {
        // Save session ID to localStorage
        localStorage.setItem('sessionId', result.session.id)

        // Save user data to localStorage
        localStorage.setItem('user', JSON.stringify(result.user))

        // Set session cookie for middleware compatibility
        // This is crucial because server actions don't set cookies properly for immediate use
        setSessionCookie(result.session.id)

        // Get redirect URL from query params or default to home
        const urlParams = new URLSearchParams(window.location.search)
        const redirectTo = urlParams.get('redirect') || '/'

        // Use window.location.href for full page refresh to ensure auth state is updated
        window.location.href = redirectTo
      } else {
        setError(result.error || 'Algó salió mal. Por favor, inténtalo de nuevo.')
      }
    } catch (err) {
      console.error('Login error:', err)
      setError('Ocurrió un error. Por favor, inténtalo de nuevo.')
    } finally {
      setIsLoading(false)
    }
  }

  if (checkingSession) {
    return (
      <div className="flex items-center justify-center min-h-dvh bg-gradient-to-br from-blue-50 dark:from-slate-900 to-indigo-100 dark:to-slate-800">
        <div className="animate-spin rounded-full h-10 w-10 border-b-2 border-blue-600" />
      </div>
    )
  }

  return (
    <div className="relative flex items-center justify-center min-h-dvh p-4 bg-gradient-to-br from-blue-50 dark:from-slate-900 to-indigo-100 dark:to-slate-800">
      <ThemeToggle className="absolute right-4 top-4" />
      <Card className="w-full max-w-md shadow-lg">
        <CardHeader className="text-center">
          <div className="mx-auto mb-4 flex h-16 w-16 items-center justify-center rounded-full bg-blue-100 dark:bg-blue-500/20">
            <Image
              src={LOGO}
              alt="Logo Biller"
              width={32}
              height={32}
              className="h-8 w-8 rounded object-contain"
              priority
            />
          </div>
          <CardTitle className="text-2xl">Biller</CardTitle>
          <CardDescription>
            Ingresa tus credenciales para acceder al sistema
          </CardDescription>
        </CardHeader>
        <CardContent>
          <form onSubmit={handleSubmit} className="space-y-4">
            {!error && inactive && (
              <Alert>
                <AlertDescription>
                  Tu sesión se cerró por inactividad. Inicia sesión nuevamente.
                </AlertDescription>
              </Alert>
            )}
            {error && (
              <Alert variant="destructive">
                <AlertDescription>{error}</AlertDescription>
              </Alert>
            )}
            
            <div className="space-y-2">
              <Label htmlFor="email">Email</Label>
              <Input
                id="email"
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="Ingrese su correo electrónico "
                required
                disabled={isLoading}
                className="h-11"
              />
            </div>
            
            <div className="space-y-2">
              <Label htmlFor="password">Contraseña</Label>
              <div className="relative">
                <Input
                  id="password"
                  type={showPassword ? 'text' : 'password'}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Ingrese su contraseña"
                  required
                  disabled={isLoading}
                  className="h-11 pr-11"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((prev) => !prev)}
                  disabled={isLoading}
                  aria-label={showPassword ? 'Ocultar contraseña' : 'Mostrar contraseña'}
                  aria-pressed={showPassword}
                  className="absolute inset-y-0 right-0 flex w-11 items-center justify-center text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring rounded-r-md disabled:opacity-50"
                >
                  {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>
            </div>
            
            <Button 
              type="submit" 
              className="w-full h-11" 
              disabled={isLoading}
            >
              {isLoading ? 'Iniciando sesión...' : 'Iniciar Sesión'}
            </Button>
          </form>
        </CardContent>
      </Card>
    </div>
  )
}
