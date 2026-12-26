import { User, Prisma, UserRole } from '@prisma/client'
import { deleteWithTombstone } from '@/lib/sync/tombstones'
import { withUserSeat, type SeatOptions } from '@/lib/services/entitlements.service'
import { prisma, unscopedPrisma } from '@/lib/prisma'
import { buildPage, normalizePagination, type Paginated, type PaginationParams } from '@/lib/utils/pagination'

export interface CreateUserData {
  email: string
  name: string
  lastname?: string
  password: string
  role?: UserRole
}

export interface UpdateUserData {
  email?: string
  name?: string
  password?: string
  role?: UserRole
  loginAttempts?: number
  lockedUntil?: Date | null
  lastLoginAt?: Date
}

export interface UserFilters {
  includeDeleted?: boolean
  search?: string
  role?: UserRole
}

export type UserStatusFilter = 'active' | 'inactive'

export interface UserPageParams extends PaginationParams {
  /** Partial, case-insensitive match on name or email */
  search?: string
  /** active = not deactivated (default); inactive = soft deleted */
  status?: UserStatusFilter
}

/** A user as sent to the browser: never includes the password hash */
export type SafeUser = Omit<User, 'password'>

export interface UserPage extends Paginated<SafeUser> {
  /** Totals per status for the filter tabs (both honour `search`) */
  counts: { active: number; inactive: number }
}

export interface UserSelectFields {
  id?: boolean
  email?: boolean
  name?: boolean
  password?: boolean
  role?: boolean
  loginAttempts?: boolean
  lockedUntil?: boolean
  lastLoginAt?: boolean
  deletedAt?: boolean
  createdAt?: boolean
  updatedAt?: boolean
}

export class UserDatasource {
  /**
   * Create a new user
   */
  async create(data: CreateUserData, seat?: SeatOptions): Promise<User> {
    return await withUserSeat((tx) =>
      tx.user.create({
        data: {
          email: data.email.toLowerCase(),
          name: data.name,
          lastname: data.lastname ?? '',
          password: data.password,
          deletedAt: null,
          role: data.role || UserRole.CASHIER,
        },
      }),
      seat,
    )
  }

  /**
   * Get all users (excluding soft deleted by default)
   */
  async getAll(filters: UserFilters = {}): Promise<User[]> {
    const { includeDeleted = false, search, role } = filters

    const where: Prisma.UserWhereInput = {}

    // Add search filter if provided
    if (search) {
      where.OR = [
        { name: { contains: search, mode: 'insensitive' } },
        { email: { contains: search, mode: 'insensitive' } },
      ]
    }

    // Add role filter if provided
    if (role) {
      where.role = role
    }

    if (includeDeleted) {
      return await prisma.user.findMany({
        where,
        orderBy: { createdAt: 'desc' },
      })
    } else {
      return await prisma.user.findMany({
        where: {
          ...where,
          deletedAt: null,
        },
        orderBy: { createdAt: 'desc' },
      })
    }
  }

  /**
   * One page of users for the admin list, filtered by status and search, plus per-status totals
   */
  async getPage(params: UserPageParams = {}): Promise<UserPage> {
    const { page, pageSize, skip, take } = normalizePagination(params)
    const search = params.search?.trim()
    const searchWhere: Prisma.UserWhereInput = search
      ? {
          OR: [
            { name: { contains: search, mode: 'insensitive' } },
            { email: { contains: search, mode: 'insensitive' } },
          ],
        }
      : {}
    const activeWhere: Prisma.UserWhereInput = { ...searchWhere, deletedAt: null }
    const inactiveWhere: Prisma.UserWhereInput = { ...searchWhere, deletedAt: { not: null } }
    const where = params.status === 'inactive' ? inactiveWhere : activeWhere

    const [users, active, inactive] = await Promise.all([
      prisma.user.findMany({
        where,
        orderBy: [{ createdAt: 'desc' }, { id: 'asc' }],
        skip,
        take,
      }),
      prisma.user.count({ where: activeWhere }),
      prisma.user.count({ where: inactiveWhere }),
    ])
    // Never send password hashes to the browser
    const items: SafeUser[] = users.map(({ password: _password, ...safe }) => safe)
    const totalCount = params.status === 'inactive' ? inactive : active
    return { ...buildPage(items, totalCount, page, pageSize), counts: { active, inactive } }
  }

