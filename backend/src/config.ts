import { config as dotenvConfig } from 'dotenv';

// 加载 .env 文件（需在读取 process.env 之前）
dotenvConfig();

// 环境配置
export const config = {
  // 服务器配置
  port: parseInt(process.env.PORT || '3000', 10),
  nodeEnv: process.env.NODE_ENV || 'development',
  
  // 日志配置
  logLevel: process.env.LOG_LEVEL || 'info',
  logFormat: process.env.LOG_FORMAT || 'json',
  
  // 安全配置
  corsOrigins: process.env.CORS_ORIGINS?.split(',') || ['http://localhost:8082', 'http://localhost:5173'],
  rateLimitWindowMs: parseInt(process.env.RATE_LIMIT_WINDOW_MS || '60000', 10),
  rateLimitMax: parseInt(process.env.RATE_LIMIT_MAX || '100', 10),
  
  // 查询配置
  maxQueryDepth: parseInt(process.env.MAX_QUERY_DEPTH || '10', 10),
  maxRulesPerGroup: parseInt(process.env.MAX_RULES_PER_GROUP || '50', 10),
  maxQueryNodes: parseInt(process.env.MAX_QUERY_NODES || '100', 10),
  defaultTableName: process.env.DEFAULT_TABLE_NAME || 'users',
  
  // API 配置
  apiPrefix: process.env.API_PREFIX || '/api',
  enableSwagger: process.env.ENABLE_SWAGGER !== 'false',
};

export const isProduction = config.nodeEnv === 'production';
export const isDevelopment = config.nodeEnv === 'development';
