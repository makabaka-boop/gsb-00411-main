import { resolve } from 'path';
import { createFieldConfigStore } from './query-engine/config-store';
import { logger } from './logger';
import { FieldConfig, OperatorConfig } from './query-engine/types';

type StoreType = ReturnType<typeof createFieldConfigStore>;

let store: StoreType | null = null;

function getStore(): StoreType {
  if (!store) {
    const configPath = process.env.FIELDS_CONFIG_PATH
      || resolve(process.cwd(), 'fields-config.json');
    store = createFieldConfigStore(configPath, logger);
  }
  return store;
}

export type { FieldOption, FieldConfig, OperatorConfig } from './query-engine/types';

export function loadFieldsConfig() {
  return getStore().getConfig();
}

export function getFields(): FieldConfig[] {
  return getStore().getFields();
}

export function getOperators(): OperatorConfig[] {
  return getStore().getOperators();
}

export function getValidFieldNames(): string[] {
  return getStore().getValidFieldNames();
}

export function getValidOperatorNames(): string[] {
  return getStore().getValidOperatorNames();
}

export function reloadFieldsConfig(): void {
  getStore().reload();
}

export function getFieldConfigStore(): StoreType {
  return getStore();
}

export function closeFieldsConfig(): void {
  if (store) {
    store.close();
    store = null;
  }
}
