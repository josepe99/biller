import {
  EmailTemplateDatasource,
  type EmailTemplateInput,
} from '@/lib/datasources/emailTemplate.datasource';

export class EmailTemplateController {
  private datasource = new EmailTemplateDatasource();

  getByName(name: string) {
    return this.datasource.getByName(name);
  }

  getAll() {
    return this.datasource.getAll();
  }

  upsertByName(input: EmailTemplateInput) {
    return this.datasource.upsertByName(input);
  }

  softDelete(name: string) {
    return this.datasource.softDelete(name);
  }
}

export const emailTemplateController = new EmailTemplateController();
