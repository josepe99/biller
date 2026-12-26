/**
 * Development seed: realistic data for a Paraguayan supermarket (prices in Gs / PYG).
 *
 * Run AFTER the base seed (roles, permissions, admin/manager/cashier, checkouts):
 *   npm run db:seed
 *   npm run db:seed:dev            # add catalog, customers, extra cashiers + ~60 days of sales
 *   npm run db:seed:dev:reset      # wipe sales/cash registers/credit notes first, then regenerate
 *
 * Output is deterministic (fixed PRNG seed) except for ObjectIds and "today"'s date window.
 * Never run this against production.
 */
import { adoptOrphanRecords, ensureFirstCompany, upgradeAccounting } from '../src/lib/company/backfill'
import { prisma, unscopedPrisma } from '../src/lib/prisma'
import { setFallbackCompany } from '../src/lib/tenant/context'
import { PaymentMethod, ProductUnity, SaleStatus } from '@prisma/client'
import bcrypt from 'bcryptjs'
import { randomBytes } from 'crypto'

// Everything seeded belongs to the first company
let companyId = ''

async function useFirstCompany() {
  companyId = await ensureFirstCompany(unscopedPrisma, 'Mi comercio')
  await adoptOrphanRecords(unscopedPrisma, companyId) // databases from before multi-company
  setFallbackCompany(companyId)
}

