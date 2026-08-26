import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import rateLimit from 'express-rate-limit';
import swaggerUi from 'swagger-ui-express';
import { config, isProduction } from './config';
import { logger, requestLogger } from './logger';
import { errorHandler, AppError, ErrorCode } from './errors';
import { validateAndSanitizeQuery } from './validator';
import { convertToSQL, convertToSQLWithParams, convertToES } from './converters';
import { swaggerSpec } from './swagger';
import { getFields, getOperators, getFieldConfigStore } from './fields-loader';
import { mapEngineError } from './compat';
import { createQueryEngine } from './query-engine';

const app = express();

const queryEngine = createQueryEngine({
  logger,
  watchConfig: !isProduction,
  queryOptions: {
    maxDepth: config.maxQueryDepth,
    maxNodes: config.maxRulesPerGroup * 10,
    maxRulesPerGroup: config.maxRulesPerGroup,
  },
});

app.use(helmet({
  contentSecurityPolicy: false,
  crossOriginEmbedderPolicy: false,
}));

app.use(cors({
  origin: config.corsOrigins,
  methods: ['GET', 'POST', 'OPTIONS'],
  allowedHeaders: ['Content-Type', 'Authorization'],
  credentials: true,
}));

app.use(express.json({ limit: '1mb' }));

app.use(requestLogger);

const limiter = rateLimit({
  windowMs: config.rateLimitWindowMs,
  max: config.rateLimitMax,
  message: {
    success: false,
    error: {
      code: ErrorCode.RATE_LIMIT_EXCEEDED,
      message: '请求频率超限，请稍后重试',
    },
  },
  standardHeaders: true,
  legacyHeaders: false,
});
app.use('/api', limiter);

if (config.enableSwagger) {
  app.use('/api-docs', swaggerUi.serve, swaggerUi.setup(swaggerSpec, {
    customCss: '.swagger-ui .topbar { display: none }',
    customSiteTitle: 'Query Builder API 文档',
  }));
  app.get('/api-docs.json', (req, res) => res.json(swaggerSpec));
}

app.get('/health', (req, res) => {
  res.json({
    status: 'ok',
    timestamp: new Date().toISOString(),
    version: '1.0.0',
    environment: config.nodeEnv,
  });
});

app.post('/api/convert/sql', (req, res, next) => {
  try {
    const query = validateAndSanitizeQuery(req.body);
    const result = convertToSQLWithParams(query, config.defaultTableName);
    logger.info('SQL conversion successful', {
      rulesCount: query.rules.length,
      paramsCount: result.params.length,
    });
    res.json({
      success: true,
      sql: result.sql,
      params: result.params,
    });
  } catch (error) {
    next(error);
  }
});

app.post('/api/convert/es', (req, res, next) => {
  try {
    const query = validateAndSanitizeQuery(req.body);
    const result = convertToES(query);
    logger.info('ES conversion successful', { rulesCount: query.rules.length });
    res.json({ success: true, query: result });
  } catch (error) {
    next(error);
  }
});

app.get('/api/fields', (req, res) => {
  res.json({ fields: getFields() });
});

app.get('/api/operators', (req, res) => {
  res.json({ operators: getOperators() });
});

app.post('/api/admin/reload-config', (req, res, next) => {
  try {
    getFieldConfigStore().reload();
    res.json({ success: true, message: '配置已重新加载' });
  } catch (error) {
    next(mapEngineError(error));
  }
});

app.use((req, res) => {
  res.status(404).json({
    success: false,
    error: {
      code: ErrorCode.NOT_FOUND,
      message: '接口不存在',
    },
  });
});

app.use(errorHandler);

export { app, queryEngine };

if (require.main === module) {
  app.listen(config.port, () => {
    logger.info(`Server started`, {
      port: config.port,
      environment: config.nodeEnv,
      swagger: config.enableSwagger ? `http://localhost:${config.port}/api-docs` : 'disabled',
    });
  });
}