  /**
   * Get user by ID
   */
  async getById(id: string, select?: UserSelectFields): Promise<User | null> {
    return await prisma.user.findUnique({
      where: { id },
      select: select || undefined,
    })
  }

  /**
   * Get user by email with custom select fields
   */
  async getByEmail(email: string, select?: UserSelectFields): Promise<User | null> {
    return await prisma.user.findUnique({
      where: { email: email.toLowerCase() },
      select: select || undefined,
    })
  }

  /**
   * Update user by ID
   */
  async update(id: string, data: UpdateUserData): Promise<User> {
    const updateData: Prisma.UserUpdateInput = {}

    if (data.email) updateData.email = data.email.toLowerCase()
    if (data.name) updateData.name = data.name
    if (data.password) updateData.password = data.password
    if (data.role) updateData.role = data.role
    if (data.loginAttempts !== undefined) updateData.loginAttempts = data.loginAttempts
    if (data.lockedUntil !== undefined) updateData.lockedUntil = data.lockedUntil
    if (data.lastLoginAt) updateData.lastLoginAt = data.lastLoginAt

    return await prisma.user.update({
      where: { id },
      data: updateData,
    })
  }

  /**
   * Soft delete user by ID
   */
  async softDelete(id: string): Promise<User> {
    return await prisma.user.update({
      where: { id },
      data: {
        deletedAt: new Date(),
      },
    })
  }

  /**
   * Restore soft deleted user by ID
   */
  async restore(id: string, seat?: SeatOptions): Promise<User> {
    return await withUserSeat((tx) => tx.user.update({ where: { id }, data: { deletedAt: null } }), seat)
  }

  /**
   * Hard delete user by ID
   */
  async delete(id: string): Promise<User> {
    return await deleteWithTombstone<User>('user', id)
  }

  /**
   * Check if user exists by email
   */
  async existsByEmail(email: string): Promise<boolean> {
    // Emails are unique across companies (login resolves the company from the email)
    const user = await unscopedPrisma.user.findUnique({
      where: { email: email.toLowerCase() },
      select: { id: true },
    })
    return user !== null
  }

  /**
   * Increment login attempts for a user
   */
  async incrementLoginAttempts(id: string, lockTime?: number): Promise<User> {
    const user = await this.getById(id, { loginAttempts: true })
    if (!user) throw new Error('User not found')

    const newAttempts = user.loginAttempts + 1
    const updateData: UpdateUserData = { loginAttempts: newAttempts }

    // Lock account if lockTime is provided and max attempts reached
    if (lockTime && newAttempts >= 5) {
      updateData.lockedUntil = new Date(Date.now() + lockTime)
    }

    return await this.update(id, updateData)
  }

  /**
   * Reset login attempts for a user
   */
  async resetLoginAttempts(id: string): Promise<User> {
    return await this.update(id, {
      loginAttempts: 0,
      lockedUntil: null,
      lastLoginAt: new Date(),
    })
  }

  /**
   * Update user login attempts and lock status
   */
  async updateLoginAttempts(id: string, attempts: number, lockUntil?: Date): Promise<User> {
    return await this.update(id, {
      loginAttempts: attempts,
      lockedUntil: lockUntil || null,
    })
  }

  /**
   * Update user last login time and reset login attempts
   */
  async updateSuccessfulLogin(id: string): Promise<User> {
    return await this.update(id, {
      loginAttempts: 0,
      lockedUntil: null,
      lastLoginAt: new Date(),
    })
  }
}

// Export a singleton instance
export const userDatasource = new UserDatasource()
