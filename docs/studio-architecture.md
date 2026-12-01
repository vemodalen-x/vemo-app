# Luma Studio 软件架构

架构以 Sites v20 为基线。本轮增加本机项目、云端共享预算及成片恢复，沿用共享契约、前端 API 客户端和独立 API Worker 入口。生产仍可使用同一个 Sites Worker 承载页面与 API。两种拓扑使用同一套路由实现。

## 线上架构

```mermaid
flowchart LR
  subgraph Device["浏览器"]
    UI["工作台 · 相机 · 样片 · 灵感库"]
    Local["GPU 预览 · 本地裁剪与推荐"]
    Store[("IndexedDB · 偏好与灵感")]
    UI <--> Local
    Local <--> Store
  end
  subgraph Site["Sites Worker"]
    Pages["Vinext 页面与静态资源"]
    API["成片 · 构图复核"]
  end
  UI -->|"页面与样片"| Pages
  UI -->|"用户确认后提交"| API
  API --> Pikso["Piksoart"]
```

| 层 | 职责 | 主要实现 |
|---|---|---|
| L0 图像操作 | 导入和解码、取景、WebGL 滤镜预览、快门、对照和导出 | `app/photo-file.ts`、`app/camera-preview.tsx`、`app/grade-preview.ts`、`app/grade-export.worker.ts`、`app/pixels.ts` |
| L1 本地智能 | 静态裁剪、实时采样、主题聚类、参考检索、缩略图 LUT 试算、记录偏好 | `app/copilot/`、`app/luts/`、`app/luts/inspiration-store.ts` |
| L2 云端辅助 | 明确授权后复核、对两图生成同风格成片 | `worker/vision.ts`、`worker/images.ts`、`worker/pikso.ts` |
| 共享规则 | 影调、滤镜元数据、尺寸规划、视觉分析负载和 HTTP 契约 | 本分支的 `domain/`。浏览器和后端共用无 DOM、无网络副作用的模块 |

### 运行与数据归属

- **取景。** 原生 Video 提供画面，GPU 路径调色，必要时回退到 CPU。工作台快门使用视频帧生成 JPEG，保留设备拍照入口作为回退。取景视图和低分辨率辅助采样独立。实时辅助从 176 px、约 1.18 Hz 起步，慢机降至 160 px、约 0.5 Hz，快速运动、后台或快门期间可以暂停。取景帧没有云端上传通道。
- **工作台。** React 持有当前照片和调色会话。工作台推荐使用 72 px 缩略图像素和特征数据在 Worker 中试算，最终预览和导出从更高分辨率图像渲染。LUT 输出为 33³ sRGB。
- **灵感库。** IndexedDB `luma-inspiration` v2 的 `boards` 存组、300 px 缩略图、可用的 1024 px JPEG 预览和光色特征。编辑与分析放在 `copilot` store。分析键 `analysis:<schema>:<model>:<hash>` 支持去重和重建。照片、标签和偏好目前都跟随浏览器储存。清理站点数据会清除本机记录。项目另存在本机 IndexedDB，支持调色历史和备份。跨设备通过手动导入备份继续。
- **云端。** 静态构图复核发送小 JPEG 和本地裁剪 ID。AI 成片发送原图衍生 JPEG 和本地 LUT 参考 JPEG。成片输出经过站内 API 返回。带任务标识的成片暂存在 R2，队列模式把请求图暂存到私有 R2，在执行后清理。Piksoart 的实际留存政策需要单独核实。
- **反馈。** `recordFeedback` 记录收藏、参考、裁剪采用与导出。参考和滤镜有独立键，光色标签影响偏好。权重封顶，5 秒内会合并同一动作，浏览器端重新读取偏好后可调整构图参考排序。工作台 LUT 试算当前并未消费这份个人偏好字典。

## 推荐逻辑