const DAYS = 60
const RESET = process.argv.includes('--reset')

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------
function mulberry32(seed: number) {
  return () => {
    seed |= 0
    seed = (seed + 0x6d2b79f5) | 0
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}
const rand = mulberry32(20250101)
const rint = (min: number, max: number) => Math.floor(rand() * (max - min + 1)) + min
const pick = <T,>(arr: readonly T[]): T => arr[Math.floor(rand() * arr.length)]
const round50 = (n: number) => Math.round(n / 50) * 50
const pad = (n: number, len: number) => String(n).padStart(len, '0')
const oid = () => randomBytes(12).toString('hex')

function chunk<T>(arr: T[], size: number): T[][] {
  const out: T[][] = []
  for (let i = 0; i < arr.length; i += size) out.push(arr.slice(i, i + size))
  return out
}

async function insertMany(label: string, rows: any[], fn: (data: any[]) => Promise<unknown>) {
  let done = 0
  for (const part of chunk(rows, 1000)) {
    await fn(part)
    done += part.length
  }
  console.log(`   ${label}: ${done}`)
}

// Paraguay is UTC-3 (permanent). Work with "local" calendar days and convert to UTC.
const PY_OFFSET_H = 3
const nowPY = new Date(Date.now() - PY_OFFSET_H * 3600_000)
const todayBase = Date.UTC(nowPY.getUTCFullYear(), nowPY.getUTCMonth(), nowPY.getUTCDate())
const dayBase = (daysAgo: number) => todayBase - daysAgo * 86_400_000
const localTime = (base: number, hour: number) => new Date(base + (hour + PY_OFFSET_H) * 3600_000)
const dayOfWeek = (base: number) => new Date(base).getUTCDay() // 0 = Sunday

// ---------------------------------------------------------------------------
// Catalog (prices in Gs, IVA included)
// ---------------------------------------------------------------------------
type U = keyof typeof ProductUnity
type CatalogItem = { name: string; price: number; iva: 5 | 10; unity: U; barcode?: string }
type Category = { name: string; color: string; items: CatalogItem[] }

const i = (name: string, price: number, iva: 5 | 10 = 10, unity: U = 'UN', barcode?: string): CatalogItem => ({
  name, price, iva, unity, barcode,
})

const CATALOG: Category[] = [
  {
    name: 'Bebidas', color: '#3b82f6',
    items: [
      i('Agua Mineral 500ml', 3500, 10, 'UN', '7790001001'),
      i('Refresco Cola 2L', 14500, 10, 'UN', '7790001002'),
      i('Agua Mineral 1.5L', 6000),
      i('Coca-Cola 500ml', 6500),
      i('Sprite 2L', 13500),
      i('Fanta Naranja 2L', 13500),
      i('Jugo de Naranja 1L', 11500),
      i('Gatorade 500ml', 9000),
      i('Energizante Monster 473ml', 16000),
      i('Té Mate Cocido x25', 7500),
      i('Cerveza Pilsen Lata 355ml', 7500),
      i('Cerveza Pilsen 1L', 12500),
      i('Cerveza Brahma Lata 355ml', 7000),
      i('Vino Tinto Tannat 750ml', 38000),
      i('Caña Paraguaya 1L', 28000, 10, 'L'),
      i('Fernet 750ml', 85000),
      i('Whisky 12 años 1L', 180000),
    ],
  },
  {
    name: 'Lácteos', color: '#f59e0b',
    items: [
      i('Leche Entera 1L', 8500, 5, 'L', '7790002001'),
      i('Queso Fresco 500g', 38000, 5, 'G', '7790002002'),
      i('Leche Descremada 1L', 9000, 5, 'L'),
      i('Leche Chocolatada 1L', 11000, 10, 'L'),
      i('Leche en Polvo 400g', 38000),
      i('Yogur Natural 1L', 14000),
      i('Yogur de Frutilla 200g', 4500),
      i('Manteca 200g', 12500),
      i('Queso Paraguay 1kg', 52000, 5, 'KG'),
      i('Queso Cremoso Untable 200g', 11000),
      i('Crema de Leche 200ml', 6500),
      i('Dulce de Leche 400g', 15000),
      i('Huevos Docena', 16000, 5, 'DOC'),
    ],
  },
  {
    name: 'Panadería', color: '#d97706',
    items: [
      i('Pan Blanco', 12000, 5, 'UN', '7790003001'),
      i('Croissant', 4500, 5, 'UN', '7790003002'),
      i('Pan Francés 1kg', 18000, 5, 'KG'),
      i('Chipa x6', 15000, 5, 'PACK'),
      i('Sopa Paraguaya Porción', 7000, 5),
      i('Mbejú Porción', 6000, 5),
      i('Galleta Marinera 500g', 9000, 5),
      i('Medialunas x6', 16000, 5, 'PACK'),
      i('Pan de Hamburguesa x6', 11000, 5, 'PACK'),
      i('Pan Lactal Integral', 14000, 5),
      i('Tostadas 200g', 6500, 5),
      i('Torta de Chocolate Porción', 15000),
    ],
  },
  {
    name: 'Carnes', color: '#dc2626',
    items: [
      i('Carne Molida 500g', 28000, 5, 'G', '7790004001'),
      i('Pollo Entero 1kg', 22000, 5, 'KG', '7790004002'),
      i('Asado de Tira 1kg', 62000, 5, 'KG'),
      i('Bife de Chorizo 1kg', 78000, 5, 'KG'),
      i('Vacío 1kg', 70000, 5, 'KG'),
      i('Milanesa de Carne 1kg', 58000, 5, 'KG'),
      i('Pechuga de Pollo 1kg', 34000, 5, 'KG'),
      i('Muslo de Pollo 1kg', 20000, 5, 'KG'),
      i('Costilla de Cerdo 1kg', 38000, 5, 'KG'),
      i('Lomo de Cerdo 1kg', 40000, 5, 'KG'),
      i('Chorizo Parrillero 1kg', 36000, 5, 'KG'),
      i('Salchicha Viena x10', 14500, 5, 'PACK'),
      i('Hamburguesas x4', 22000, 5, 'PACK'),
      i('Hígado Vacuno 1kg', 25000, 5, 'KG'),
    ],
  },
  {
    name: 'Frutas y Verduras', color: '#16a34a',
    items: [
      i('Manzanas Rojas 1kg', 22000, 5, 'KG', '7790005001'),
      i('Tomates 1kg', 12000, 5, 'KG', '7790005002'),
      i('Banana 1kg', 9000, 5, 'KG'),
      i('Naranja 1kg', 8000, 5, 'KG'),
      i('Mandioca 1kg', 5000, 5, 'KG'),
      i('Papa 1kg', 10000, 5, 'KG'),
      i('Cebolla 1kg', 8500, 5, 'KG'),
      i('Zanahoria 1kg', 7000, 5, 'KG'),
      i('Lechuga Unidad', 5000, 5),
      i('Locote Rojo 1kg', 18000, 5, 'KG'),
      i('Limón 1kg', 10000, 5, 'KG'),
      i('Mango 1kg', 12000, 5, 'KG'),
      i('Zapallo 1kg', 6000, 5, 'KG'),
      i('Palta 1kg', 28000, 5, 'KG'),
      i('Pepino 1kg', 8000, 5, 'KG'),
      i('Choclo x3', 9000, 5, 'PACK'),
      i('Uva 1kg', 30000, 5, 'KG'),
      i('Piña Unidad', 15000, 5),
      i('Sandía Unidad', 25000, 5),
    ],
  },
  {
    name: 'Limpieza', color: '#06b6d4',
    items: [
      i('Detergente Líquido 1L', 15000, 10, 'L', '7790006001'),
      i('Papel Higiénico 4 rollos', 14500, 10, 'PACK', '7790006002'),
      i('Lavandina 1L', 7500, 10, 'L'),
      i('Jabón en Polvo 800g', 24000),
      i('Suavizante 900ml', 18000),
      i('Esponja x3', 6000, 10, 'PACK'),
      i('Desinfectante de Pisos 900ml', 12000),
      i('Detergente Lavavajillas 500ml', 11000),
      i('Bolsas de Basura x10', 9000, 10, 'PACK'),
      i('Servilletas x100', 5500, 10, 'PACK'),
      i('Papel Toalla x2', 16000, 10, 'PACK'),
      i('Insecticida Aerosol 360ml', 22000),
      i('Limpiavidrios 500ml', 14000),
      i('Jabón de Lavar 200g', 3500),
      i('Escoba', 25000),
    ],
  },
  {
    name: 'Electrónica', color: '#8b5cf6',
    items: [
      i('Audífonos Bluetooth', 150000, 10, 'UN', '7790007001'),
      i('Cargador USB-C', 85000, 10, 'UN', '7790007002'),
      i('Cable USB-C 1m', 35000),
      i('Pilas AA x4', 22000, 10, 'PACK'),
      i('Foco LED 9W', 15000),
      i('Power Bank 10000mAh', 120000),
      i('Parlante Bluetooth', 180000),
      i('Mouse Inalámbrico', 65000),
      i('Pendrive 64GB', 70000),
      i('Linterna LED', 40000),
      i('Ventilador de Mesa', 220000),
    ],
  },
  {
    name: 'Almacén', color: '#ca8a04',
    items: [
      i('Arroz 1kg', 9500, 10, 'KG'),
      i('Fideos Tallarín 500g', 5500),
      i('Fideos Tirabuzón 500g', 5500),
      i('Azúcar 1kg', 7500, 10, 'KG'),
      i('Harina de Trigo 1kg', 6500, 10, 'KG'),
      i('Harina de Maíz 1kg', 6000, 10, 'KG'),
      i('Almidón de Mandioca 500g', 8500),
      i('Aceite de Girasol 900ml', 17500),
      i('Aceite de Oliva 500ml', 48000),
      i('Sal Fina 500g', 3000),
      i('Yerba Mate Pajarito 500g', 14000),
      i('Yerba Mate Pajarito 1kg', 26000),
      i('Yerba Compuesta Kurupi 500g', 15000),
      i('Café Molido 250g', 22000),
      i('Poroto Colorado 500g', 9000),
      i('Salsa de Tomate 340g', 5500),
      i('Atún en Lata 170g', 12500),
      i('Mayonesa 475g', 14000),
      i('Ketchup 400g', 11500),
      i('Mermelada de Durazno 400g', 13500),
      i('Cereal Hojuelas 500g', 24000),
      i('Galletitas Dulces 300g', 6500),
      i('Polenta 500g', 4500),
    ],
  },
  {
    name: 'Snacks y Golosinas', color: '#ec4899',
    items: [
      i('Papas Fritas 150g', 12500),
      i('Chocolate en Barra 100g', 9500),
      i('Alfajor Triple', 5500),
      i('Chicles Menta', 1500),
      i('Caramelos Surtidos 500g', 18000),
      i('Maní Salado 200g', 9000),
      i('Galletitas Rellenas 118g', 6000),
      i('Pochoclo 100g', 4500),
      i('Chupetín', 1000),
      i('Barrita de Cereal', 3500),
    ],
  },
  {
    name: 'Cuidado Personal', color: '#14b8a6',
    items: [
      i('Shampoo 400ml', 22000),
      i('Acondicionador 400ml', 22000),
      i('Jabón de Tocador x3', 12000, 10, 'PACK'),
      i('Pasta Dental 90g', 9500),
      i('Cepillo Dental', 8000),
      i('Desodorante Aerosol 150ml', 18000),
      i('Crema Corporal 400ml', 28000),
      i('Protector Solar 120ml', 55000),
      i('Afeitadoras x2', 9000, 10, 'PACK'),
      i('Toallitas Femeninas x8', 8500, 10, 'PACK'),
      i('Pañales Talle G x30', 78000, 10, 'PACK'),
      i('Alcohol en Gel 250ml', 12000),
      i('Enjuague Bucal 500ml', 25000),
    ],
  },
  {
    name: 'Congelados', color: '#0ea5e9',
    items: [
      i('Helado Vainilla 1L', 32000),
      i('Papas Pre-fritas 1kg', 25000, 10, 'KG'),
      i('Nuggets de Pollo 500g', 32000),
      i('Pizza Congelada', 45000),
      i('Empanadas x12', 48000, 10, 'PACK'),
      i('Pulpa de Frutilla 500g', 15000),
    ],
  },
  {
    name: 'Mascotas', color: '#78716c',
    items: [
      i('Alimento para Perro 3kg', 68000, 10, 'KG'),
      i('Alimento para Gato 1kg', 42000, 10, 'KG'),
      i('Arena Sanitaria 4kg', 38000, 10, 'KG'),
      i('Hueso de Cuero', 9000),
    ],
  },
]

// ---------------------------------------------------------------------------
// People
// ---------------------------------------------------------------------------
const FIRST_NAMES = [
  'Juan', 'María', 'Carlos', 'Ana', 'Luis', 'Rosa', 'Pedro', 'Lucía', 'Miguel', 'Carmen',
  'José', 'Sofía', 'Diego', 'Laura', 'Fernando', 'Gabriela', 'Ricardo', 'Verónica', 'Alberto', 'Patricia',
  'Óscar', 'Silvia', 'Rodrigo', 'Claudia', 'Marcelo', 'Liz', 'Héctor', 'Nilda', 'Derlis', 'Fabiola',
]
const LAST_NAMES = [
  'González', 'Benítez', 'Martínez', 'López', 'Giménez', 'Rojas', 'Villalba', 'Duarte', 'Ortiz', 'Acosta',
  'Báez', 'Romero', 'Fernández', 'Cardozo', 'Ramírez', 'Servín', 'Ayala', 'Arce', 'Caballero', 'Insfrán',
  'Aguilera', 'Vera', 'Peralta', 'Franco', 'Domínguez', 'Barrios', 'Escobar', 'Núñez', 'Riveros', 'Samudio',
]
const COMPANIES = [
  'Distribuidora Guaraní S.A.', 'Ferretería El Tornillo', 'Restaurante La Tradición', 'Panadería Santa Rosa',
  'Farmacia Salud Total', 'Hotel Jacaranda', 'Escuela San Francisco', 'Taller Mecánico Los Hermanos',
  'Agroveterinaria Ñandurie', 'Estación de Servicio Ruta 2', 'Cooperativa Universitaria', 'Clínica Santa Ana',
]
const CITIES = ['Asunción', 'San Lorenzo', 'Luque', 'Fernando de la Mora', 'Lambaré', 'Capiatá', 'Ñemby', 'Mariano Roque Alonso']
const STREETS = [
  'Av. Mariscal López', 'Av. España', 'Av. Eusebio Ayala', 'Calle Palma', 'Av. Defensores del Chaco',
  'Calle Chile', 'Av. Santa Teresa', 'Av. Aviadores del Chaco', 'Calle Iturbe', 'Av. Brasilia',
]

/** Paraguayan RUC check digit (SET algorithm, base 11). */
function rucDv(digits: string): number {
  let sum = 0
  let factor = 2
  for (let k = digits.length - 1; k >= 0; k--) {
    sum += Number(digits[k]) * factor
    factor = factor === 11 ? 2 : factor + 1
  }
  const rest = sum % 11
  return rest > 1 ? 11 - rest : 0
}
const makeRuc = (body: number) => `${body}-${rucDv(String(body))}`
const makePhone = () => `09${pick(['81', '82', '83', '84', '85', '61', '71'])} ${rint(100, 999)} ${rint(100, 999)}`

const slug = (s: string) =>
  s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '')

