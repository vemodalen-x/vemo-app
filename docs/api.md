# Luma Studio HTTP 接口

[OpenAPI 3.1 规范文件](openapi.yaml)记录了现有接口与本轮增加的成片恢复接口。Sites Worker 和独立入口使用同一路由。

## 接口一览

| 方法和路径 | 输入 | 成功响应 | 作用 |
|---|---|---|---|
| `GET /api/status` | 无 | `{ "ready": false, "requiresSignIn": false }` | 判断 AI 成片是否配置。确认密钥、D1 和 R2 已绑定。不会向 Provider 探测 |
| `GET /api/copilot/config` | 无 | `{ "cloud": false, "model": null }` | 判断构图云端复核是否开启 |
| `POST /api/copilot/vision` | JSON，交给 Provider 的 JPEG data URL、可选候选 ID 数组、可选 `purpose: "study"` 和 `consent: true` | `{ "notes": {...}, "model": "...", "schema": 1 }` | 可选的构图复核或单张摄影解析 |
| `POST /api/generate` | multipart，`original`、`reference`、`recipe`、`adjust` 和可选尺寸、预设、精修方向 | `{ "image": "data:image/…", "model": "...", "requestedSize": "1536x1024" }` | 生成一张 AI 风格成片 |

成功和错误 JSON 都带 `Cache-Control: private, no-store`。写接口要求浏览器 `Origin` 与站点同源。站点反向代理到独立 API 时，用 `LUMA_PUBLIC_ORIGIN` 配置网关公开 origin，如 `https://example.test`，无尾斜杠。代理保留原始 Origin、Content-Type、请求体。浏览器继续走相对路径，不暴露 Provider 密钥。现有 POST 接口不支持浏览器跨域调用，源站回退和反代都走同一路径。

### 成片请求

| 字段 | 规则 |
|---|---|
| `original` | 必填，JPEG 文件，最多 5 MiB |
| `reference` | 必填，JPEG 文件，最多 5 MiB。前端提交本地套用 LUT 的对照图 |
| `recipe` | 必填，服务端可识别的滤镜 ID。内置配方和当前自适应配方 ID 有效 |
| `adjust` | 必填，JSON 文本字段。例如 `{"strength":60,"exposure":0,"temp":0}` |
| `preset` | 可选，`standard` 或 `high`。API 默认 standard，当前工作台默认 high 并显式传入 |
| `finish` | 可选，`natural` 或 `expressive`，缺省采用后者 |
| `revision` | 可选，`separation` 强化局部层次，`fidelity` 优先保证结构和细节 |
| `width`、`height` | 可选，正整数像素值。用于服务端规划目标比例。缺失或无效时使用 1536x1024 |

- `strength` 取值 0–100，`exposure` 为 −1 至 1 EV，`temp` 为 −100 至 100。
- multipart 总量上限为 10 MiB + 64 KiB。高规格请求的长边上限为 3840，像素预算约 829 万。实际尺寸由 Provider 返回，可能与 `requestedSize` 不同。显示时用浏览器解码的实际尺寸。
- Provider 请求使用服务端预设生成模型与提示词。一张成片以 JPEG、PNG 或 WebP data URL 返回，格式取决于实际响应。当前为在 Sites 可同步调用，独立队列 Worker 异步接受已登记任务。Provider 调用超时上限 180 秒，平台或网络可提前中断。
- 服务端根据配方和精修方向编译 brief，保留原照片作为编辑底图，LUT 图作为色彩方向。每次确认请求生成一张。页面在本机测量成片与原图、LUT 的差异，复核建议由用户主动确认生成。
- 本地文件验证和云端编辑使用同一套配方 ID。自适应配方的动态效果主要由参考 JPEG 表达，后端据通用自适应配方构建提示词。

### 构图复核请求

```json
{
  "image": "data:image/jpeg;base64,<JPEG 数据>",
  "candidates": ["frame-16:9", "gentle-1", "context"],
  "consent": true
}
```

`image` 最多 300,000 个字符，服务端读取上限为 528,192 字节。候选 ID 只接受小写字母、数字、冒号和连字符，单项 1–30 字符，至多使用三项。Provider 输出包括 `scene`、`subject`、`lighting`、`style`、`composition`、`tags` 和 `preferred`。文本长度可被截断，`preferred` 只能包含提交的候选 ID。Worker 的上游超时是 14 秒。配额与成片共享 D1 帐本，测试站默认每日 80 单位、每网络每日 12 单位、最多四个并发。

### Pikso 构图建议

传 `purpose: "composition"`、`consent: true`、缩小的 JPEG、原图宽高比 `aspect` 和至多三个规则候选 `cropHints`。新版可附至多六个 `editorialHints` 和一张 `editorialSheet`。后者是从同一张照片制作的 A–F 候选缩略图拼图，上限为 120,000 字符。拼图可省略，模型仍能读取候选坐标。每个候选包含 `id` 与 `box: {x,y,w,h}`。所有坐标相对完整原图归一化。可带 `reference: {image, aspect}`，提交用户确认的唯一一张灵感参考。参考 JPEG data URL 最长 100,000 字符，画幅比在 0.25 到 4，照片与参考同一次发送。照片在第一位，参考图在末位，若有候选拼图则置于两者之间。

Pikso `/v1/responses` 默认使用 `gpt-6.2-sol`。一次用户确认对应一次云请求与一次工作台配额预留，上游窗口普通构图 34 秒、灵感参考构图 42 秒。页面显示实际模型。`GET /api/copilot/config` 返回启用的 `compositionModel`，由 `LUMA_COMPOSITION_MODEL` 配置。缓存区分照片、候选几何、构图版本和模型。

