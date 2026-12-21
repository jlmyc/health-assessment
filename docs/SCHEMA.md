# 数据库 Schema 关系图

```mermaid
erDiagram
    User ||--|| Assessment : "拥有（1:1，userId 唯一）"
    User ||--|| Subscription : "拥有（1:1，userId 唯一）"

    User {
        string id PK "UUID，即 sessionId"
        string subscriptionStatus "inactive | active（冗余，与 Subscription.status 事务内同步）"
        datetime createdAt
        datetime updatedAt
    }

    Assessment {
        string id PK "UUID"
        string userId FK "唯一，关联 User.id，级联删除"
        string gender "male | female"
        string goal "lose_weight | maintain_weight | gain_weight"
        int age "14-100"
        float heightCm "100-250"
        float weightKg "25-350"
        float targetWeightKg "25-350"
        string activityLevel "sedentary | light | moderate | active | very_active"
        int currentStep "推导出的当前步骤 1-3"
        string status "in_progress | completed"
        int version "乐观锁，每次答案变更 +1"
        int resultVersion "计算结果对应的 version，用于提交幂等"
        float bmi
        string bmiCategory "underweight | normal | overweight | obese"
        float bmr
        float tdee
        float dailyCalories
        float weeklyRateKg
        int durationWeeks
        datetime targetDate
        json projectionCurve "每周体重预测曲线"
        datetime completedAt
        datetime createdAt
        datetime updatedAt
    }

    Subscription {
        string id PK "UUID"
        string userId FK "唯一，关联 User.id，级联删除"
        string status "inactive | active"
        string plan "monthly | annual"
        datetime paidAt
        string paymentRef "支付流水号（模拟）"
        datetime createdAt
        datetime updatedAt
    }
```

## 设计要点

- **三表各司其职**：`User` 是匿名会话与订阅状态的读路径入口；`Assessment` 承载分步答案、进度状态与服务端计算结果；`Subscription` 承载订阅与支付记录。用户表不膨胀，数据记录表可继续扩展（例如以后加 `AssessmentAnswer` 明细表或 `AssessmentVersion` 历史表），订阅表可扩展支付流水。
- **1:1 唯一约束**：`Assessment.userId` 与 `Subscription.userId` 均为唯一索引，防止重复记录。
- **冗余订阅状态**：`User.subscriptionStatus` 与 `Subscription.status` 在同一事务内同步写入，读路径只查 `User` 即可判断鉴权；写入路径统一走 `pay()`。
- **乐观锁**：`Assessment.version` 用于并发更新防丢失；`resultVersion` 记录结果对应的版本，答案变更后旧结果自动失效，同一版本重复提交直接返回已存结果。
- **可空答案字段**：分步保存时未填写的字段为 `NULL`，进度由字段推导，不信任客户端传来的 step。
- **级联删除**：删除 `User` 时自动清理 `Assessment` 与 `Subscription`。
