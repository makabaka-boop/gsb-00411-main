import request from 'supertest';
import { app } from '../index';
import { getFieldConfigStore, closeFieldsConfig } from '../fields-loader';

describe('API 集成测试', () => {
  afterAll(() => {
    closeFieldsConfig();
  });

  describe('GET /health', () => {
    it('应返回健康状态', async () => {
      const res = await request(app).get('/health');
      expect(res.status).toBe(200);
      expect(res.body.status).toBe('ok');
      expect(res.body).toHaveProperty('timestamp');
      expect(res.body).toHaveProperty('version');
    });
  });

  describe('GET /api/fields', () => {
    it('应返回字段列表', async () => {
      const res = await request(app).get('/api/fields');
      expect(res.status).toBe(200);
      expect(res.body.fields).toBeInstanceOf(Array);
      expect(res.body.fields.length).toBeGreaterThan(0);
      expect(res.body.fields[0]).toHaveProperty('name');
      expect(res.body.fields[0]).toHaveProperty('label');
      expect(res.body.fields[0]).toHaveProperty('type');
    });
  });

  describe('GET /api/operators', () => {
    it('应返回操作符列表', async () => {
      const res = await request(app).get('/api/operators');
      expect(res.status).toBe(200);
      expect(res.body.operators).toBeInstanceOf(Array);
      expect(res.body.operators.length).toBeGreaterThan(0);
      expect(res.body.operators[0]).toHaveProperty('name');
      expect(res.body.operators[0]).toHaveProperty('types');
    });
  });

  describe('POST /api/convert/sql', () => {
    it('应将有效查询转换为参数化 SQL', async () => {
      const res = await request(app)
        .post('/api/convert/sql')
        .send({
          combinator: 'and',
          rules: [
            { field: 'username', operator: 'contains', value: 'test' },
            { field: 'age', operator: '>', value: 18 },
          ],
        });
      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.sql).toContain('SELECT * FROM');
      expect(res.body.sql).toContain('$1');
      expect(res.body.sql).toContain('$2');
      expect(Array.isArray(res.body.params)).toBe(true);
      expect(res.body.params).toEqual(['%test%', 18]);
    });

    it('应拒绝无效字段名', async () => {
      const res = await request(app)
        .post('/api/convert/sql')
        .send({
          combinator: 'and',
          rules: [{ field: 'invalid_field', operator: '=', value: 'x' }],
        });
      expect(res.status).toBe(400);
      expect(res.body.success).toBe(false);
      expect(res.body.error.code).toBe(2004);
    });

    it('应拒绝无效操作符', async () => {
      const res = await request(app)
        .post('/api/convert/sql')
        .send({
          combinator: 'and',
          rules: [{ field: 'username', operator: 'INVALID', value: 'x' }],
        });
      expect(res.status).toBe(400);
      expect(res.body.success).toBe(false);
      expect(res.body.error.code).toBe(2003);
    });

    it('应拒绝无效组合器', async () => {
      const res = await request(app)
        .post('/api/convert/sql')
        .send({
          combinator: 'xor',
          rules: [{ field: 'username', operator: '=', value: 'test' }],
        });
      expect(res.status).toBe(400);
      expect(res.body.success).toBe(false);
      expect(res.body.error.code).toBe(2002);
    });

    it('应拒绝空请求体', async () => {
      const res = await request(app)
        .post('/api/convert/sql')
        .send({});
      expect(res.status).toBe(400);
      expect(res.body.success).toBe(false);
    });

    it('应处理嵌套规则组', async () => {
      const res = await request(app)
        .post('/api/convert/sql')
        .send({
          combinator: 'and',
          rules: [
            { field: 'age', operator: '>', value: 18 },
            {
              combinator: 'or',
              rules: [
                { field: 'status', operator: '=', value: 'active' },
                { field: 'status', operator: '=', value: 'inactive' },
              ],
            },
          ],
        });
      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.sql).toContain('AND');
      expect(res.body.sql).toContain('OR');
      expect(res.body.params).toEqual([18, 'active', 'inactive']);
    });

    it('应拒绝空条件组', async () => {
      const res = await request(app)
        .post('/api/convert/sql')
        .send({
          combinator: 'and',
          rules: [],
        });
      expect(res.status).toBe(400);
      expect(res.body.success).toBe(false);
    });

    it('应安全处理 SQL 注入尝试', async () => {
      const res = await request(app)
        .post('/api/convert/sql')
        .send({
          combinator: 'and',
          rules: [
            {
              field: 'username',
              operator: '=',
              value: "'; DROP TABLE users; --",
            },
          ],
        });
      expect(res.status).toBe(200);
      expect(res.body.sql).not.toContain('DROP TABLE');
      expect(res.body.sql).toContain('$1');
      expect(res.body.params).toContain("'; DROP TABLE users; --");
    });

    it('错误详情应包含节点路径', async () => {
      const res = await request(app)
        .post('/api/convert/sql')
        .send({
          combinator: 'and',
          rules: [
            { field: 'age', operator: '>', value: 18 },
            {
              combinator: 'or',
              rules: [
                { field: 'nonexistent', operator: '=', value: 'x' },
              ],
            },
          ],
        });
      expect(res.status).toBe(400);
      expect(res.body.error.details).toContain('rules[1]');
    });

    it('应拒绝字段类型不匹配的操作符', async () => {
      const res = await request(app)
        .post('/api/convert/sql')
        .send({
          combinator: 'and',
          rules: [{ field: 'username', operator: '>', value: 5 }],
        });
      expect(res.status).toBe(400);
      expect(res.body.error.code).toBe(2003);
    });
  });

  describe('POST /api/convert/es', () => {
    it('应将有效查询转换为 ES DSL', async () => {
      const res = await request(app)
        .post('/api/convert/es')
        .send({
          combinator: 'and',
          rules: [{ field: 'status', operator: '=', value: 'active' }],
        });
      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.query).toHaveProperty('query');
      expect(res.body.query.query).toHaveProperty('bool');
    });

    it('应拒绝无效查询', async () => {
      const res = await request(app)
        .post('/api/convert/es')
        .send({ combinator: 'and', rules: [{ field: 'bad', operator: '=', value: 'x' }] });
      expect(res.status).toBe(400);
      expect(res.body.success).toBe(false);
    });

    it('应正确处理多层嵌套', async () => {
      const res = await request(app)
        .post('/api/convert/es')
        .send({
          combinator: 'and',
          rules: [
            { field: 'age', operator: '>', value: 18 },
            {
              combinator: 'or',
              rules: [
                { field: 'status', operator: '=', value: 'active' },
                {
                  combinator: 'and',
                  rules: [
                    { field: 'balance', operator: '>=', value: 100 },
                  ],
                },
              ],
            },
          ],
        });
      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.query.query.bool.must).toBeDefined();
    });
  });

  describe('POST /api/admin/reload-config', () => {
    it('应能触发配置重载', async () => {
      const res = await request(app)
        .post('/api/admin/reload-config')
        .send();
      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
    });
  });

  describe('404 处理', () => {
    it('应对不存在的路由返回 404', async () => {
      const res = await request(app).get('/api/nonexistent');
      expect(res.status).toBe(404);
      expect(res.body.success).toBe(false);
    });
  });
});
