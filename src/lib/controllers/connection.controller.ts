import type { ConnectionType } from '@prisma/client';
import { connectionDatasource, type ConnectionInput } from '@/lib/datasources/connection.datasource';

export class ConnectionController {
  list(type?: ConnectionType) {
    return connectionDatasource.list(type);
  }

  getById(id: string) {
    return connectionDatasource.getById(id);
  }

  /** Default first, then the others; see ConnectionDatasource.listOrdered. */
  listOrdered(type: ConnectionType, options?: { onlyActive?: boolean }) {
    return connectionDatasource.listOrdered(type, options);
  }

  getDefault(type: ConnectionType, options?: { onlyActive?: boolean }) {
    return connectionDatasource.getDefault(type, options);
  }

  upsert(input: ConnectionInput) {
    return connectionDatasource.upsert(input);
  }

  create(input: ConnectionInput) {
    return connectionDatasource.create(input);
  }

  update(id: string, data: Partial<Omit<ConnectionInput, 'type'>>) {
    return connectionDatasource.update(id, data);
  }

  setStatus(id: string, status: 'ACTIVE' | 'INACTIVE') {
    return connectionDatasource.setStatus(id, status);
  }

  setDefault(id: string) {
    return connectionDatasource.setDefault(id);
  }

  softDelete(id: string) {
    return connectionDatasource.softDelete(id);
  }
}

export const connectionController = new ConnectionController();
