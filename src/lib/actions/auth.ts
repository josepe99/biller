'use server'

import { getUserPermissions } from '@/lib/utils/permissions'
import { prisma, runAsSessionCompany } from '@/lib/prisma'
import type { Session } from '@/lib/types'
import { SessionController } from '@/lib/controllers/session.controller'
import { loginUser, invalidateSession } from '@/lib/utils/auth'
import type { LoginRequest, LoginResponse } from '@/lib/types'
import type { AuthUser } from '@/lib/types'
import { cookies } from 'next/headers'
import { AuthController } from '../controllers/auth.controller'
import { getInactivityConfig } from '../services/inactivity.service'
import {
  SESSION_COOKIE_MAX_AGE_S,
  SESSION_DURATION_MS,
  SESSION_REFRESH_AFTER_MS
} from '../constants/session'

const SESSION_COOKIE_NAME = 'sessionId'
const COOKIE_MAX_AGE = SESSION_COOKIE_MAX_AGE_S

async function setSessionCookie(sessionId: string) {
  const cookieStore = await cookies()
  cookieStore.set(SESSION_COOKIE_NAME, sessionId, {
    httpOnly: true,
    // Only mark Secure when actually served over HTTPS (plain-HTTP LAN/dev would drop it)
    secure: process.env.COOKIE_SECURE === 'true',
    sameSite: 'lax',
    maxAge: COOKIE_MAX_AGE,
    path: '/'
  })
}

/**
 * Server action for user login
 */
export async function loginAction(email: string, password: string): Promise<LoginResponse> {
  try {
    if (!email || !password) {
      return { success: false, error: 'Correo electrónico y contraseña son requeridos' }
    }

    // Login user
    const loginResult = await loginUser(
      { email, password } as LoginRequest,
      undefined, // userAgent not available in server actions
      'server-action' // IP placeholder for server actions
    )

    if (!loginResult.success || !loginResult.session) {
      return loginResult
    }

    // Set session cookie
    await setSessionCookie(loginResult.session.id)

    return {
      success: true,
      session: loginResult.session,
      user: loginResult.user,
    };
  } catch (error) {
    console.error('Login action error:', error)
    return { success: false, error: 'Internal server error' }
  }
}

/**
 * Server action for user logout
 */
export async function logoutAction(): Promise<{ success: boolean }> {
  try {
    const cookieStore = await cookies()
    const sessionId = cookieStore.get(SESSION_COOKIE_NAME)?.value

    if (sessionId) {
      // Invalidate the session in the database
      await runAsSessionCompany(sessionId, () => invalidateSession(sessionId))
    }

    // Clear the session cookie
    cookieStore.delete(SESSION_COOKIE_NAME)

    return { success: true }
  } catch (error) {
    console.error('Logout action error:', error)
    return { success: false }
  }
}

export async function getSessionByIdAction(sessionId: string): Promise<{ success: boolean; user?: AuthUser; error?: string }> {
  return runAsSessionCompany(sessionId, async () => {
    try {
      if (!sessionId) {
        return { success: false, error: 'Session ID is required' }
      }

      const sessionController = new SessionController()
      const session = await sessionController.getById(sessionId)

      if (!session || !session.userId) {
        return { success: false, error: 'Session not found or expired' }
      }

    // Obtener usuario
    // Si necesitas retornar el usuario, implementa aquí la lógica, pero sin permisos
    return { success: false, error: 'Not implemented' }
    } catch (error) {
      console.error('Error getting session:', error)
      return { success: false, error: 'Internal server error' }
    }
  })
}

/**
 * Server action for validating session
 */
export async function validateSessionAction(sessionId: string): Promise<{ success: boolean; user?: AuthUser; sessionExtended?: boolean; error?: string }> {
  return runAsSessionCompany(sessionId, async () => {
    try {
      if (!sessionId) {
        return { success: false, error: 'Session ID is required' }
      }

      const sessionController = new SessionController()
      const session = await sessionController.getById(sessionId)

      if (!session || !session.userId) {
        return { success: false, error: 'Session not found or expired' }
      }

      // Fetch user
      const { UserController } = await import('@/lib/controllers/user.controller')
      const userController = new UserController()
      const userResult = await userController.getById(session.userId)
      if (!userResult.success || !userResult.data) {
        return { success: false, error: 'User not found' }
      }

      // Inactivity timeout (configurable in Admin > Configuraciones)
      const inactivity = await getInactivityConfig()
      if (inactivity.enabled) {
        const lastActivity = (session as any).lastActivityAt ?? (session as any).createdAt
        if (lastActivity && Date.now() - new Date(lastActivity).getTime() > inactivity.timeoutMinutes * 60_000) {
          return { success: false, error: 'Sesión cerrada por inactividad' }
        }
      }

      // Sliding session: renew server-side expiry and the cookie once refreshBefore has passed
      const now = Date.now()
      if (!session.refreshBefore || new Date(session.refreshBefore).getTime() <= now) {
        await sessionController.extendSession(
          sessionId,
          new Date(now + SESSION_DURATION_MS),
          new Date(now + SESSION_REFRESH_AFTER_MS)
        )
        await setSessionCookie(sessionId)
      }

      // Map user to AuthUser type
      const user = userResult.data as any
      const authUser = {
        id: user.id,
        name: user.name,
        email: user.email,
        role: user.role,
      }

      return { success: true, user: authUser }
    } catch (error) {
      console.error('Error validating session:', error)
      return { success: false, error: 'Internal server error' }
    }
  })
}

/**
 * Server action for extending session
 */
export async function extendSessionAction(sessionId: string): Promise<{ success: boolean; error?: string }> {
  return runAsSessionCompany(sessionId, async () => {
    try {
      if (!sessionId) {
        return { success: false, error: 'Session ID is required' }
      }

      const newExpiresAt = new Date(Date.now() + SESSION_DURATION_MS)
      const refreshBefore = new Date(Date.now() + SESSION_REFRESH_AFTER_MS)

      const sessionController = new SessionController()
      await sessionController.extendSession(sessionId, newExpiresAt, refreshBefore)

      return { success: true }
    } catch (error) {
      console.error('Error extending session:', error)
      return { success: false, error: 'Internal server error' }
    }
  })
}

export async function getPermissionsBySessionIdAction(sessionId: string): Promise<string[]> {
  return runAsSessionCompany(sessionId, async () => {
    const authController = new AuthController()
    return authController.getPermissionsBySessionId(sessionId)
  })
}