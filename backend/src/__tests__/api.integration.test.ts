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
    it('应返回参数化 SQL 与按序参数', async () => {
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
      expect(res.body.sql).toBe('SELECT * FROM users WHERE username LIKE ? AND age > ?');
      expect(res.body.params).toEqual(['%test%', 18]);
    });

    it('应处理多层混合嵌套并保持参数顺序', async () => {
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
      expect(res.body.sql).toBe("SELECT * FROM users WHERE age > ? AND (status = ? OR status = ?)");
      expect(res.body.params).toEqual([18, 'active', 'inactive']);
    });

    it('注入输入只进入参数，不出现在 SQL 文本中', async () => {
      const injected = "x'; DROP TABLE users; --";
      const res = await request(app)
        .post('/api/convert/sql')
        .send({ combinator: 'and', rules: [{ field: 'username', operator: '=', value: injected }] });
      expect(res.status).toBe(200);
      expect(res.body.sql).toBe('SELECT * FROM users WHERE username = ?');
      expect(res.body.sql).not.toContain('DROP');
      expect(res.body.params).toEqual([injected]);
    });

    it('同一请求重复转换结果稳定', async () => {
      const body = {
        combinator: 'and',
        rules: [
          { field: 'status', operator: 'in', value: ['active', 'banned'] },
          { field: 'age', operator: 'between', value: [18, 30] },
        ],
      };
      const [first, second] = await Promise.all([
        request(app).post('/api/convert/sql').send(body),
        request(app).post('/api/convert/sql').send(body),
      ]);
      expect(first.status).toBe(200);
      expect(second.body).toEqual(first.body);
    });

    it('应拒绝未知字段并指出节点路径', async () => {
      const res = await request(app)
        .post('/api/convert/sql')
        .send({ combinator: 'and', rules: [{ field: 'invalid_field', operator: '=', value: 'x' }] });
      expect(res.status).toBe(400);
      expect(res.body.success).toBe(false);
      expect(res.body.error.code).toBe(2004);
      expect(res.body.error.details).toContain('$.rules[0]');
    });

    it('应拒绝嵌套深处的错误并携带完整路径', async () => {
      const res = await request(app)
        .post('/api/convert/sql')
        .send({
          combinator: 'and',
          rules: [
            { field: 'username', operator: '=', value: 'x' },
            { combinator: 'or', rules: [{ field: 'bad', operator: '=', value: 'x' }] },
          ],
        });
      expect(res.status).toBe(400);
      expect(res.body.error.details).toContain('$.rules[1].rules[0]');
    });

    it('应拒绝无效操作符与类型不匹配的操作符', async () => {
      const res1 = await request(app)
        .post('/api/convert/sql')
        .send({ combinator: 'and', rules: [{ field: 'username', operator: 'INVALID', value: 'x' }] });
      expect(res1.status).toBe(400);
      expect(res1.body.error.code).toBe(2003);

      const res2 = await request(app)
        .post('/api/convert/sql')
        .send({ combinator: 'and', rules: [{ field: 'age', operator: 'contains', value: 'x' }] });
      expect(res2.status).toBe(400);
      expect(res2.body.error.code).toBe(2003);
    });

    it('应拒绝无效组合器', async () => {
      const res = await request(app)
        .post('/api/convert/sql')
        .send({ combinator: 'xor', rules: [{ field: 'username', operator: '=', value: 'test' }] });
      expect(res.status).toBe(400);
      expect(res.body.error.code).toBe(2002);
    });

    it('应拒绝空请求体与空条件组', async () => {
      const res1 = await request(app).post('/api/convert/sql').send({});
      expect(res1.status).toBe(400);
      expect(res1.body.success).toBe(false);

      const res2 = await request(app).post('/api/convert/sql').send({ combinator: 'and', rules: [] });
      expect(res2.status).toBe(400);
      expect(res2.body.error.code).toBe(2008);
    });

    it('应拒绝非有限数值', async () => {
      const res = await request(app)
        .post('/api/convert/sql')
        .send({ combinator: 'and', rules: [{ field: 'age', operator: '=', value: '1e999' }] });
      expect(res.status).toBe(400);
      expect(res.body.error.code).toBe(2005);
    });

    it('应拒绝超深嵌套', async () => {
      let group: Record<string, unknown> = { combinator: 'and', rules: [{ field: 'username', operator: '=', value: 'x' }] };
      for (let i = 0; i < 11; i++) group = { combinator: 'and', rules: [group] };
      const res = await request(app).post('/api/convert/sql').send(group);
      expect(res.status).toBe(400);
      expect(res.body.error.code).toBe(2006);
    });

    it('应拒绝节点总数超限', async () => {
      const group = {
        combinator: 'and',
        rules: Array.from({ length: 3 }, () => ({
          combinator: 'or',
          rules: Array.from({ length: 40 }, () => ({ field: 'username', operator: '=', value: 'x' })),
        })),
      };
      const res = await request(app).post('/api/convert/sql').send(group);
      expect(res.status).toBe(400);
      expect(res.body.error.code).toBe(2007);
    });

    it('应拒绝危险对象键且不发生原型污染', async () => {
      const res = await request(app)
        .post('/api/convert/sql')
        .set('Content-Type', 'application/json')
        .send('{"combinator":"and","rules":[{"field":"username","operator":"=","value":"x","__proto__":{"polluted":true}}]}');
      expect(res.status).toBe(400);
      expect(res.body.error.code).toBe(4002);
      expect(({} as Record<string, unknown>).polluted).toBeUndefined();
    });
  });

  describe('POST /api/convert/es', () => {
    it('应将有效查询转换为 ES DSL（返回结构不变）', async () => {
      const res = await request(app)
        .post('/api/convert/es')
        .send({ combinator: 'and', rules: [{ field: 'status', operator: '=', value: 'active' }] });
      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.query).toEqual({ query: { bool: { must: [{ term: { status: 'active' } }] } } });
    });

    it('应处理数组与空值条件', async () => {
      const res = await request(app)
        .post('/api/convert/es')
        .send({
          combinator: 'or',
          rules: [
            { field: 'status', operator: 'in', value: ['active', 'banned'] },
            { field: 'email', operator: 'is_null', value: '' },
          ],
        });
      expect(res.status).toBe(200);
      expect(res.body.query.query).toEqual({
        bool: {
          should: [
            { terms: { status: ['active', 'banned'] } },
            { bool: { must_not: [{ exists: { field: 'email' } }] } },
          ],
          minimum_should_match: 1,
        },
      });
    });

    it('应拒绝无效查询并返回统一错误结构', async () => {
      const res = await request(app)
        .post('/api/convert/es')
        .send({ combinator: 'and', rules: [{ field: 'bad', operator: '=', value: 'x' }] });
      expect(res.status).toBe(400);
      expect(res.body.success).toBe(false);
      expect(res.body.error).toHaveProperty('code');
      expect(res.body.error).toHaveProperty('message');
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
