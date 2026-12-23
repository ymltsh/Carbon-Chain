# Carbon Chain · First Letter

基于 YourChar a06b71b 的本地开发分支。保留上游许可证、SMS 与配置界面。Node.js 24 下验证。

## 离线演示

```sh
npm ci --ignore-scripts
npm run build
npm run carbon -- demo
node --test dist/test/carbon-mail.test.js dist/test/world-autonomy.test.js
node scripts/carbon-smoke.mjs
```

演示使用内存信箱和预写的模拟回信。16 点的 Eleanor 尚未收到退赛消息，先寄出钢琴修好的消息。20 点收到用户的信，22 点回信送达。最后一条检查用回环 HTTP 模拟供应商验证实际请求，不需要密钥。

## 接入自己的角色

在项目根目录设置独立状态目录，避免使用原有聊天数据。首次启动在 Carbon Chain 内创建角色并配置兼容模型。网页会自动投递。若需要改用命令行，先停止网页服务。
```sh
export CARBON_STATE_DIR="$PWD/.carbon"
npm start
# 配好角色和模型后 Ctrl+C
npm run carbon -- list
# 用输出的角色 ID 替换 ID
npm run carbon -- send ID "I may withdraw from the competition."
# 默认每程 30 秒，送达后执行一次，调用真实模型可能产生费用
npm run carbon -- tick ID
# 等回信到达后查看
npm run carbon -- show ID
```

本地单用户原型。tick 每次处理一封待回复来信，失败后重试同一命令。show 与 tick 都会补投到期邮件。重试不会重复入箱，但并发执行可能重复计费。信箱以明文保存在状态目录 post.sqlite。请勿在共享终端输入私人信件。

## 原生会话边界

真实模式下，投递后才调用 YourChar 的 openCanonicalPrivateConversation 和 sendMessage。沿用角色普通私聊的上下文、模型、工具权限与记忆策略。启用哪些记忆、是否抽取新事实取决于上游配置。演示模式使用预写内容。

信箱保存原文，原生会话另有带信封提示的消息和回复。旧版信件保留在信箱，已回复的历史不会自动重放。助手草稿和批改结果不经此通道。角色发出的回复在生成时已进入原生会话，信箱在投递到期后才显示。不要同时从原生私聊窗口查看或操作同一会话，以免提前看到回信。

单进程串行使用。同一来信仍是原生会话最近一轮时，恢复已完成的回复或交给原生重试机制。中途切换到其他对话轮次后不保证跨库恰好执行一次。使用专用状态目录和可信的角色及工具配置。Web 信箱运行说明见 README。


## 网页入口与构建

`npm run build` 先编译服务端，再以 vue-tsc 检查独立工作台并用 Vite 将生产资源写入 `dist/mail-workspace`。部署时保留该目录及仓库的 `carbon/` 资源；运行时不需要 Vite 开发服务器或 CDN。裸路径 `/` 与 `/mail/home` 提供通信首页，`/mail/setup` 提供首次配置；中文和英文仅覆盖这两页。`/mail/inbox`、`/mail/manage` 继续使用独立原生信箱，`/ui` 打开原生完整工作台，`/mail/legacy` 和 `/index.html` 保留过渡叠加界面。

## 独立信箱的端到端验收

先运行 `npm ci --ignore-scripts` 和 `npm run build`。若已安装兼容的 Chromium，可运行：

```sh
CARBON_CHROMIUM=/path/to/chromium npm run test:carbon:web
```

也可先用 `node node_modules/playwright-core/cli.js install chromium --only-shell` 安装 Playwright 对应版本，再运行 `npm run test:carbon:web`。测试启动实际的 `npm start`，使用临时状态目录与仅在回环地址监听的模拟角色/指导服务。不会修改平时使用的信箱、发送真实信件给外部服务或产生模型费用。移动宽度是桌面 Chromium 模拟，不代替真机验收。


独立管理页的回归同时覆盖模型编辑与服务发现、显式连接测试、笔友及头像管理、指导模型选择优先级和失效时不回退。测试会停止真实服务、复制临时状态目录，再在原端口启动；检查在途信继续投递、草稿未被隐式合并，以及手动迁移不会覆盖冲突。重复寄出同一请求标识与原文返回成功；同标识但不同正文返回 409。此机制保证的是入箱去重，不是供应商端绝对只计费一次。

## 服务独立化

## 网络

WebUI 只监听一个地址。默认本机回环，局域网使用私有 IPv4。网络设置保存在状态目录的 `network.json`。可用 `CARBON_HOST` 和 `CARBON_PORT` 覆盖地址及端口。显式指定私有地址时协议默认 HTTPS，使用 `CARBON_PROTOCOL=http` 可切换为明文。局域网密码文件为 `web-password`，每次启动更换。HTTPS 首次启动生成 `tls-<IP>/ca.crt` 和有效期 180 天的服务器证书。到期后停止服务，移走对应的证书目录，再次启动并重新信任新的 CA。

构建后运行 `npm run test:carbon:network`，在临时目录验证 HTTP 和 HTTPS 登录、配置写入、跨站拦截及寄信。测试需要 OpenSSL。

## IM

默认 IM 模式为 off；优先级 `CARBON_IM_RUNTIME_MODE`、`YOURCHAR_IM_RUNTIME_MODE`、`RP_AGENT_IM_RUNTIME_MODE`。显式 local 启动内置运行时；external 使用已有网关。显式 auto 兼容旧选择：指定网关走 external，否则非测试启动内置运行时。IM 关闭时旧凭据不会开放外部收件接口。
