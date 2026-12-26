import { PrismaClient } from "@prisma/client";
import { explicitCompanyId, fallbackCompanyId, runAsCompany } from "./tenant/context";
import { createTenantClient } from "./tenant/scope";
import { subscriptionCancelled } from "./plans/errors";
import { isActiveStatus } from "./plans/plans";

const globalForPrisma = globalThis as unknown as {
  prisma: PrismaClient | undefined;
  sessionCompanies: Map<string, string> | undefined;
};

/**
 * Client WITHOUT company filtering. Only for what happens before a company is known (login, session,
 * local server authentication) or spans all of them. tests/unit/tenant-guard.test.ts lists who may use it.
 */
export const unscopedPrisma =
  globalForPrisma.prisma ??
  new PrismaClient({
    // Logging for development
    log: process.env.NODE_ENV === "development" ? ["warn", "error"] : ["error"],
    // Performance optimizations
    errorFormat: "minimal",
    // What a product costs the shop travels to browsers with any `include: { product: true }`, so it is
    // left out of every query unless asked for (`select`, or `omit: { cost: false }`)
    omit: { product: { cost: true } },
    // Typed as the plain client: the types still list `cost`, but it only arrives when asked for
  }) as unknown as PrismaClient;

if (process.env.NODE_ENV !== "production") globalForPrisma.prisma = unscopedPrisma;

// sessionId -> companyId. A user never moves between companies, so it can be remembered.
const sessionCompanies = (globalForPrisma.sessionCompanies ??= new Map<string, string>());

/** Company of a session id (the id itself is the credential); null when unknown. */
export async function companyOfSession(sessionId: string | null | undefined): Promise<string | null> {
  if (!sessionId || !/^[0-9a-f]{24}$/i.test(sessionId)) return null;
  const known = sessionCompanies.get(sessionId);
  if (known) return known;
  const session = await unscopedPrisma.session.findUnique({
    where: { id: sessionId },
    select: { companyId: true },
  });
  if (!session) return null;
  if (sessionCompanies.size > 10_000) sessionCompanies.clear();
  sessionCompanies.set(sessionId, session.companyId);
  return session.companyId;
}

/** For calls that receive a session id instead of relying on the cookie. */
export async function runAsSessionCompany<T>(sessionId: string | null | undefined, work: () => Promise<T>): Promise<T> {
  const companyId = await companyOfSession(sessionId);
  return companyId ? runAsCompany(companyId, work) : work();
}

// Imported once and shared: Vitest can hand out the real module (not the mock) to concurrent
// dynamic imports, which made parallel queries lose their company.
let nextHeaders: Promise<typeof import("next/headers")> | undefined;

async function companyOfCookie(): Promise<string | null> {
  let sessionId: string | undefined;
  try {
    const { cookies } = await (nextHeaders ??= import("next/headers"));
    sessionId = (await cookies()).get("sessionId")?.value;
  } catch {
    return null; // outside a request
  }
  return companyOfSession(sessionId);
}

/** Company of the current work: explicit context first, then the session cookie. */
export async function findCompanyId(): Promise<string | null> {
  return explicitCompanyId() ?? (await companyOfCookie()) ?? fallbackCompanyId();
}

/** Same, but fails when there is none. */
export async function currentCompanyId(): Promise<string> {
  const companyId = await findCompanyId();
  if (!companyId) throw new Error("No company in this context.");
  return companyId;
}

/**
 * A cancelled company cannot change anything from a user session. Sessions stay writable (sign in
 * and out), and background work with an explicit company (pending deliveries, sales made offline
 * by a local server) still runs.
 */
async function assertWritable(companyId: string, model: string): Promise<void> {
  if (model === "Session" || explicitCompanyId()) return;
  const company = await unscopedPrisma.company.findUnique({
    where: { id: companyId },
    select: { subscriptionStatus: true },
  });
  if (company && !isActiveStatus(company.subscriptionStatus)) throw subscriptionCancelled();
}

/** The application client: every query is limited to the current company. */
export const prisma = createTenantClient(unscopedPrisma, findCompanyId, assertWritable);

// Graceful shutdown - only in Node.js runtime, not in Edge Runtime
if (typeof process !== 'undefined' && process.on) {
  process.on("beforeExit", async () => {
    await unscopedPrisma.$disconnect();
  });
}
