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
    it('应将有效查询转换为占位符 SQL 并返回 params', async () => {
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
      expect(res.body.sql).toContain('username');
      expect(res.body.sql).toContain('age');
      // 占位符化：语句中只有 ?，值在 params 中
      expect(res.body.sql).toContain('?');
      expect(res.body.params).toEqual(['%test%', 18]);
    });

    it('注入输入不进入 SQL 语句，只作为参数', async () => {
      const res = await request(app)
        .post('/api/convert/sql')
        .send({
          combinator: 'and',
          rules: [{ field: 'username', operator: '=', value: "x'; DROP TABLE users; --" }],
        });
      expect(res.status).toBe(200);
      expect(res.body.sql).toBe('SELECT * FROM users WHERE username = ?');
      expect(res.body.sql).not.toContain('DROP');
      expect(res.body.params).toEqual(["x'; DROP TABLE users; --"]);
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
      expect(res.body.error.path).toBe('root.rules[0]');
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

    it('应拒绝空条件组', async () => {
      const res = await request(app)
        .post('/api/convert/sql')
        .send({ combinator: 'and', rules: [] });
      expect(res.status).toBe(400);
      expect(res.body.success).toBe(false);
      expect(res.body.error.code).toBe(2008);
    });

    it('应拒绝危险对象键（原型污染）', async () => {
      const res = await request(app)
        .post('/api/convert/sql')
        .set('Content-Type', 'application/json')
        .send('{"combinator":"and","rules":[{"field":"username","operator":"=","value":"x","__proto__":{"polluted":true}}]}');
      expect(res.status).toBe(400);
      expect(res.body.success).toBe(false);
      expect(res.body.error.code).toBe(2010);
    });

    it('应拒绝超深嵌套', async () => {
      let node: any = { combinator: 'and', rules: [{ field: 'age', operator: '=', value: 1 }] };
      const root = node;
      for (let i = 0; i < 15; i++) {
        const child = { combinator: 'and', rules: [{ field: 'age', operator: '=', value: 1 }] };
        node.rules.push(child);
        node = child;
      }
      const res = await request(app).post('/api/convert/sql').send(root);
      expect(res.status).toBe(400);
      expect(res.body.error.code).toBe(2006);
    });

    it('应拒绝节点总数超限', async () => {
      const rules = Array.from({ length: 60 }, () => ({ field: 'age', operator: '=', value: 1 }));
      const res = await request(app).post('/api/convert/sql').send({ combinator: 'and', rules });
      expect(res.status).toBe(400);
      // 60 > maxRulesPerGroup(50)，命中单组规则数上限
      expect([2007, 2009]).toContain(res.body.error.code);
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
  });

  describe('404 处理', () => {
    it('应对不存在的路由返回 404', async () => {
      const res = await request(app).get('/api/nonexistent');
      expect(res.status).toBe(404);
      expect(res.body.success).toBe(false);
    });
  });
});
