import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import rateLimit from 'express-rate-limit';
import swaggerUi from 'swagger-ui-express';
import { config, isProduction } from './config';
import { logger, requestLogger } from './logger';
import { errorHandler, AppError, ErrorCode } from './errors';
import { convertToSql, convertToEs, PipelineOptions } from './query/pipeline';
import { getFieldConfigStore } from './query/fields-store';
import { swaggerSpec } from './swagger';
import { getFields, getOperators } from './fields-loader';

// 请求级转换选项：请求开始时获取一次配置快照，整个请求期间视图一致
function buildPipelineOptions(): PipelineOptions {
  return {
    snapshot: getFieldConfigStore().getSnapshot(),
    limits: {
      maxDepth: config.maxQueryDepth,
      maxNodes: config.maxQueryNodes,
      maxRulesPerGroup: config.maxRulesPerGroup,
    },
  };
}

const app = express();

// 安全中间件
app.use(helmet({
  contentSecurityPolicy: false,
  crossOriginEmbedderPolicy: false,
}));

// CORS 配置
app.use(cors({
  origin: config.corsOrigins,
  methods: ['GET', 'POST', 'OPTIONS'],
  allowedHeaders: ['Content-Type', 'Authorization'],
  credentials: true,
}));

// 请求体解析
app.use(express.json({ limit: '1mb' }));

// 请求日志
app.use(requestLogger);

// 速率限制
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

// Swagger 文档
if (config.enableSwagger) {
  app.use('/api-docs', swaggerUi.serve, swaggerUi.setup(swaggerSpec, {
    customCss: '.swagger-ui .topbar { display: none }',
    customSiteTitle: 'Query Builder API 文档',
  }));
  app.get('/api-docs.json', (req, res) => res.json(swaggerSpec));
}

/**
 * @swagger
 * /health:
 *   get:
 *     summary: 健康检查
 *     tags: [系统]
 *     responses:
 *       200:
 *         description: 服务正常
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 status: { type: string, example: ok }
 *                 timestamp: { type: string, format: date-time }
 *                 version: { type: string, example: '1.0.0' }
 */
app.get('/health', (req, res) => {
  res.json({ 
    status: 'ok', 
    timestamp: new Date().toISOString(),
    version: '1.0.0',
    environment: config.nodeEnv,
  });
});

/**
 * @swagger
 * /api/convert/sql:
 *   post:
 *     summary: 转换为 SQL
 *     description: 将查询条件转换为 SQL SELECT 语句
 *     tags: [转换]
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             $ref: '#/components/schemas/RuleGroup'
 *           example:
 *             combinator: and
 *             rules:
 *               - field: username
 *                 operator: contains
 *                 value: test
 *               - field: age
 *                 operator: '>'
 *                 value: 18
 *     responses:
 *       200:
 *         description: 转换成功
 *         content:
 *           application/json:
 *             schema:
 *               $ref: '#/components/schemas/SQLResponse'
 *       400:
 *         description: 请求参数错误
 *         content:
 *           application/json:
 *             schema:
 *               $ref: '#/components/schemas/ErrorResponse'
 */
app.post('/api/convert/sql', (req, res, next) => {
  try {
    const result = convertToSql(req.body, {
      ...buildPipelineOptions(),
      tableName: config.defaultTableName,
    });
    logger.info('SQL conversion successful', { paramCount: result.params.length });
    res.json({ success: true, sql: result.sql, params: result.params });
  } catch (error) {
    next(error);
  }
});

/**
 * @swagger
 * /api/convert/es:
 *   post:
 *     summary: 转换为 Elasticsearch DSL
 *     description: 将查询条件转换为 Elasticsearch bool query
 *     tags: [转换]
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             $ref: '#/components/schemas/RuleGroup'
 *           example:
 *             combinator: or
 *             rules:
 *               - field: status
 *                 operator: '='
 *                 value: active
 *               - combinator: and
 *                 rules:
 *                   - field: age
 *                     operator: '>='
 *                     value: 18
 *                   - field: age
 *                     operator: '<='
 *                     value: 30
 *     responses:
 *       200:
 *         description: 转换成功
 *         content:
 *           application/json:
 *             schema:
 *               $ref: '#/components/schemas/ESResponse'
 *       400:
 *         description: 请求参数错误
 *         content:
 *           application/json:
 *             schema:
 *               $ref: '#/components/schemas/ErrorResponse'
 */
app.post('/api/convert/es', (req, res, next) => {
  try {
    const result = convertToEs(req.body, buildPipelineOptions());
    logger.info('ES conversion successful');
    res.json({ success: true, query: result });
  } catch (error) {
    next(error);
  }
});

/**
 * @swagger
 * /api/fields:
 *   get:
 *     summary: 获取可用字段
 *     description: 返回所有可用于查询的字段配置
 *     tags: [配置]
 *     responses:
 *       200:
 *         description: 字段列表
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 fields:
 *                   type: array
 *                   items:
 *                     $ref: '#/components/schemas/Field'
 */
app.get('/api/fields', (req, res) => {
  res.json({ fields: getFields() });
});

/**
 * @swagger
 * /api/operators:
 *   get:
 *     summary: 获取操作符列表
 *     description: 返回所有支持的查询操作符
 *     tags: [配置]
 *     responses:
 *       200:
 *         description: 操作符列表
 */
app.get('/api/operators', (req, res) => {
  res.json({ operators: getOperators() });
});

// 404 处理
app.use((req, res) => {
  res.status(404).json({
    success: false,
    error: {
      code: ErrorCode.NOT_FOUND,
      message: '接口不存在',
    },
  });
});

// 错误处理
app.use(errorHandler);

// 导出 app 供测试使用
export { app };

// 启动服务（仅在直接运行时）
if (require.main === module) {
  // 字段配置热更新：文件变更后原子换快照，失败保留上一份有效配置
  getFieldConfigStore().startWatching();

  app.listen(config.port, () => {
    logger.info(`Server started`, {
      port: config.port,
      environment: config.nodeEnv,
      swagger: config.enableSwagger ? `http://localhost:${config.port}/api-docs` : 'disabled',
    });
  });
}
