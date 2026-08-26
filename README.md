# Vue Query Builder 复杂查询系统

## How to Run

```bash
# 开发环境
docker-compose up --build -d

# 生产环境
docker-compose -f docker-compose.yml -f docker-compose.prod.yml up --build -d

# 查看日志
docker-compose logs -f backend

# 停止服务
docker-compose down
```

## Services

| 服务 | 端口 | 说明 |
|------|------|------|
| frontend-admin | 8082 | 管理后台 - Query Builder 界面 |
| backend | 3000 | 后端 API 服务 |
| API 文档 | 8082/api-docs | Swagger API 文档 |

## 测试账号

本项目无需登录，直接访问 http://localhost:8082 即可使用。

API 文档：http://localhost:8082/api-docs

## 界面设计说明

本项目采用纯 CSS + 内联 SVG 图标的设计方案，未使用外部图片资源。

设计特点：
- 深色主题界面，减少视觉疲劳
- 渐变色和阴影效果提升层次感
- 响应式布局，适配不同屏幕尺寸
- 所有图标使用内联 SVG，无需加载外部图片
- 动画效果使用 CSS transition/animation 实现

## 题目内容

### 项目简介

基于 Vue 3 + TypeScript 构建的可视化查询构建器，支持：
- 🔍 可视化构建复杂嵌套查询条件
- 🔄 实时转换为 SQL 语句
- 📊 实时转换为 Elasticsearch DSL
- 🌏 完整中文本地化
- 📖 Swagger API 文档
- 🔒 完善的安全防护

---

### 难点分析

#### 1. 嵌套条件组的递归转换

需将任意深度的 AND/OR 条件树正确转换为带括号的 SQL 和嵌套 bool query 的 ES DSL。

**解决方案**：设计统一的递归遍历函数，分别输出两种格式。

```typescript
// 递归处理条件组
function processGroup(group: RuleGroup): string {
  const conditions = group.rules.map(rule => {
    if (isGroup(rule)) {
      return `(${processGroup(rule)})`;
    }
    return processRule(rule);
  });
  return conditions.join(` ${group.combinator} `);
}
```

#### 2. ES DSL 操作符映射

不同字段类型（文本/数字/日期/枚举）对应不同的 ES 查询类型（term/range/match/wildcard）。

**解决方案**：建立完整的操作符-ES查询类型映射表。

| 操作符 | ES 查询类型 | 适用字段类型 |
|--------|-------------|--------------|
| = | term | keyword, number |
| contains | match | text |
| like | wildcard | keyword |
| >, <, >=, <= | range | number, date |
| in | terms | keyword |

#### 3. 中文本地化与用户体验

Query Builder 组件默认英文，需全量覆盖操作符标签、按钮文案、占位符等为中文。

**解决方案**：
- 自定义 translations 配置覆盖所有文案
- 操作符使用中文标签映射
- 保证条件增删和拖拽交互流畅

---

## 技术架构

### 技术栈

| 层级 | 技术 |
|------|------|
| 前端 | Vue 3 + TypeScript + Vite |
| Query Builder | [vue3-advanced-query-builder](https://www.npmjs.com/package/vue3-advanced-query-builder) |
| 后端 | Node.js + Express + TypeScript |
| 文档 | Swagger (OpenAPI 3.0) |
| 容器 | Docker + Docker Compose |

### 项目结构

```
├── backend/                 # 后端服务
│   ├── src/
│   │   ├── index.ts        # 入口文件
│   │   ├── config.ts       # 环境配置
│   │   ├── logger.ts       # 日志模块
│   │   ├── errors.ts       # 错误处理
│   │   ├── validator.ts    # 输入验证
│   │   ├── converters.ts   # 转换逻辑
│   │   ├── swagger.ts      # API 文档
│   │   └── types.ts        # 类型定义
│   ├── Dockerfile
│   └── package.json
├── frontend-admin/          # 前端应用
│   ├── src/
│   │   ├── components/     # Vue 组件
│   │   ├── utils/          # 工具函数（格式转换）
│   │   ├── config.ts       # Query Builder 配置
│   │   └── App.vue         # 主应用
│   ├── Dockerfile
│   └── nginx.conf
├── docker-compose.yml
└── README.md
```

---

## API 文档

### 错误码说明

| 错误码范围 | 说明 |
|------------|------|
| 1xxx | 通用错误（内部错误、验证失败等） |
| 2xxx | 查询相关错误（结构无效、操作符错误等） |
| 3xxx | 转换错误（SQL/ES 转换失败） |
| 4xxx | 安全错误（频率限制、非法输入） |

### 主要接口

| 方法 | 路径 | 说明 |
|------|------|------|
| GET | /health | 健康检查 |
| POST | /api/convert/sql | 转换为 SQL |
| POST | /api/convert/es | 转换为 ES DSL |
| GET | /api/fields | 获取字段配置 |
| GET | /api/operators | 获取操作符列表 |

详细文档请访问：http://localhost:8082/api-docs

---

## 环境配置

### 后端环境变量

```bash
# 服务器配置
PORT=3000                    # 服务端口
NODE_ENV=production          # 环境：development/production

# 日志配置
LOG_LEVEL=info               # 日志级别：debug/info/warn/error
LOG_FORMAT=json              # 日志格式：json/text

# 安全配置
CORS_ORIGINS=http://localhost:8082  # 允许的跨域来源
RATE_LIMIT_WINDOW_MS=60000   # 速率限制窗口（毫秒）
RATE_LIMIT_MAX=100           # 窗口内最大请求数

# 查询配置
MAX_QUERY_DEPTH=10           # 最大嵌套深度
MAX_RULES_PER_GROUP=50       # 单组最大规则数
DEFAULT_TABLE_NAME=users     # 默认表名

# API 配置
ENABLE_SWAGGER=true          # 是否启用 Swagger
```

---

## 安全措施

### 已实现的安全防护

1. **XSS 防护**
   - 前端输入清理
   - 后端 xss 库过滤
   - CSP 安全头

2. **SQL 注入防护**
   - 参数化查询
   - 字段名白名单验证
   - 特殊字符转义

3. **速率限制**
   - 基于 IP 的请求频率限制
   - 可配置的窗口和阈值

4. **输入验证**
   - 字段名白名单
   - 操作符白名单
   - 嵌套深度限制
   - 规则数量限制

5. **安全响应头**
   - X-Frame-Options
   - X-Content-Type-Options
   - X-XSS-Protection
   - Referrer-Policy

---

## 部署说明

### 开发环境

```bash
# 启动所有服务
docker-compose up --build -d

# 查看日志
docker-compose logs -f

# 重启单个服务
docker-compose restart backend
```

### 生产环境

1. 创建生产配置文件 `docker-compose.prod.yml`
2. 配置环境变量
3. 启用 HTTPS（通过反向代理）
4. 配置日志收集

```bash
# 生产部署
docker-compose -f docker-compose.yml -f docker-compose.prod.yml up -d

# 查看服务状态
docker-compose ps

# 查看资源使用
docker stats
```

### 健康检查

```bash
# 检查后端服务
curl http://localhost:3000/health

# 检查前端服务
curl http://localhost:8082
```

---

## 性能优化

1. **前端优化**
   - 防抖处理查询转换
   - 组件懒加载
   - 静态资源缓存

2. **后端优化**
   - 请求体大小限制
   - 响应压缩
   - 连接超时设置

3. **Docker 优化**
   - 多阶段构建
   - 生产依赖分离
   - 健康检查配置
