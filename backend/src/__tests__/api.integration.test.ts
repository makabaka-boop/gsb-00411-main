import request from 'supertest';
import { app } from '../index';

describe('API 集成测试', () => {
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
    it('应将有效查询转换为占位符 SQL 与有序参数', async () => {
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
      expect(res.body.sql).not.toContain('test');
      expect(res.body.params).toEqual(['%test%', 18]);
    });

    it('应拒绝无效字段名并指出节点路径', async () => {
      const res = await request(app)
        .post('/api/convert/sql')
        .send({
          combinator: 'and',
          rules: [{ field: 'invalid_field', operator: '=', value: 'x' }],
        });
      expect(res.status).toBe(400);
      expect(res.body.success).toBe(false);
      expect(res.body.error.code).toBe(2004);
      expect(res.body.error.path).toBe('$.rules[0].field');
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
      expect(res.body.error.path).toBe('$.rules[0].operator');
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
      const res = await request(app).post('/api/convert/sql').send({});
      expect(res.status).toBe(400);
      expect(res.body.success).toBe(false);
      expect(res.body.error).toHaveProperty('code');
    });

    it('应拒绝空条件组', async () => {
      const res = await request(app)
        .post('/api/convert/sql')
        .send({ combinator: 'and', rules: [] });
      expect(res.status).toBe(400);
      expect(res.body.error.code).toBe(2008);
      expect(res.body.error.path).toBe('$');
    });

    it('应拒绝非有限数值', async () => {
      const res = await request(app)
        .post('/api/convert/sql')
        .send({
          combinator: 'and',
          rules: [{ field: 'age', operator: '>', value: 1e999 }],
        });
      expect(res.status).toBe(400);
      expect(res.body.error.code).toBe(2005);
    });

    it('应处理嵌套规则组并保持参数顺序', async () => {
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
      expect(res.body.sql).toContain('(');
      expect(res.body.params).toEqual([18, 'active', 'inactive']);
    });

    it('SQL 注入输入必须全部参数化', async () => {
      const injection = "'; DROP TABLE users; --";
      const res = await request(app)
        .post('/api/convert/sql')
        .send({
          combinator: 'and',
          rules: [{ field: 'username', operator: '=', value: injection }],
        });
      expect(res.status).toBe(200);
      expect(res.body.sql).not.toContain('DROP');
      expect(res.body.sql).not.toContain('--');
      expect(res.body.params).toContain(injection);
    });
  });

  describe('POST /api/convert/es', () => {
    it('应将有效查询转换为 ES DSL（返回字段保持兼容）', async () => {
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

    it('OR 组应包含 minimum_should_match', async () => {
      const res = await request(app)
        .post('/api/convert/es')
        .send({
          combinator: 'or',
          rules: [
            { field: 'status', operator: '=', value: 'active' },
            { field: 'status', operator: '=', value: 'inactive' },
          ],
        });
      expect(res.status).toBe(200);
      expect(res.body.query.query.bool.minimum_should_match).toBe(1);
      expect(res.body.query.query.bool.should).toHaveLength(2);
    });

    it('应拒绝无效查询并返回统一错误结构', async () => {
      const res = await request(app)
        .post('/api/convert/es')
        .send({ combinator: 'and', rules: [{ field: 'bad', operator: '=', value: 'x' }] });
      expect(res.status).toBe(400);
      expect(res.body.success).toBe(false);
      expect(res.body.error.code).toBe(2004);
      expect(res.body.error.path).toBe('$.rules[0].field');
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
