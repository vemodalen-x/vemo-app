# Luma Studio 中国大陆与国际版上线方案

目前国际版在 [blackpic.pikso.art](https://blackpic.pikso.art/)，使用 ChatGPT Sites 发布。自定义域名目前仍接入 Sites 的服务。它能统一品牌入口，单靠换域名无法改变宿主、跨境链路或 AI 服务的覆盖区域。大陆版建议复用这个仓库与大部分前端，独立部署、独立配置提供商和存储。

## 产品与部署决策

| 版本 | 建议目标 | 首次发布的功能 | 后续接入 |
|---|---|---|---|
| 国际版 | 保持现有 Sites 生产环境 | LUT、胶片暗房、灵感库、规则与 Pikso 云构图、AI 成片 | 延用现有 Provider、配额和项目存储策略 |
| 大陆版起步 | 采用支持备案的域名和中国大陆源站 | 浏览案例、上传到浏览器、规则构图、自动影调、暗房、本机项目、JPG 和 LUT 导出 | 上线前完成独立构建、域名接入和大陆多运营商验证 |
| 大陆版云能力 | 中国大陆同域 API 和 storage，分别接入当地可用服务 | 先接入视觉分析／云构图，再接入生成式精修 | 确认具体模型、区域、授权、应用上线登记及适用的生成内容标识 |

香港源站可以用于跨境访问试点。它仍需实测广东、华东、华北及移动数据下的访问表现，不能据此推定全国稳定。大陆正式站点和大陆 CDN 的接入要求应以所在地通信管理局与服务商为准。[接入服务商的备案说明](https://www.alibabacloud.com/help/en/icp-filing/basic-icp-service/product-overview/icp-filing-requirements-for-a-regular-website) · [大陆 CDN 接入要求](https://www.alibabacloud.com/help/en/icp-filing/basic-icp-service/product-overview/use-alibaba-cloud-cdn)

```mermaid
flowchart TD
    Repo["同一 GitHub 代码库"] --> Global["国际版 Sites"]
    Repo --> China["大陆版独立构建与部署"]
    Global --> Pikso["国际版 Pikso"]
    China --> Local["同域静态资源与本机处理"]
    China --> CNAPI["大陆同域 API 与境内存储"]
    CNAPI --> Provider["当地可用的云模型"]
```

## 实现顺序

1. **确定运营主体和域名。** 先让拟选接入商按实际注册局、后缀、实名认证主体和注册商预审 `pikso.art`。预审有影响时先选择可备案、品牌可延续的主域名，避免把用户导向一个还无法上线的地址。根据实际业务确定个人或企业主体。大陆非经营性互联网信息服务实行备案，经营性互联网信息服务实行许可。对订阅、会员和付费生成的分类及其他许可，由你的运营主体与当地主管部门确认。[互联网信息服务管理办法](https://xzfg.moj.gov.cn/mobile/law/detail?LawID=1756)
2. **先发布本机版。** 制作大陆发布构建，把字体、案例 WebP、LUT、Worker 脚本、可下载文件都放到大陆可用的同域源站或 CDN。确保浏览器首屏和完整本机编辑过程中不需要访问 ChatGPT、海外图片、海外字体或国际版 API。现有工作台计算逻辑和媒体在仓库内可复用。当前 Sites 构建输出包含 Worker 与服务端路由，需补齐独立大陆宿主的构建和运行方式，并实测 `/`、`/studies` 及刷新路由。用能力响应关闭云入口，保留本地功能。
3. **再接入独立云端适配器。** 延用 `/api/copilot/vision` 等产品接口的结构与本地裁剪校验，服务器按部署环境选择 Provider。视觉候选可评估阿里云百炼中国大陆地域的 Qwen 视觉理解模型。它提供 OpenAI 兼容接口，适配时按其具体端点转换请求与结构化响应，分别验证视觉构图和图像编辑，不假设 `/responses` 和图像编辑接口兼容。大陆版应可独立关闭云功能。OpenAI 的 ChatGPT 与 API 有地域支持边界，国际版模型与密钥不作为大陆服务的上线依赖。[百炼视觉接口](https://help.aliyun.com/zh/model-studio/qwen-vl-compatible-with-openai) · [OpenAI 地域支持](https://help.openai.com/en/articles/7947663-chatgpt-and-openai-api-supported-countries-and-territories)
4. **先审数据路径，再开放云生成。** 初版原图和灵感库留在浏览器。开启大陆云能力时，按告知后确认、最少必要、短时保留与可删除设计，记录上传缩略图、输出、日志和备份去向。优先选择境内部署、境内处理与存储。若确有个人信息出境，需根据数据类型、敏感性、规模及运营主体评估适用的告知、同意与出境机制。向当地网信部门或服务商确认产品是否适用备案／登记与公示，并按适用规则为生成图片及导出提供显式或隐式标识能力。[数据跨境流动规定](https://www.cac.gov.cn/2024-03/22/c_1712776611775634.htm) · [生成式 AI 服务管理暂行办法](https://www.miit.gov.cn/zcfg/qtl/art/2023/art_f4e8f71ae1dc43b0980b962907b7738f.html) · [备案与登记公告](https://www.cac.gov.cn/2026-11/20/c_1796918603542950.htm) · [生成合成内容标识办法](https://www.cac.gov.cn/2025-03/14/c_1743654684782215.htm)
5. **验收后分批开放。** 用大陆电信、联通、移动和手机数据，分地区检查首页资源、照片导入、本地预览、LUT/JPG 导出、摄像头权限及云超时后的本地回退。基础版与云功能分别测试。记录首屏时间、静态资源失败率、图片处理 P95，并在发布后保留云功能一键关闭机制。个人项目保存在浏览器的当前域名下，双站点的本地项目通过工作台备份导入迁移。

当前交付为上线设计与前后端边界。大陆域名、接入商、备案主体、源站及境内 Provider 还需分别落实。
