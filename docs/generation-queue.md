# 后台成片队列

独立 API Worker 使用 Cloudflare Queues。浏览器提交经过验证的原图与 LUT 参考图，D1 原子登记预算和任务。服务端将输入暂存到私有 R2，再返回 202。用户关页后，消费 Worker 继续处理。对于生产 Sites，原同步模式继续运行。

```mermaid
sequenceDiagram
    participant W as 工作台
    participant A as API
    participant S as D1 与 R2
    participant Q as 队列 Worker
    participant P as Piksoart
    W->>A: 提交照片与任务标识
    A->>S: 预留预算并暂存输入
    A->>Q: 发送任务 ID
    A-->>W: 202 已登记
    Q->>S: 原子认领
    Q->>P: 请求风格成片
    Q->>S: 保存结果并清理输入
    W->>A: 持令牌恢复成片
```

## 执行边界

- D1 的内部状态为上传中、待处理、处理中与完成状态。HTTP 202 表明输入已经保存并可由队列或定时分发器处理。
- 待处理任务与 Provider 并发各有限额。上传、重投和重复队列消息共用同一个任务 ID，重复认领不会触发新的付费请求。
- 处理开始前可对临时存储和并发故障重试。已认领任务若 Worker 中断，租约到期后显示失败。Provider 可能已经计费，系统只允许用户确认后重新生成。任务结果需使用原令牌。
- 队列暂存输入在任务完成或过期后删除。每分钟执行一次定时分发和清理，失败的队列投递由 D1 待处理记录补发。
- 关页恢复需要任务保留期内使用同一浏览器及项目。Provider 支持的模型与尺寸由实际部署和配额决定。标准预览实测不能外推到高清规格。

## 独立部署

`wrangler.api.queues.example.jsonc` 声明 D1、R2、主队列、死信队列和 Cron。使用所选 Cloudflare 账户的正式资源值，应用仓库 D1 迁移。R2 应为私有，并对 `edit-inputs/` 和 `edit-results/` 启用对象过期策略作为补充保护。通过 Worker secret 设置 `PIKSO_API_KEY`，避免在配置或日志中暴露。保留 Cloudflare 公开预览地址关闭，使用同域网关将全部 `/api` 流量路由到该 Worker。配置 `LUMA_PUBLIC_ORIGIN` 为工作台公开 origin。

可通过 `LUMA_CLOUD_QUEUE_LIMIT` 限制待处理队列长度，默认 16，最大 80。处理并发和日预算沿用 v21 配置。独立队列环境先验证配置、预算、恢复下载和停用开关，再切换生产流量。Sites 发布交付只包含前端兼容逻辑，线上需要 Cloudflare 资源与网关来启用队列服务。

## 复现本地队列测试

```bash
./node_modules/.bin/esbuild worker/api-entry.ts --bundle --platform=browser --format=esm --outfile=/tmp/luma-api-queue.mjs
LUMA_QUEUE_TEST_BUNDLE=/tmp/luma-api-queue.mjs node --test tests/generation-queue.test.mjs
```

使用本地 Queue、D1、R2 检查 202、关页等价条件、重复提交、重复队列消息、匿名读取和输入清理。测试中的 Provider 响应被隔离为固定图片，以防产生付费调用。真实线上标准成片验证见 [发布实测](studio-release.md)。

平台文档参见 [配置 Cloudflare Queues](https://developers.cloudflare.com/queues/configuration/configure-queues/) 与 [Workers 后台执行限制](https://developers.cloudflare.com/workers/runtime-apis/bindings/service-bindings/)。
