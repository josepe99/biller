import { NextRequest, NextResponse } from 'next/server'

// Define public routes that don't require authentication
const publicRoutes = [
  '/login',
  '/register',
  '/unauthorized',
  // Offline till: a static page without data; the device key and its cashier are checked by /api/sync.
  '/caja',
  // Local edge servers authenticate with an API key (Bearer + X-Edge-Id), not with a session cookie;
  // every /api/sync route checks it itself (src/lib/sync/edge-auth.ts).
  '/api/sync',
  // AI clients authenticate with a personal key (Bearer), checked by the route (src/lib/mcp).
  '/api/mcp'
]

export async function middleware(request: NextRequest) {
  const { pathname } = request.nextUrl

  // Skip middleware for static files and Next.js internals
  if (
    pathname.startsWith('/_next/') ||
    pathname.startsWith('/api/_next/') ||
    pathname.includes('.')
  ) {
    return NextResponse.next()
  }

  // Check if route is public
  const isPublicRoute = publicRoutes.some(route => 
    pathname === route || pathname.startsWith(route + '/')
  )

  if (isPublicRoute) {
    return NextResponse.next()
  }

  // Check if sessionId exists in cookies
  const sessionId = request.cookies.get('sessionId')?.value

  // If no sessionId, redirect to login (remembering where the user wanted to go)
  if (!sessionId) {
    const loginUrl = new URL('/login', request.url)
    // Keep the query too, so shared links like /?sale=001-001-0000012 survive the login
    const target = pathname + request.nextUrl.search
    if (target !== '/') {
      loginUrl.searchParams.set('redirect', target)
    }
    return NextResponse.redirect(loginUrl)
  }

  // If sessionId exists, allow access
  return NextResponse.next()
}

export const config = {
  matcher: [
    /*
     * Match all request paths except for the ones starting with:
     * - _next/static (static files)
     * - _next/image (image optimization files)
     * - favicon.ico (favicon file)
     * - public folder
     */
    '/((?!_next/static|_next/image|favicon.ico|public|.*\\..*$).*)',
  ],
}
