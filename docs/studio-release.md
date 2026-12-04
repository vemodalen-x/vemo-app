# Luma Studio 重构交付与运行手册

## 工作台交付

- 上传、拍摄或采纳裁剪时自动建立本机项目，原图和参数分别持久化。重新打开工作台时尝试恢复最近一个项目。
- 保留最多 24 步调色历史。主工作台支持撤销、重做和命名保存版本。连续拖动同一个滑杆合并为一条历史。项目备份包含原图、配方、版本和历史。导入备份在本机创建新项目。
- 推荐显示「同题材参考」「光色参考」和「已指定灵感」。已知题材来自内置样片元数据，普通上传照片使用光色证据，未知主体不会被显示为题材命中。
- 支持 OffscreenCanvas 时，推荐缩略图在 Worker 中生成。兼容性不足时使用既有浏览器渲染。移动端历史与项目操作按钮提供至少 44 px 的触控区域。

## 云端配置

| 配置 | 默认 | 用途 |
|---|---|---|
| `PIKSO_API_KEY` | 运行时密钥 | 后端调用 Piksoart |
| `LUMA_CLOUD_ENABLED` | 由密钥和绑定决定 | 设为 `0` 时拒绝新的生成和视觉复核请求 |
| `LUMA_COPILOT_CLOUD` | 开启 | 设为 `0` 时关闭云端构图与摄影解析，本地功能照常使用 |
| `LUMA_COMPOSITION_MODEL` | `gpt-6.2-sol` | Pikso 云构图模型，可在服务端切换到账号支持的其他模型 |
| `LUMA_CLOUD_DAILY_UNITS` | 80 | UTC 自然日共享上限 |
| `LUMA_CLOUD_VISITOR_UNITS` | 12 | 同一网络来源在 UTC 自然日的上限。共享网络的访客可能共用额度 |
| `LUMA_CLOUD_CONCURRENCY` | 4 | 同时占用的处理租约上限 |
| `LUMA_PUBLIC_ORIGIN` | 当前请求 origin | 独立服务位于同域反向代理后时指定公开 origin |
| `DB` 和 `BUCKET` | Sites 绑定 | D1 帐本与 R2 成片。二者就绪才能开放工作台的可恢复成片 |

标准成片与视觉复核为 1 单位，高清成片为 3 单位。单位是工作量控制，对应费用以 Piksoart 帐单为准。额度预留发生在合法请求开始调用前。可能已进入付费处理的失败仍计入当天额度。匿名访客通过日变的网络散列限额，业务日志不记录原图、令牌和原始 IP。

写入成片使用有界请求体、JPEG 帧头校验、像素限制和有界 Provider 响应。预算数据库不可用时停止新的付费调用，本地功能可继续。结果令牌在浏览器持有，服务端按哈希校验，一小时恢复窗口结束后将拒绝下载。清理任务由后续生成请求触发。完整存储和接口约束见 [API 接口说明](api.md)。

## 测试和迁移

```bash
./node_modules/.bin/tsc --noEmit
./node_modules/.bin/esbuild tests/*.test.ts --bundle --platform=node --format=cjs --out-extension:.js=.cjs --outdir=/tmp/luma-studio-tests
node --test /tmp/luma-studio-tests/*.test.cjs
./node_modules/.bin/esbuild worker/cloud-budget.ts --bundle --platform=node --format=esm --outfile=/tmp/luma-cloud-budget.mjs
LUMA_CLOUD_TEST_BUNDLE=/tmp/luma-cloud-budget.mjs node --test tests/cloud-storage.test.mjs
npm run build
```

Miniflare 用真实的本地 D1/R2 引擎验证并发预留、同一任务只占用一次、结果令牌、配额耗尽及过期清理。测试对象是二进制夹具，无付费生成调用。部署先执行 `drizzle/0000_cloud_operations.sql`，再由 Sites 更新 Worker。独立部署另行绑定实际数据库和 bucket。回滚到旧站点版本会恢复旧代码，应先用 Provider 账户级配额保护旧接口，云存储迁移保留。

## 当前边界

- 成片恢复基于持久化状态与结果。中断前未完成的请求可能无法继续，超出租约会允许用户自行重试。独立 API Worker 已支持托管队列，生产 Sites 仍使用同步提交。
- 当前按设备限制 100 个项目，浏览器存储空间可能先达到上限。错误时通知用户。项目备份包含原图，但不包含云成片和灵感库照片。
- 真实手机长时间取景、冷热启动与受控环境的付费成片需要独立验收。本轮桌面数据不得外推为移动端指标。

## v22 发布实测

| 项目 | 测试条件 | 实测结果 |
|---|---|---|
| 线上标准成片 | 公开「午后色块」样片的原图和 LUT 图。一次标准规格提交 | HTTP 200，耗时 38.4 秒。Piksoart 模型为 `gpt-image-2`，实际返回 1536 × 1024 JPEG，188,069 字节 |
| 任务恢复 | 在提交完成后的独立 HTTP 请求中查询状态与结果 | 状态为成功，带令牌下载 HTTP 200，缺令牌 HTTP 404 |
| 桌面窄屏 | Chromium 的 360 px 和 390 px 两个视口 | 两档无整页横向溢出。项目与相机面板可打开和关闭。360 px 启用原图对比后可维持 100% 滤镜强度 |
| 移动端真机 | iOS Safari 与 Android Chrome | 机型、摄像头性能和 15 分钟热稳态仍需实机。桌面窄屏验证只覆盖布局和交互 |

[队列架构、配置和本地测试](generation-queue.md)。