```mermaid
flowchart TD
  Input["当前照片 · 实时帧 · 灵感特征"] --> Intent{"推荐用途"}
  Intent -->|"工作台追色"| Color["光色候选 · LUT 试算"]
  Intent -->|"构图与外拍"| Crop["参考排序 · 合法裁剪"]
  Color --> ColorResult["参考理由 · LUT 与强度"]
  Crop --> CropResult["裁剪框 · 参考 · 影调"]
  CropResult --> Feedback["采纳与收藏"]
  ColorResult --> Feedback
```

### 工作台追色

1. 路由优先级为显式单图参考、指定灵感组、自动检索灵感库、按原图。载入 LUT 库失败时使用保底推荐。
2. 自动检索使用亮度 P10/P50/P90、动态范围、阴影、灯点、天空、植被和暖/冷色分布。先筛明显的日夜冲突。个人组最多三组，默认组最多两组。默认候选使用场景原图判光线，用关联的风格变体做调色目标。个人库用个人照片特征组成目标。
3. 对候选 LUT 的 30%、45%、60%、75%、90% 强度在原图缩略图上试算，同一个结果可与多个目标比较。距离衡量亮度、色带、色相分布。质量惩罚覆盖亮暗层次、过度色偏等，肤色保护目前是暖中间调代理。候选 LUT 按家族去重，返回最多四款。
4. 自动候选的光色相关度至少 0.70，试算距离最多 0.122，质量惩罚最多 0.07，并检查有效改善。个人与默认候选接近时优先个人。均不足时生成基于原图的轻量调色配方。这个配方由本地规则计算。明确点击生成后才调用图像编辑服务。
5. 现有匹配理由来自亮度差和策略分支。「画面亮度接近」是光色解释。它本身不提供主体或题材证据。

### 构图与外拍

构图候选先由比例、锚点和显著区域计算，验证归一化裁剪框合法，且估计的显著区域覆盖达到 82% 或 94%。按可行性、画幅差异和偏好选至多三组。显著区域是低分辨率统计，构图辅助不会提供精确机位或拍摄距离。

参考适配先用下式计算，括号内各项为归一化距离，结果截断到 `[0,1]`。

```text
fit = 1 − 0.34 空间明暗 − 0.22 重心位置与尺度
        − 0.16 对比 − 0.15 亮度分布 − 0.13 色彩
        − 0.24 × 日夜冲突
score = fit + 0.09 × 题材词重合 + 相关性门控 × 偏好及探索项
```

题材项依赖两侧已获得的标签。候选光线冲突或适配小于 0.62 时退出自动选择。个人参考达到比较门槛时参与优选。用户锁定会保留该参考。每个裁剪按框内重心、目标比例和近似重复再排序。建议影调来自轻量规则，工作台套用后仍可调整。Piksoart 只给已校验的候选 ID 排序和高层语义，严格过滤未知 ID，超时继续使用局部结果。

### 主题与个性化

先以图片内容 SHA-256 去重，按光色、构图、可用语义分别做小型贪心分组。同一张作品可跨维度出现。用户可调整结果。个人风格、平衡和审美探索共用评分函数。反馈加分有上限；有些路径缺少足够的题材证据时允许回退。

下一轮把「题材适配」「跨场景可迁移的光色」「裁剪可行性」作为独立分数。只在置信度足够时用题材过滤，保留局部颜色与光线相似但题材不同的探索通道。参见 [产品评审与评估方案](product-review.md)。

## 前后端拆分

```mermaid
flowchart LR
  B["Web 前端 · 本地摄影引擎"] -->|"同域 /api"| G["网关或反向代理"]
  G --> A["独立 API Worker"]
  A --> P["Piksoart"]
  A --> S[("D1 帐本 · R2 短期成片")]
```

