# 部署与交付清单

## 已完成（本地 + GitHub）

- 代码仓库：https://github.com/jlmyc/health-assessment
- CI：GitHub Actions 全部通过（npm ci → prisma generate → npm test → tsc → next build）
  - https://github.com/jlmyc/health-assessment/actions
- 本地测试：75 个用例全部通过（`npm test`）
- 本地已跑通完整链路：创建会话 → 分步保存 → 提交计算 → 脱敏结果 → `/pay` → 完整结果
- 本地已支付测试 sessionId（仅本地有效）：`9716e52c-fefc-4bef-851a-48a5063c029d`

## 还差：公网部署（Vercel + 云 PostgreSQL）

任务书要求公网可达链接 + 已支付测试 sessionId。本机没有 Vercel 凭据，需要你完成以下步骤（约 5 分钟）：

### 1. 准备云 PostgreSQL（任选其一）

**Supabase**
1. 打开 https://supabase.com/dashboard，新建项目
2. Project Settings → Database → Connection string → 选 **Session pooler**（或 Transaction pooler）
3. 复制连接串，形如：
   `postgresql://postgres.xxxx:密码@aws-0-xxx.pooler.supabase.com:5432/postgres`

**Neon**
1. 打开 https://neon.tech，新建项目
2. 复制 Connection string（形如 `postgresql://user:pass@ep-xxx.region.aws.neon.tech/neondb?sslmode=require`）

### 2. 导入 Vercel

1. 打开 https://vercel.com/new，用 GitHub 登录
2. 选择 `jlmyc/health-assessment` 导入
3. 环境变量添加：`DATABASE_URL` = 上一步的连接串
4. Build Command 改成：`npm run vercel-build`（会先 `prisma generate` + `prisma migrate deploy` + `next build`）
5. Deploy

### 3. 部署后验证

```bash
DOMAIN=https://你的域名

# 创建会话
SID=$(curl -s -X POST $DOMAIN/api/sessions | node -pe 'JSON.parse(require("fs").readFileSync(0)).data.sessionId')
echo $SID

# 填完整答案
curl -s -X PATCH $DOMAIN/api/sessions/current/progress \
  -H "x-session-id: $SID" -H "content-type: application/json" \
  -d '{"gender":"female","goal":"lose_weight","age":30,"heightCm":165,"weightKg":70,"targetWeightKg":60,"activityLevel":"moderate"}'

# 提交
curl -s -X POST $DOMAIN/api/sessions/current/submit -H "x-session-id: $SID"

# 支付前（应 locked=true）
curl -s $DOMAIN/api/sessions/current/result -H "x-session-id: $SID"

# 支付
curl -s -X POST $DOMAIN/api/pay -H "x-session-id: $SID" \
  -H "content-type: application/json" -d '{"plan":"monthly","paymentRef":"demo-ref-001"}'

# 支付后（应 locked=false）
curl -s $DOMAIN/api/sessions/current/result -H "x-session-id: $SID"
```

## 交付邮件（最终由你发送）

- 收件人：jin@arkon-tech.com、bin@arkon-tech.com、joey@arkon-tech.com、rip@arkon-tech.com
- 命名：`【姓名】_全栈挑战_YYYYMMDD`
- 内容：
  1. 线上链接（部署后填入）
  2. GitHub 仓库链接：https://github.com/jlmyc/health-assessment
  3. `/pay` cURL（README 里已有）
  4. 已支付测试 sessionId（部署后生成并填入）
  5. CI 状态链接：https://github.com/jlmyc/health-assessment/actions
