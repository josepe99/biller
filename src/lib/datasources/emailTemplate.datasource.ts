import { prisma } from '@/lib/prisma';

export interface EmailTemplateInput {
  name: string;
  html: string;
  text: string;
  /** Default recipients; empty when the template has none */
  to?: string[];
}

/** MongoDB: `deletedAt: null` does not match documents where the field is missing, so match both. */
const notDeleted = { OR: [{ deletedAt: null }, { deletedAt: { isSet: false } }] };

export class EmailTemplateDatasource {
  /** Active (not soft-deleted) template by its unique name, e.g. "INVOICE". Null when it doesn't exist. */
  async getByName(name: string) {
    return prisma.emailTemplate.findFirst({
      where: { name: name.trim().toUpperCase(), ...notDeleted },
    });
  }

  async getAll() {
    return prisma.emailTemplate.findMany({
      where: notDeleted,
      orderBy: { name: 'asc' },
    });
  }

  /** Creates the template or updates it by name (also restores it if it was soft-deleted). */
  async upsertByName(input: EmailTemplateInput) {
    const name = input.name.trim().toUpperCase();
    const to = (input.to ?? []).map((email) => email.trim()).filter(Boolean);
    const data = { html: input.html, text: input.text, to, deletedAt: null };
    const existing = await prisma.emailTemplate.findFirst({ where: { name }, select: { id: true } });
    return existing
      ? prisma.emailTemplate.update({ where: { id: existing.id }, data })
      : prisma.emailTemplate.create({ data: { name, ...data } });
  }

  async softDelete(name: string) {
    const template = await prisma.emailTemplate.findFirstOrThrow({
      where: { name: name.trim().toUpperCase() },
      select: { id: true },
    });
    return prisma.emailTemplate.update({ where: { id: template.id }, data: { deletedAt: new Date() } });
  }
}