| 字段 | 含义 |
|---|---|
| `notes.framing.decision` | `keep` 明确保留原幅，`reframe` 建议新的编辑取舍 |
| `notes.framing.reason` | 说明具体保留的关系及移除的干扰 |
| `notes.framing.option` | 必须是请求中已有的编辑候选 ID |
| `notes.framing.protect` | 至多三个不可缺失的局部区域，各含 `label` 与 `box` |
| `notes.crop` | 可选的自定义框，含 `name`、`reason` 和 `box` |
| `notes.preferred` | 原有规则候选的排序，仅接受 `candidates` 中的 ID |
| `notes.referenceFraming` | 仅有参考图时返回。包含景别 `shot`、适配结论 `fit` 和原因 `reason`。半身裁剪可附原图的头部、肩到腰部坐标和参考的水平重心 |

浏览器复核新框与原图的面积比、输出画幅、显著区覆盖、连贯横线、模型标出的必要区域，以及与现有候选的重合与边缘差异。自定义框通过才采用，安全的编辑候选可补位。模型建议或关键区域校验需要保留原幅时，会显示独立的原幅方案。用户锁定的参考方案继续排在首位。旧客户端仍可读取原有的 `notes.crop` 与 `notes.preferred`。网络错误和低可信结果会保留本地操作。

### 灵感库单张摄影解析

在同一个接口传 `purpose: "study"` 和 `consent: true`，提交最长边不超过 512 像素的单张 JPEG。前端只在用户明确确认后发起。该模式不接受构图候选，`notes.preferred` 为空。响应须包含 `notes.study`，包括 `takeaway`（画面看点）、`camera`（机位与透视线索）、`color`（光色关系）和 `exercise`（复拍建议）。上游超时 24 秒，共用原有预算与 Origin 检查。浏览器按内容哈希缓存结构化结果。本地图像抽样生成色板与近似覆盖率。机位和光向描述依据可见线索并包含不确定性。

### 失败与回退

| HTTP | 现有错误体 | 客户端动作 |
|---|---|---|
| 400 | `{"error":"…"}`，参数、无效图像或确认状态 | 保留编辑，提示修正输入 |
| 403 | 同源检查未通过 | 检查公开 origin 与路由配置 |
| 405 | 对提交接口使用不支持的请求方法 | 修正客户端 |
| 413、415 | 大小或 multipart 类型不符合 | 保留原图，按限制准备提交图像 |
| 429 | 每日配额不足或云端并发已满 | 保留本地建议，避免重复发起 |
| 502、504 | Provider 拒绝、异常、网络失败或超时 | 保留 LUT、裁剪和预览，用户可主动重试 |
| 503 | 对应云能力未配置或未开启 | 隐藏或禁用对应云操作，本地功能仍可用 |
| 404 | 独立 API 入口收到其他路径 | 使用已记录的接口路径 |

当前部分 Provider 状态统一映射为 502，文本区分授权、额度或规格问题。成片与额度接口返回机器可读的 `code`。已登记操作可通过 `requestId` 对照日志。额度与并发拒绝携带 `Retry-After`。平台代理仍可能返回契约外的网络错误。

## 本地独立验证

```bash
npm ci
npx wrangler dev --config wrangler.api.jsonc --port 8788
curl -fsS http://localhost:8788/api/status
curl -fsS http://localhost:8788/api/copilot/config
npx wrangler deploy --config wrangler.api.jsonc --dry-run --outdir /tmp/luma-api-build
```

未注入密钥时，两个 GET 返回云能力关闭。独立 Worker 默认不公开 workers.dev 与预览 URL。部署时通过平台控制台注入 `PIKSO_API_KEY`，如需禁用云端构图复核可设 `LUMA_COPILOT_CLOUD=0`。独立 Worker 需要分配处于现有公开域名网关之后的受控路由。高规格真实生成只在有授权和预算的测试环境中验收。

## 任务恢复

新工作台发送一对随机 UUID。将任务 ID 放在 `Idempotency-Key`，访问令牌放在 `X-Luma-Job-Token`。相同任务被重复提交时，服务端只接受一次，返回 409 后用原令牌查询。旧客户端省略这两个头仍返回 data URL，也计入共享预算。

| 方法和路径 | 返回 |
|---|---|
| `GET /api/v1/generation-jobs/{id}` | 带任务令牌查询 `queued / running / succeeded / failed`，以及模型、目标尺寸或错误 |
| `GET /api/v1/generation-jobs/{id}/result` | 带任务令牌读取 JPEG、PNG 或 WebP。成片可在登记后的一小时内恢复 |

任务结果不会永久保留。令牌不出现在 URL 中，同步提交只暂存成片，队列提交还会在私有 R2 短期保存输入。一小时后拒绝访问，由后续生成请求分批清理对象；低流量环境的物理删除可能延后。发布环境如需严格的物理清理时间，应配置对象过期策略或定时清理。

Sites 部署中，POST 在请求内等待 Provider。独立 API 绑定 Queue 时，带任务令牌的提交返回 HTTP 202。原图及参考图暂存在私有 R2，队列消息只携带任务 ID。后端继续处理，不依赖浏览器保持连接。未带任务头的兼容请求仍同步执行。部署和状态边界见 [后台成片队列](generation-queue.md)。

独立部署将 D1 与 R2 分别绑定为 `DB` 和 `BUCKET`。先应用 `drizzle/` 中的迁移，再设置 Provider 密钥。可用 `LUMA_CLOUD_ENABLED=0` 停止新云端调用。即使不配云资源，浏览器取景、滤镜和项目仍可使用。契约格式见 [OpenAPI 3.1.1](https://spec.openapis.org/oas/v3.1.1.html)。