// ---------------------------------------------------------------------------
// Payment helpers
// ---------------------------------------------------------------------------
const PAYMENT_WEIGHTS: Array<[PaymentMethod, number]> = [
  [PaymentMethod.CASH, 52],
  [PaymentMethod.DEBIT_CARD, 15],
  [PaymentMethod.CREDIT_CARD, 11],
  [PaymentMethod.TIGO_MONEY, 8],
  [PaymentMethod.PERSONAL_PAY, 5],
  [PaymentMethod.QR_PAYMENT, 5],
  [PaymentMethod.BANK_TRANSFER, 3],
  [PaymentMethod.OTHER, 1],
]
function pickPayment(): PaymentMethod {
  const total = PAYMENT_WEIGHTS.reduce((s, [, w]) => s + w, 0)
  let r = rand() * total
  for (const [m, w] of PAYMENT_WEIGHTS) {
    if ((r -= w) < 0) return m
  }
  return PaymentMethod.CASH
}
const paymentKey = (pm: string) =>
  pm.toLowerCase().split('_').map((p, idx) => (idx === 0 ? p : p[0].toUpperCase() + p.slice(1))).join('')

// ---------------------------------------------------------------------------
// Main
// ---------------------------------------------------------------------------
async function main() {
  await useFirstCompany()
  console.log('🌱 Dev seed (Gs / PYG)...')

  const [adminRole, managerRole, cashierRole] = await Promise.all([
    prisma.role.findFirst({ where: { name: 'Admin' } }),
    prisma.role.findFirst({ where: { name: 'Manager' } }),
    prisma.role.findFirst({ where: { name: 'Cashier' } }),
  ])
  const checkouts = await prisma.checkout.findMany({ where: { deletedAt: null }, orderBy: { name: 'asc' } })
  if (!adminRole || !managerRole || !cashierRole || checkouts.length === 0) {
    throw new Error('Base seed not found. Run `npm run db:seed` first.')
  }

  if (RESET) {
    console.log('🧹 Resetting sales data...')
    await prisma.creditNoteItem.deleteMany()
    await prisma.creditNote.deleteMany()
    await prisma.transaction.deleteMany()
    await prisma.saleItem.deleteMany()
    await prisma.sale.deleteMany()
    await prisma.cashRegister.deleteMany()
    await prisma.session.deleteMany()
    await prisma.checkout.updateMany({ data: { invoiceSequence: 0 } })
  }

  // ---- Users -------------------------------------------------------------
  console.log('👤 Users...')
  const password = await bcrypt.hash('cashier123', 10)
  const extraCashiers = [
    ['Derlis', 'Benítez'], ['Liz', 'Villalba'], ['Marcelo', 'Giménez'], ['Fabiola', 'Duarte'],
  ]
  for (const [name, lastname] of extraCashiers) {
    const email = `${slug(name)}@pos.com`
    const user = await prisma.user.upsert({
      where: { email },
      update: { deletedAt: null },
      create: { email, name, lastname, password, role: 'CASHIER', deletedAt: null },
    })
    await prisma.userRoleAssignment.upsert({
      where: { userId_roleId: { userId: user.id, roleId: cashierRole.id } },
      update: {},
      create: { userId: user.id, roleId: cashierRole.id, deletedAt: null },
    })
  }
  const cashiers = await prisma.user.findMany({ where: { role: 'CASHIER', deletedAt: null }, orderBy: { email: 'asc' } })
  const demoCashier = cashiers.find((u) => u.email === 'cashier@pos.com') ?? cashiers[0]
  const manager = await prisma.user.findFirst({ where: { role: 'MANAGER', deletedAt: null } })
  console.log(`   cashiers: ${cashiers.length} (password: cashier123)`)

  // ---- Categories & products ----------------------------------------------
  console.log('📁 Categories & products...')
  const categoryIds = new Map<string, string>()
  for (const cat of CATALOG) {
    const c = await prisma.category.upsert({
      where: { companyId_name: { companyId, name: cat.name } },
      update: { color: cat.color, deletedAt: null },
      create: { name: cat.name, color: cat.color, deletedAt: null },
    })
    categoryIds.set(cat.name, c.id)
  }

  type SeedProduct = { id: string; price: number; iva: number; barcode: string; name: string }
  const products: SeedProduct[] = []
  let catIdx = 0
  for (const cat of CATALOG) {
    catIdx++
    let seq = 0
    for (const item of cat.items) {
      seq++
      const barcode = item.barcode ?? `7840${pad(catIdx, 2)}${pad(seq, 4)}`
      const cost = round50(item.price * (0.6 + rand() * 0.2))
      const data = {
        name: item.name,
        description: `${item.name} - ${cat.name}`,
        price: item.price,
        cost,
        iva: item.iva,
        unity: item.unity as ProductUnity,
        categoryId: categoryIds.get(cat.name)!,
        discount: rand() < 0.08 ? pick([5, 10, 15]) : 0,
        deletedAt: null,
      }
      const p = await prisma.product.upsert({
        where: { companyId_barcode: { companyId, barcode: barcode } },
        update: data,
        create: { ...data, barcode, stock: 0 },
      })
      products.push({ id: p.id, price: p.price, iva: p.iva, barcode, name: p.name })
    }
  }
  console.log(`   categories: ${CATALOG.length}, products: ${products.length}`)

  // ---- Customers -----------------------------------------------------------
  console.log('🧾 Customers...')
  const customerIds: string[] = []
  let rucBody = 1_234_000
  const customerSeeds: Array<{ name: string; email?: string }> = []
  for (let k = 0; k < 40; k++) {
    const first = FIRST_NAMES[k % FIRST_NAMES.length]
    const last = LAST_NAMES[(k * 7 + 3) % LAST_NAMES.length]
    customerSeeds.push({ name: `${first} ${last}`, email: `${slug(first)}.${slug(last)}${k}@correo.com.py` })
  }
  for (const company of COMPANIES) customerSeeds.push({ name: company })
  for (const cs of customerSeeds) {
    rucBody += rint(900, 9000)
    const ruc = makeRuc(rucBody)
    const c = await prisma.customer.upsert({
      where: { companyId_ruc: { companyId, ruc: ruc } },
      update: { deletedAt: null },
      create: {
        name: cs.name,
        email: cs.email ?? null,
        phone: makePhone(),
        address: `${pick(STREETS)} ${rint(100, 4500)}, ${pick(CITIES)}`,
        ruc,
        deletedAt: null,
      },
    })
    customerIds.push(c.id)
  }
  console.log(`   customers: ${customerIds.length}`)

  // ---- Business settings ---------------------------------------------------
  await prisma.settings.upsert({
    where: { companyId_name: { companyId, name: 'business_setting' } },
    update: {},
    create: {
      name: 'business_setting',
      description: 'Datos del negocio (nombre, logo, RUC, contacto)',
      values: {
        name: 'Supermercado Don Pepe',
        logo: '/business-logo.png',
        ruc: '80012345-6',
        address: 'Av. Mariscal López 1234, Asunción',
        phone: '(021) 123 456',
        email: 'ventas@donpepe.com.py',
        currency: 'PYG',
        timbrado: '12345678',
      },
    },
  })

  // ---- Sales history -------------------------------------------------------
  const existingSales = await prisma.sale.count()
  if (existingSales > 0) {
    console.log(`⏭️  ${existingSales} sales already exist; skipping history (use --reset to regenerate).`)
    return
  }
  console.log(`💸 Generating ${DAYS} days of sales...`)

  // Popularity weights (Zipf-like over a shuffled order).
  const order = [...products].sort(() => rand() - 0.5)
  const cumulative: number[] = []
  order.reduce((acc, _p, idx) => {
    const w = 1 / Math.pow(idx + 1, 0.7)
    cumulative.push(acc + w)
    return acc + w
  }, 0)
  const cumTotal = cumulative[cumulative.length - 1]
  const pickProduct = () => {
    const r = rand() * cumTotal
    let lo = 0
    let hi = cumulative.length - 1
    while (lo < hi) {
      const mid = (lo + hi) >> 1
      if (cumulative[mid] < r) lo = mid + 1
      else hi = mid
    }
    return order[lo]
  }

  const salesRows: any[] = []
  const itemRows: any[] = []
  const txRows: any[] = []
  const registerRows: any[] = []
  const creditNoteRows: any[] = []
  const creditNoteItemRows: any[] = []
  const soldQty = new Map<string, number>()
  const checkoutSeq = new Map<string, number>(checkouts.map((c) => [c.id, 0]))
  let creditNoteSeq = 0

  const nowMs = Date.now()
  const sortedCheckouts = [...checkouts]

  for (let d = DAYS; d >= 0; d--) {
    const base = dayBase(d)
    const dow = dayOfWeek(base)
    const isToday = d === 0
    const regCount = isToday ? 1 : dow === 6 ? 3 : dow === 0 ? 1 : 2

    // Today: a single OPEN register on Caja 2 for the demo cashier (Caja 1 stays free).
    const dayCheckouts = isToday
      ? [sortedCheckouts[1] ?? sortedCheckouts[0]]
      : Array.from({ length: regCount }, (_, r) => (r === 0 ? sortedCheckouts[0] : sortedCheckouts[1 + ((d + r) % (sortedCheckouts.length - 1 || 1))] ?? sortedCheckouts[0]))

    const usedUsers = new Set<string>()
    for (let r = 0; r < dayCheckouts.length; r++) {
      const checkout = dayCheckouts[r]
      let cashier = isToday ? demoCashier : cashiers[(d + r * 2) % cashiers.length]
      let guard = 0
      while (usedUsers.has(cashier.id) && guard++ < cashiers.length) cashier = cashiers[(cashiers.indexOf(cashier) + 1) % cashiers.length]
      usedUsers.add(cashier.id)

      const openedAt = localTime(base, 7.5 + rand())
      if (isToday && openedAt.getTime() > nowMs) continue
      const closeAt = isToday ? new Date(nowMs) : localTime(base, 19.5 + rand() * 1.5)
      const registerId = oid()
      const initialCash = round50(rint(200, 600) * 1000)

      const volume = dow === 6 ? rint(30, 60) : dow === 0 ? rint(10, 25) : rint(18, 40)
      const windowMs = closeAt.getTime() - openedAt.getTime()
      const count = isToday ? Math.max(3, Math.round(volume * (windowMs / (12 * 3600_000)))) : volume
      const times = Array.from({ length: count }, () => {
        const u = (rand() + rand()) / 2 // center-weighted (midday/afternoon peak)
        return new Date(openedAt.getTime() + 60_000 + u * (windowMs - 120_000))
      }).sort((a, b) => a.getTime() - b.getTime())

      const expected: Record<string, number> = { cash: initialCash }

      for (const at of times) {
        const saleId = oid()
        const lines = rint(1, 6)
        const chosen = new Map<string, { p: SeedProduct; qty: number }>()
        for (let l = 0; l < lines; l++) {
          const p = pickProduct()
          const qty = p.price > 100_000 ? 1 : rint(1, 4)
          const prev = chosen.get(p.id)
          chosen.set(p.id, { p, qty: (prev?.qty ?? 0) + qty })
        }

        let total = 0
        let tax = 0
        const saleItems: any[] = []
        for (const { p, qty } of chosen.values()) {
          const line = p.price * qty
          total += line
          tax += p.iva === 5 ? line / 21 : line / 11
          saleItems.push({
            id: oid(), quantity: qty, unitPrice: p.price, total: line, productId: p.id, saleId,
            createdAt: at, updatedAt: at, deletedAt: null,
          })
        }
        tax = Math.round(tax)

        const roll = rand()
        const status: SaleStatus = isToday
          ? SaleStatus.COMPLETED
          : roll < 0.94 ? SaleStatus.COMPLETED : roll < 0.97 ? SaleStatus.CANCELLED : SaleStatus.REFUNDED

        const seq = (checkoutSeq.get(checkout.id) ?? 0) + 1
        checkoutSeq.set(checkout.id, seq)
        const saleNumber = `${checkout.invoicePrefix}-${checkout.invoiceMiddle}-${pad(seq, 7)}`

        salesRows.push({
          id: saleId, saleNumber, total, subtotal: total - tax, tax, discount: 0, status,
          userId: cashier.id,
          customerId: rand() < 0.35 ? pick(customerIds) : null,
          checkoutId: checkout.id, cashRegisterId: registerId,
          notes: rand() < 0.03 ? pick(['Cliente frecuente', 'Pedido para retirar', 'Entrega a domicilio']) : null,
          createdAt: at, updatedAt: at, deletedAt: null,
        })
        itemRows.push(...saleItems)

        if (status !== SaleStatus.CANCELLED) {
          const splits: Array<[PaymentMethod, number]> =
            rand() < 0.12 && total >= 20_000
              ? (() => {
                  const cashPart = round50(total * 0.5)
                  return [[PaymentMethod.CASH, cashPart], [pick([PaymentMethod.DEBIT_CARD, PaymentMethod.CREDIT_CARD]), total - cashPart]] as Array<[PaymentMethod, number]>
                })()
              : [[pickPayment(), total]]
          for (const [method, amount] of splits) {
            txRows.push({
              id: oid(), paymentMethod: method, movement: 'INCOME',
              description: `Venta ${saleNumber}`, amount,
              userId: cashier.id, checkoutId: checkout.id, cashRegisterId: registerId, saleId,
              voucherIdentifier: method === PaymentMethod.CASH ? null : String(rint(100000, 999999)),
              createdAt: at, updatedAt: at, deletedAt: null,
            })
            const key = paymentKey(method)
            expected[key] = (expected[key] ?? 0) + amount
          }
        }

        if (status === SaleStatus.COMPLETED) {
          for (const { p, qty } of chosen.values()) soldQty.set(p.id, (soldQty.get(p.id) ?? 0) + qty)
        }

        if (status === SaleStatus.REFUNDED) {
          creditNoteSeq++
          const cnId = oid()
          const issuedAt = new Date(at.getTime() + rint(5, 90) * 60_000)
          creditNoteRows.push({
            id: cnId, creditNoteNumber: `NC-${pad(creditNoteSeq, 7)}`, saleId,
            issuedById: manager?.id ?? cashier.id, total, reason: pick(['Producto en mal estado', 'Cliente se arrepintió', 'Error de cobro', 'Producto vencido']),
            status: 'ISSUED', issuedAt, createdAt: issuedAt, updatedAt: issuedAt, deletedAt: null,
          })
          for (const it of saleItems) {
            creditNoteItemRows.push({
              id: oid(), creditNoteId: cnId, saleItemId: it.id, productId: it.productId, quantity: it.quantity,
              unitPrice: it.unitPrice, total: it.total, reason: null, createdAt: issuedAt, updatedAt: issuedAt, deletedAt: null,
            })
          }
        }
      }

      // Cash register record
      const base2 = {
        id: registerId, checkoutId: checkout.id, openedById: cashier.id,
        openedAt, initialCash,
        openingNotes: rand() < 0.1 ? 'Apertura normal' : null,
        createdAt: openedAt, deletedAt: null,
      }
      if (isToday) {
        registerRows.push({ ...base2, status: 'OPEN', closedAt: null, closedById: null, expectedMoney: undefined, missingMoney: undefined, closingNotes: null, updatedAt: new Date(nowMs) })
      } else {
        const missing: Record<string, number> = {}
        const diffRoll = rand()
        for (const [k, v] of Object.entries(expected)) {
          let diff = 0
          if (k === 'cash') {
            if (diffRoll > 0.7 && diffRoll <= 0.9) diff = pick([-1, 1]) * rint(1, 10) * 1000
            else if (diffRoll > 0.9) diff = pick([-1, 1]) * rint(10, 50) * 1000
          }
          missing[k] = diff // missing = expected - final
          void v
        }
        registerRows.push({
          ...base2, status: 'CLOSED', closedAt: closeAt, closedById: cashier.id,
          expectedMoney: expected, missingMoney: missing,
          closingNotes: missing.cash > 0 ? 'Faltante en efectivo' : missing.cash < 0 ? 'Sobrante en efectivo' : null,
          updatedAt: closeAt,
        })
      }
    }
  }

  console.log('   inserting...')
  await insertMany('cash registers', registerRows, (data) => prisma.cashRegister.createMany({ data }))
  await insertMany('sales', salesRows, (data) => prisma.sale.createMany({ data }))
  await insertMany('sale items', itemRows, (data) => prisma.saleItem.createMany({ data }))
  await insertMany('transactions', txRows, (data) => prisma.transaction.createMany({ data }))
  await insertMany('credit notes', creditNoteRows, (data) => prisma.creditNote.createMany({ data }))
  await insertMany('credit note items', creditNoteItemRows, (data) => prisma.creditNoteItem.createMany({ data }))

  // Checkout invoice sequences continue after the generated history.
  for (const [checkoutId, seq] of checkoutSeq) {
    await prisma.checkout.update({ where: { id: checkoutId }, data: { invoiceSequence: seq } })
  }

  // Stock = units sold (so history is coherent) + a remaining amount; a few low/zero for demos.
  console.log('📦 Stock levels...')
  const lowStock = new Set(products.slice().sort(() => rand() - 0.5).slice(0, 10).map((p) => p.id))
  const zeroStock = new Set(Array.from(lowStock).slice(0, 4))
  for (const p of products) {
    const remaining = zeroStock.has(p.id) ? 0 : lowStock.has(p.id) ? rint(1, 5) : rint(20, 250)
    await prisma.product.update({ where: { id: p.id }, data: { stock: remaining } })
  }
  // The generated history did not move stock: the ledger opens with what is left
  await prisma.stockMovement.deleteMany()
  await upgradeAccounting(unscopedPrisma)

  const grand = salesRows.filter((s) => s.status === 'COMPLETED').reduce((s, r) => s + r.total, 0)
  console.log(`✅ Done. Completed sales volume: Gs ${new Intl.NumberFormat('es-PY').format(grand)}`)
  console.log('   Logins: admin@pos.com/admin123, manager@pos.com/manager123, cashier@pos.com/cashier123')
}

main()
  .catch((e) => {
    console.error('❌ Dev seed failed:', e)
    process.exit(1)
  })
  .finally(() => prisma.$disconnect())
