import { readFileSync } from 'fs';
import { resolve } from 'path';
import { logger } from './logger';

export interface FieldOption {
  value: string;
  label: string;
}

export interface FieldConfig {
  name: string;
  label: string;
  type: string;
  options?: FieldOption[];
}

export interface OperatorConfig {
  name: string;
  label: string;
  types: string[];
}

interface FieldsConfigData {
  fields: FieldConfig[];
  operators: OperatorConfig[];
}

let cachedConfig: FieldsConfigData | null = null;

/**
 * 从配置文件加载字段和操作符配置
 * 支持通过 FIELDS_CONFIG_PATH 环境变量指定自定义配置文件路径
 */
export function loadFieldsConfig(): FieldsConfigData {
  if (cachedConfig) return cachedConfig;

  const configPath = process.env.FIELDS_CONFIG_PATH
    || resolve(process.cwd(), 'fields-config.json');

  try {
    const raw = readFileSync(configPath, 'utf-8');
    cachedConfig = JSON.parse(raw) as FieldsConfigData;
    logger.info('Fields config loaded', { path: configPath, fieldsCount: cachedConfig.fields.length, operatorsCount: cachedConfig.operators.length });
    return cachedConfig;
  } catch (err) {
    logger.error('Failed to load fields config, using empty defaults', { path: configPath, error: String(err) });
    cachedConfig = { fields: [], operators: [] };
    return cachedConfig;
  }
}

export function getFields(): FieldConfig[] {
  return loadFieldsConfig().fields;
}

export function getOperators(): OperatorConfig[] {
  return loadFieldsConfig().operators;
}

export function getValidFieldNames(): string[] {
  return getFields().map(f => f.name);
}

export function getValidOperatorNames(): string[] {
  return getOperators().map(o => o.name);
}
