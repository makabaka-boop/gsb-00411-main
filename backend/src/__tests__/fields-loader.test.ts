import { mkdtempSync, writeFileSync, rmSync, unlinkSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { FieldConfigStore } from '../fields-loader';

const validV1 = JSON.stringify({
  fields: [{ name: 'username', label: '用户名', type: 'text' }],
  operators: [{ name: '=', label: '等于', types: ['text'] }],
});

const validV2 = JSON.stringify({
  fields: [{ name: 'email', label: '邮箱', type: 'text' }],
  operators: [{ name: 'contains', label: '包含', types: ['text'] }],
});

describe('FieldConfigStore', () => {
  let dir: string;
  let configFile: string;

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'fields-config-'));
    configFile = join(dir, 'fields-config.json');
  });

  afterEach(() => {
    rmSync(dir, { recursive: true, force: true });
  });

  it('初始加载成功后返回配置快照', () => {
    writeFileSync(configFile, validV1);
    const store = new FieldConfigStore(configFile);
    const snapshot = store.getSnapshot();
    expect(snapshot.fields).toHaveLength(1);
    expect(snapshot.fields[0].name).toBe('username');
    expect(snapshot.operators[0].name).toBe('=');
  });

  it('初始加载失败（文件不存在）应回退为空配置', () => {
    const store = new FieldConfigStore(configFile);
    const snapshot = store.getSnapshot();
    expect(snapshot.fields).toEqual([]);
    expect(snapshot.operators).toEqual([]);
  });

  it('初始加载失败（非法 JSON）应回退为空配置', () => {
    writeFileSync(configFile, '{not json');
    const store = new FieldConfigStore(configFile);
    expect(store.getSnapshot().fields).toEqual([]);
  });

  it('热更新成功后原子替换快照', async () => {
    writeFileSync(configFile, validV1);
    const store = new FieldConfigStore(configFile);
    const before = store.getSnapshot();

    writeFileSync(configFile, validV2);
    await expect(store.reload()).resolves.toBe(true);

    const after = store.getSnapshot();
    expect(after).not.toBe(before);
    expect(after.fields[0].name).toBe('email');
  });

  it('热更新失败（非法 JSON）不得污染上一份有效配置', async () => {
    writeFileSync(configFile, validV1);
    const store = new FieldConfigStore(configFile);
    const before = store.getSnapshot();

    writeFileSync(configFile, '{broken');
    await expect(store.reload()).resolves.toBe(false);

    expect(store.getSnapshot()).toBe(before);
    expect(store.getFields()[0].name).toBe('username');
  });

  it('热更新失败（结构不合法）不得污染上一份有效配置', async () => {
    writeFileSync(configFile, validV1);
    const store = new FieldConfigStore(configFile);
    const before = store.getSnapshot();

    writeFileSync(configFile, JSON.stringify({ fields: 'not-array', operators: [] }));
    await expect(store.reload()).resolves.toBe(false);

    writeFileSync(configFile, JSON.stringify({ fields: [{ name: 1 }], operators: [] }));
    await expect(store.reload()).resolves.toBe(false);

    expect(store.getSnapshot()).toBe(before);
  });

  it('热更新失败（文件被删除）应保留旧配置', async () => {
    writeFileSync(configFile, validV1);
    const store = new FieldConfigStore(configFile);
    store.getSnapshot();

    unlinkSync(configFile);
    await expect(store.reload()).resolves.toBe(false);
    expect(store.getFields()[0].name).toBe('username');
  });

  it('快照深冻结，任何修改都会抛错', () => {
    writeFileSync(configFile, validV1);
    const store = new FieldConfigStore(configFile);
    const snapshot = store.getSnapshot();

    expect(Object.isFrozen(snapshot)).toBe(true);
    expect(Object.isFrozen(snapshot.fields)).toBe(true);
    expect(Object.isFrozen(snapshot.fields[0])).toBe(true);
    expect(() => { (snapshot.fields as unknown[]).push({}); }).toThrow();
    expect(() => { (snapshot.fields[0] as { name: string }).name = 'hacked'; }).toThrow();
  });

  it('并发读取与热更新交错时，每次读取都是完整的旧快照或新快照', async () => {
    writeFileSync(configFile, validV1);
    const store = new FieldConfigStore(configFile);
    store.getSnapshot();

    // 热更新期间并发读取：fields 与 operators 必须成对出现，不能是半更新混合态
    writeFileSync(configFile, validV2);
    const isConsistent = (s: { fields: { name: string }[]; operators: { name: string }[] }) => {
      if (s.fields.length === 0) return true;
      const pair = `${s.fields[0].name}|${s.operators[0].name}`;
      return pair === 'username|=' || pair === 'email|contains';
    };

    const tasks: Promise<unknown>[] = [];
    for (let i = 0; i < 50; i++) {
      if (i % 2 === 0) {
        tasks.push(Promise.resolve().then(() => expect(isConsistent(store.getSnapshot())).toBe(true)));
      } else {
        tasks.push(store.reload());
      }
    }
    await Promise.all(tasks);
    expect(isConsistent(store.getSnapshot())).toBe(true);
  });
});
