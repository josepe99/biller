"use server"

import { requireAccess } from '@/lib/utils/guard'
import {
  CreateSettingsData,
  UpdateSettingsData
} from '@/lib/datasources/settings.datasource';
import { settingsController } from '@/lib/controllers/settings.controller';
import { restoreSecrets, sanitizeSettingRow } from '@/lib/utils/secrets';

// Credentials stored in settings (mailbox password, POS private key…) are masked in every
// response, and masked values coming back on save keep the stored secret.

/**
 * Get all settings
 */
export async function getSettingsAction() {
  await requireAccess('settings:read')
  try {
    const result = await settingsController.getAll();
    return Array.isArray(result) ? result.map((row) => sanitizeSettingRow(row)) : [];
  } catch (error) {
    console.error('Error in getSettingsAction:', error);
    return [];
  }
}

/**
 * Get settings by ID
 */
export async function getSettingsByIdAction(id: string) {
  await requireAccess('settings:read')
  try {
    const result = await settingsController.getById(id);
    return sanitizeSettingRow(result);
  } catch (error) {
    console.error('Error in getSettingsByIdAction:', error);
    return null;
  }
}

/**
 * Get settings by name
 */
export async function getSettingsByNameAction(name: string) {
  await requireAccess()
  
  try {
    const result = await settingsController.getByName(name);
    return Array.isArray(result)
      ? result.map((row) => sanitizeSettingRow(row))
      : sanitizeSettingRow(result);
  } catch (error) {
    return null;
  }
}

/**
 * Create new settings
 */
export async function createSettingsAction(data: CreateSettingsData) {
  await requireAccess('settings:create', 'settings:update')
  try {
    const result = await settingsController.create(data);
    return sanitizeSettingRow(result);
  } catch (error) {
    console.error('Error in createSettingsAction:', error);
    return null;
  }
}

/**
 * Update settings
 */
export async function updateSettingsAction(id: string, data: UpdateSettingsData) {
  await requireAccess('settings:update')
  try {
    let payload = data;
    if (data.values !== undefined) {
      const existing = await settingsController.getById(id);
      payload = { ...data, values: restoreSecrets(existing?.values, data.values) };
    }
    const result = await settingsController.update(id, payload);
    return sanitizeSettingRow(result);
  } catch (error) {
    console.error('Error in updateSettingsAction:', error);
    return null;
  }
}

/**
 * Update settings by name (convenience method)
 */
export async function updateSettingsByNameAction(name: string, values: any) {
  await requireAccess('settings:update')
  try {
    // First, get the settings by name to get the ID
    const existingSettings = await settingsController.getByName(name);

    if (!existingSettings) {
      return null;
    }

    // Check if data is an array or single object
    const settings = Array.isArray(existingSettings)
      ? existingSettings[0]
      : existingSettings;

    if (!settings) {
      return null;
    }

    // Update using the ID (keeping stored secrets when the masked value is sent back)
    const result = await settingsController.update(settings.id, {
      values: restoreSecrets(settings.values, values),
    });
    return sanitizeSettingRow(result);
  } catch (error) {
    console.error('Error in updateSettingsByNameAction:', error);
    return null;
  }
}
