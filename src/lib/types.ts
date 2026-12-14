export enum ProductUnity {
  UN = 'UN',
  KG = 'KG',
  G = 'G',
  L = 'L',
  ML = 'ML',
  PACK = 'PACK',
  CAJA = 'CAJA',
  DOC = 'DOC',
  PAR = 'PAR',
  M = 'M',
  CM = 'CM',
  MM = 'MM',
  OTRO = 'OTRO',
}

// Product and CartItem are defined in pos-core (shared with the POS app and the Rust edge server).
export type { Product, CartItem } from '@biller/pos-core';

// Tipos para autenticación
export interface AuthUser {
  id: string;
  name: string;
  email: string;
  role: string;
  [key: string]: any;
}

export interface Session {
  id: string;
  userId: string;
  createdAt: Date;
  expiresAt: Date;
  [key: string]: any;
}