| 组件 | 代码与职责 | 部署形态 |
|---|---|---|
| Web | `app/`。通过 `app/api-client.ts` 使用相对路径 API，取景、LUT、导出和本地索引保持在浏览器 | 可保留现有 Sites/Vinext Web 部署 |
| 契约与领域规则 | `domain/`。共享路由、数据类型、滤镜目录、视觉响应校验与输出尺寸 | 同一仓库的普通 TypeScript，无需独立服务 |
| API | `worker/api.ts` 路由、`worker/api-entry.ts` 独立入口、`worker/pikso.ts` Provider 转发 | 可与 Web 同 Worker，也可独立构建部署。独立入口不载入 Vinext 或 React |
| 网关 | 对同域 `/api` 代理到独立服务，其他流量到前端 | 迁移时配置。浏览器路径、站点域名和 IndexedDB 作用域保持一致 |
| 存储 | 浏览器 IndexedDB、D1 和 R2 | D1/R2 用于共享额度和短期成片，项目仍本机优先 |

这里的拆分首先解决构建边界和独立验证。独立 API 实例上线需要新的路由映射和运行时密钥配置。内部访问使用网络或平台绑定控制，`Origin` 校验和 CORS 不承担身份或付费授权。下一阶段按需求增加匿名会话或账户权限。

## 开发环境、发布和回滚

1. Node.js 22.13 或更新版本，执行 `npm ci`。开发运行 `npm run dev`。合并前执行 TypeScript、Copilot 测试、API 契约测试和生产构建，见 [README](../README.md)。
2. 同部署时使用 `worker/index.ts`。独立验证用 `npx wrangler dev --config wrangler.api.jsonc --port 8788`，配置见 [API 接口说明](api.md)。密钥按环境添加为 Worker secret。生产状态响应只表示配置开关和密钥存在。
3. 当前生产源托管在 Sites，GitHub `main` 镜像已发布文件。先审查分支，再从同一基线把改动应用到 Sites。前端、后端都能单独构建后，再通过同域网关切换路由。兼容版本前后端可独立回退，出问题时把 `/api` 路由切回 Sites Worker。
4. 发布后使用无副作用的能力接口做冒烟测试。另在授权测试环境运行一次小规格配额测试并验证照片/LUT 导出。记录请求 ID、端到端耗时、超时率、配额拒绝、各预设成本与冷启动。日志中排除照片、base64、完整提示语与密钥。对 iOS Safari、Android Chrome 和桌面浏览器走相同验收场景。

## API 拆分基线的验证

| 检查 | 结果 |
|---|---|
| TypeScript 与 Sites 生产构建 | 通过 |
| Copilot 和 API 边界回归 | 13 项通过。新增用例校验共用路由、代理 origin、无密钥降级和页面回退 |
| 独立 Worker 打包 | Wrangler dry-run 通过。压缩包约 14.6 KiB |
| 独立 Worker 运行 | Workerd 验证两个能力 GET、POST 的同源拒绝与无密钥降级、未知路由的 404 |
| OpenAPI 可解析性 | OpenAPI Spec Validator 校验通过 |

复现自动回归：

```bash
./node_modules/.bin/tsc --noEmit
./node_modules/.bin/esbuild tests/copilot.test.ts tests/api-boundary.test.ts --bundle --platform=node --format=cjs --out-extension:.js=.cjs --outdir=/tmp/luma-tests
node --test /tmp/luma-tests/*.test.cjs
npm run build
```

API 拆分基线只在本地启动独立运行入口。生产继续使用 Sites Worker，供应商和移动端验收须按发布记录查看。

## 成片跟踪和运行边界

请求在 D1 原子预留全局、网络来源和并发额度，预留后调用 Provider。完成的结果写入 R2，客户端凭同一任务令牌恢复输出。状态查询可以区分运行中、成功、失败与已过恢复期。D1 日预算只记录不可逆预留的工作量单位。当天即使结果过期，账本仍保留到计费窗口结束。

Sites 线上继续使用同步提交。独立 API 的 Queue 配置可在浏览器关闭后继续执行，D1 防止重复调用付费 Provider。网关切流需要另一套托管绑定。主动取消、跨设备帐户和退款能力仍需独立验收。详见 [发布与运行说明](studio-release.md)。
