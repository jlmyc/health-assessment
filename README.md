# 轻衡 · 健康测评系统

[![CI](https://github.com/jlmyc/health-assessment/actions/workflows/ci.yml/badge.svg)](https://github.com/jlmyc/health-assessment/actions/workflows/ci.yml)

一个面向体重管理产品的健康测评（Quiz Funnel）后端，覆盖：分步保存与进度恢复 → 服务端健康评估 → 订阅鉴权差异化返回 → 模拟支付闭环，并配有完整自动化测试。

相关文档：[数据库 Schema 关系图](docs/SCHEMA.md) · [AI 使用复盘](docs/AI_REVIEW.md) · [部署与交付清单](docs/DEPLOYMENT.md)

## 线上演示

- **公网链接**：https://a0c38900b50b4450-60-24-209-17.serveousercontent.com （临时隧道，指向本机 `next start` + 本地 PostgreSQL 内核；如链接失效请见 [部署说明](docs/DEPLOYMENT.md) 自行部署到 Vercel）
- **已支付测试 sessionId**：`a39d76ff-1c94-417d-be9f-acd5590047f8`（已走完测评 + `/pay`，直接带 `x-session-id` 请求结果接口可拿到完整数据）
- 对比示例：
  ```bash
  # 会员完整结果（应 locked=false，含 projectionCurve）
  curl -s https://a0c38900b50b4450-60-24-209-17.serveousercontent.com/api/sessions/current/result \
    -H "x-session-id: a39d76ff-1c94-417d-be9f-acd5590047f8"
  ```
  另新建一个未支付会话并提交后请求同一接口，可看到 `locked=true` 的脱敏返回。

技术栈：**Next.js 15 (App Router) + TypeScript + Prisma + PostgreSQL + Zod + Vitest**。

## 功能概览

| 阶段 | 能力 |
| --- | --- |
| 1 · 持久化 | 每步增量保存（PATCH），进度由字段推导；乱序/重复/并发安全；刷新后恢复 |
| 2 · 计算 | BMI、BMR（Mifflin-St Jeor）、TDEE、建议摄入量、目标日期、每周体重预测曲线；结果持久化 |
| 3 · 鉴权 | 结果接口校验 `subscriptionStatus`：非会员仅返回脱敏字段，会员返回完整结果；`/pay` 模拟支付回调 |
| 4 · 质量 | 75 个自动化测试（算法边界 43、服务/集成 19、HTTP API 13），真实 PostgreSQL 内核运行 |

## 快速开始

### 1. 安装依赖

```bash
npm ci
```

### 2. 准备数据库（二选一）

**A. 本地 PGlite（无需 Docker / 无需管理员权限）**

```bash
npm run db:start        # 启动本地 PostgreSQL 协议服务，监听 127.0.0.1:5433
cp .env.example .env    # DATABASE_URL 已指向本地
npm run db:push         # 建表
```

**B. 云端 PostgreSQL（Supabase / Neon / 任意 Postgres）**

```bash
# 在 .env 中写入：
DATABASE_URL="postgresql://user:pass@host:5432/postgres?schema=public"
npx prisma migrate deploy
```

### 3. 启动

```bash
npm run dev             # http://localhost:3000
```

打开首页即可走完整 funnel：选性别 → 选目标 → 填身体数据 → 生成报告 → 解锁完整报告（模拟支付）。

### 4. 一键测试

```bash
npm test
```

测试内部自动启动 PGlite PostgreSQL 内核（真实 SQL、真实事务、真实唯一约束），无需预先准备数据库，也无需设置 `DATABASE_URL`。

## 目录结构

```
src/
  app/
    page.tsx                      Funnel 页面
    api/sessions/route.ts         POST 创建会话
    api/sessions/current/         GET 进度恢复 / PATCH 分步保存 / POST 提交 / GET 结果
    api/pay/route.ts              POST 模拟支付
  components/                     FunnelClient、ProjectionChart
  lib/
    constants.ts                  领域常量与范围
    schemas.ts                    Zod 请求校验
    health.ts                     健康评估算法
    service.ts                    领域服务（保存/提交/结果/支付）
    session.ts                    会话标识解析
    api.ts                        统一响应与错误处理
prisma/
  schema.prisma                   数据模型
  migrations/0001_init/           初始迁移 SQL
tests/
  health.test.ts                  算法单元测试（43）
  service.test.ts                 服务/持久化/鉴权集成测试（19）
  api.test.ts                     HTTP 层端到端测试（13）
scripts/pglite-server.mjs         本地 PostgreSQL 协议服务
```

## API 文档

统一响应格式：

```json
{ "data": { ... } }
{ "error": { "code": "VALIDATION_ERROR", "message": "请求参数校验失败", "details": [...] } }
```

会话标识：`x-session-id` 请求头或 `ha_sid` Cookie（HttpOnly）。创建会话时自动写入 Cookie。

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| POST | `/api/sessions` | 创建匿名会话，返回 `sessionId` 并写 Cookie |
| GET | `/api/sessions/current` | 恢复进度：返回已填答案、`completedSteps`、`currentStep`、`canSubmit` |
| PATCH | `/api/sessions/current/progress` | 分步增量保存（字段均可选，至少一个；可带 `step`） |
| POST | `/api/sessions/current/submit` | 校验完整性后执行健康评估并持久化（幂等） |
| GET | `/api/sessions/current/result` | 结果页：会员完整 / 非会员脱敏 + paywall |
| POST | `/api/pay` | 模拟支付回调：`{ sessionId?, plan?, paymentRef? }`，幂等 |

### 请求示例

```bash
# 1) 创建会话
curl -s -X POST http://localhost:3000/api/sessions

# 2) 分步保存（每步一次）
curl -s -X PATCH http://localhost:3000/api/sessions/current/progress \
  -H "x-session-id: $SID" -H "content-type: application/json" \
  -d '{"gender":"female","step":1}'
curl -s -X PATCH http://localhost:3000/api/sessions/current/progress \
  -H "x-session-id: $SID" -H "content-type: application/json" \
  -d '{"goal":"lose_weight","step":2}'
curl -s -X PATCH http://localhost:3000/api/sessions/current/progress \
  -H "x-session-id: $SID" -H "content-type: application/json" \
  -d '{"age":30,"heightCm":165,"weightKg":70,"targetWeightKg":60,"activityLevel":"moderate","step":3}'

# 3) 提交并计算
curl -s -X POST http://localhost:3000/api/sessions/current/submit -H "x-session-id: $SID"

# 4) 非会员结果（脱敏）
curl -s http://localhost:3000/api/sessions/current/result -H "x-session-id: $SID"

# 5) 模拟支付回调
curl -s -X POST http://localhost:3000/api/pay \
  -H "x-session-id: $SID" -H "content-type: application/json" \
  -d '{"plan":"monthly","paymentRef":"demo-ref-001"}'

# 6) 会员结果（完整）
curl -s http://localhost:3000/api/sessions/current/result -H "x-session-id: $SID"
```

### 状态码

- `200` 成功；`201` 会话创建
- `400` 会话标识非法 / JSON 非法 / 缺少 sessionId
- `404` 会话不存在
- `409` 测评未完成（`ASSESSMENT_INCOMPLETE`）/ 并发冲突
- `422` 参数校验失败（`VALIDATION_ERROR`）或目标不合理（如 `TARGET_WEIGHT_UNREASONABLE`）

## 数据模型

```
User (id, subscriptionStatus, createdAt, updatedAt)
  ├─ 1:1 Assessment (答案、进度、version、计算结果、projectionCurve)
  └─ 1:1 Subscription (status, plan, paidAt, paymentRef)
```

- **User**：匿名会话锚点，`id` 即 UUID sessionId，不可枚举。
- **Assessment**：分步答案与进度状态、乐观锁 `version`、服务端计算结果。答案变更时旧结果自动失效。
- **Subscription**：订阅状态；与 `User.subscriptionStatus` 在同一事务内同步更新（冗余字段便于读路径直接判断）。

详见 [docs/SCHEMA.md](docs/SCHEMA.md) 的关系图。

## 算法口径

- BMI = 体重(kg) / 身高(m)²，一位小数
- BMR（Mifflin-St Jeor）：男 `10w + 6.25h - 5a + 5`；女 `10w + 6.25h - 5a - 161`
- TDEE = BMR × 活动系数（1.2 / 1.375 / 1.55 / 1.725 / 1.9）
- 建议摄入：减重 TDEE−500、增重 TDEE+300、维持 TDEE；下限女性 1200 / 男性 1500 kcal
- 每周速率：减重 0.5 kg、增重 0.25 kg、维持 0；周数向上取整，上限 156 周
- 目标日期 = 当天 + 周数 × 7 天；预测曲线按周线性插值（含起点与精确终点）

## 校验规则

| 字段 | 规则 |
| --- | --- |
| age | 整数 14–100 |
| heightCm | 100–250 |
| weightKg / targetWeightKg | 25–350 |
| 目标 BMI | 15–50；减重目标 BMI ≥ 18.5；增重目标 BMI ≤ 40 |
| 目标方向 | 减重目标 < 当前；增重目标 > 当前；维持差值 ≤ 1kg |
| 其他 | 未知字段拒绝（strict）、NaN/Infinity/字符串注入拒绝、非 JSON 拒绝 |

## 测试覆盖说明

### 已覆盖场景

- **算法单元测试（43）**：BMI/BMR/TDEE 公式、减重/增重/维持三种目标、最低热量下限、曲线单调性与终点、目标日期计算；极端与非法输入（缺失、NaN、Infinity、字符串类型注入、越界年龄/身高/体重、目标体重不合理、目标 BMI 越界、周期超限、非法性别）。
- **服务/持久化集成测试（19）**：分步保存与恢复、乱序提交、重复提交幂等、并发不同字段写入不丢数据、并发同字段写入、并发创建同一会话、未完成提交、重复提交幂等、修改答案使旧结果失效、不合理目标拒绝、非会员脱敏（受保护字段不出现）、`/pay` 后脱敏→完整、`/pay` 幂等、支付后修改答案仍为会员。
- **HTTP API 测试（13）**：会话创建与 Cookie、进度恢复（Cookie 方式）、乱序保存→提交→脱敏结果、非法输入 15 种（越界/NaN/字符串注入/未知字段/坏 JSON/1e400 等）全部 4xx 且不落库、`/pay` 端到端、缺少/非法 sessionId、空 body + 请求头方式、非法 plan、未完成提交与取结果 409。

### 为什么是这些

评分标准明确要求：算法边界、分步保存与恢复（中断/乱序/重复/并发）、鉴权差异化、`/pay` 端到端、非法数值注入拦截。这些场景正好对应「逻辑闭环」与「数据验证」两个核心维度。

### 暂未覆盖及原因

- **UI 交互测试（Playwright / Testing Library）**：前端不在评分范围，UI 仅需可跑通；核心逻辑已在 API 层覆盖。
- **真实云端 PostgreSQL 压测**：测试使用 PGlite 的真实 PostgreSQL 内核，语义一致；云上性能取决于托管商，未纳入本次范围。
- **支付签名校验 / 真实支付网关**：任务要求模拟回调，未接入真实支付。
- **限流与防刷**：属于生产运维层，未在本次挑战范围内。

## CI

`.github/workflows/ci.yml`：push / PR 时安装依赖、`prisma generate`、`npm test`、`tsc --noEmit`、`next build`。

## 部署

### Vercel（推荐）

1. 在 Vercel 导入本仓库
2. 环境变量设置 `DATABASE_URL`（云端 PostgreSQL 连接串，如 Supabase / Neon）
3. Build Command 用默认 `npm run build`；首次部署前执行 `npx prisma migrate deploy`（或把 `vercel-build` 设为 `prisma generate && prisma migrate deploy && next build`）

### 已支付测试 sessionId

部署完成后，README 会补充线上可用的已支付 sessionId（也可用下方脚本自行生成）：

```bash
# 生成一个已支付会话并打印 sessionId
SID=$(curl -s -X POST https://<your-domain>/api/sessions | node -pe 'JSON.parse(require("fs").readFileSync(0)).data.sessionId')
# 填答案 → 提交 → 支付
```

## 许可

仅供本次挑战评估使用。
