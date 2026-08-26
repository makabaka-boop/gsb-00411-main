import swaggerJsdoc from 'swagger-jsdoc';
import { config } from './config';

const options: swaggerJsdoc.Options = {
  definition: {
    openapi: '3.0.0',
    info: {
      title: 'Query Builder API',
      version: '1.0.0',
      description: `
## 查询构建器 API 文档

将可视化查询条件转换为 SQL 和 Elasticsearch DSL。

### 功能特性
- 支持嵌套条件组（AND/OR）
- 支持多种操作符（等于、包含、范围等）
- 实时转换为 SQL 和 ES DSL
- 完整的输入验证和错误处理

### 错误码说明
| 错误码 | 说明 |
|--------|------|
| 1xxx | 通用错误 |
| 2xxx | 查询相关错误 |
| 3xxx | 转换错误 |
| 4xxx | 安全错误 |
      `,
      contact: {
        name: 'API Support',
      },
    },
    servers: [
      {
        url: `http://localhost:${config.port}`,
        description: '开发服务器',
      },
    ],
    components: {
      schemas: {
        Rule: {
          type: 'object',
          required: ['field', 'operator'],
          properties: {
            field: {
              type: 'string',
              description: '字段名',
              example: 'username',
            },
            operator: {
              type: 'string',
              description: '操作符',
              enum: ['=', '!=', '<', '<=', '>', '>=', 'contains', 'not_contains', 'starts_with', 'ends_with', 'is_null', 'is_not_null', 'in', 'not_in', 'between'],
              example: 'contains',
            },
            value: {
              oneOf: [
                { type: 'string' },
                { type: 'number' },
                { type: 'array', items: { type: 'string' } },
                { type: 'array', items: { type: 'number' } },
              ],
              description: '字段值',
              example: 'test',
            },
          },
        },
        RuleGroup: {
          type: 'object',
          required: ['combinator', 'rules'],
          properties: {
            combinator: {
              type: 'string',
              enum: ['and', 'or'],
              description: '条件组合方式',
              example: 'and',
            },
            rules: {
              type: 'array',
              items: {
                oneOf: [
                  { $ref: '#/components/schemas/Rule' },
                  { $ref: '#/components/schemas/RuleGroup' },
                ],
              },
              description: '规则列表（可嵌套）',
            },
          },
        },
        SQLResponse: {
          type: 'object',
          properties: {
            success: { type: 'boolean', example: true },
            sql: {
              type: 'string',
              description: 'SQL 语句，所有用户值均以 $1, $2 ... 占位符出现，不拼接任何字面量值',
              example: "SELECT * FROM users WHERE username LIKE $1 ESCAPE '\\' AND age > $2",
            },
            params: {
              type: 'array',
              description: '与占位符顺序一一对应的绑定参数（顺序确定，可直接用于参数化查询）',
              items: {
                oneOf: [{ type: 'string' }, { type: 'number' }],
              },
              example: ['%test%', 18],
            },
          },
        },
        ESResponse: {
          type: 'object',
          properties: {
            success: { type: 'boolean', example: true },
            query: {
              type: 'object',
              description: 'Elasticsearch DSL 查询对象',
            },
          },
        },
        ErrorResponse: {
          type: 'object',
          properties: {
            success: { type: 'boolean', example: false },
            error: {
              type: 'object',
              properties: {
                code: { type: 'integer', example: 2001 },
                message: { type: 'string', example: '查询结构无效' },
                details: { type: 'string', example: '详细错误信息' },
                path: { type: 'string', example: '$.rules[0].field', description: '出错节点路径（如适用）' },
              },
            },
          },
        },
        Field: {
          type: 'object',
          properties: {
            name: { type: 'string', example: 'username' },
            label: { type: 'string', example: '用户名' },
            type: { type: 'string', enum: ['text', 'number', 'date', 'select'] },
            options: {
              type: 'array',
              items: {
                type: 'object',
                properties: {
                  value: { type: 'string' },
                  label: { type: 'string' },
                },
              },
            },
          },
        },
      },
    },
  },
  apis: ['./src/index.ts', './dist/index.js'],
};

export const swaggerSpec = swaggerJsdoc(options);
