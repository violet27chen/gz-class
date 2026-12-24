# 广职课表（Guangzhi Schedule）

[![License: GPL v3](https://img.shields.io/badge/License-GPLv3-blue.svg)](./LICENSE)
[![Release](https://img.shields.io/github/v/release/violet27chen/gz-class?label=Release&color=007AFF)](https://github.com/violet27chen/gz-class/releases/latest)

> [!IMPORTANT]
> ### 重要的事情说三遍：无广告！无广告！无广告！
> - **彻底零广告**：0 开屏广告、0 弹窗广告、0 摇一摇跳转、0 商业追踪，打开软件秒看下节课与教室。
> - **连上校园网就能用，告别内网教务网页折腾**：在软件内登录一次教务账号后，**只要连上校园网即可直接导入与自动更新课表**（发现换教室 / 调课自动推送提醒）；离开校园网也能离线秒看，还支持公网共享链接免登录同步。
> - **全平台安装包下载**：前往 [GitHub Releases](https://github.com/violet27chen/gz-class/releases/latest) 获取最新 **Windows（NSIS / MSI / 便携版）**、**macOS（Apple Silicon / Intel）**、**Linux（DEB / RPM）** 与 **Android APK**，软件内支持克制不打扰的一键检查更新。

专为**广西职业技术大学**（广西南宁市江南区明阳大道 19 号，原广西职业技术学院）学生打造的跨端课表与学习助手。一套 React 18 前端驱动 **Windows / macOS / Linux（Electron）** 与 **Android 原生客户端**，深度集成**超星学习通**、**大模型自主调用 AI 课表助手（含 Word `.docx` 读写与原地编辑）**、**22 套元素主题与液态玻璃水滴交互**、**高德校内零穿模步行导航**，并配合 **Cloudflare Worker + KV** 提供公网共享课表、云端头像同步、AI 托管代理与国内高速更新加速。

---

## 界面预览

### 桌面端（Windows / macOS / Linux）

<p align="center">
  <img src="./docs/screenshots/desktop-demo.gif" alt="广职课表桌面端动态演示" width="860" /><br />
  <sub><b>动态演示</b> · 等宽周表聚焦 → 右侧滑出课程详情 Inspector → 按日视图 → 全部周筛选 → 公网共享 → 提醒偏好 → 深色模式</sub>
</p>

<p align="center">
  <img src="./docs/screenshots/desktop-week.png" alt="广职课表桌面端周表视图" width="860" /><br />
  <sub><b>周表视图</b> · 双栏满屏架构、可折叠迷你月历与课程状态卡片、等宽七列周表与同课同色色片</sub>
</p>

### 手机端（Android 客户端）

<p align="center">
  <img src="./docs/screenshots/mobile-demo.gif" alt="广职课表手机端动态演示" width="320" /><br />
  <sub><b>动态演示</b> · 按日时间轴 → 切换日期 → 底部半屏详情 Sheet → 周表网格 → 我的设置与本地头像 → 深色模式</sub>
</p>

<table>
  <tr>
    <td align="center" width="50%">
      <img src="./docs/screenshots/mobile-day.png" alt="广职课表手机端按日视图" width="320" /><br />
      <sub><b>按日视图</b> · iOS 风格日期条、正在上课实心高亮与底部液态玻璃 Tab Bar</sub>
    </td>
    <td align="center" width="50%">
      <img src="./docs/screenshots/mobile-week.png" alt="广职课表手机端周表网格视图" width="320" /><br />
      <sub><b>周表网格</b> · 周一至周日全量等宽七列，正在上课 & 下节课同屏聚焦</sub>
    </td>
  </tr>
</table>

---

## 核心功能

### 1. 直连教务与零配置同步
- **应用内直连正方 V9.0 教务系统**（`http://172.20.1.12/jwglxt/`）：自动处理 RSA 公钥加密与验证码，登录凭据仅保存在本机系统级安全加密存储（Windows DPAPI / Android 安全存储）。
- **自动拉取官方作息与校历**：自动获取学校日节次与教学周，内置广西职大官方作息（午休 `11:10–14:00`、下午休息 `17:10–19:00`），登录即用无需手动配置。
- **1 小时无感同步 + 调课变动提醒 + 离线缓存**：校园网内定时静默检查调课，检测到换教室、调课、新增或停课立即推送系统通知；离校断网无缝查看本地缓存，支持手动加课/考试、单课备注与标准 `.ics` 日历导出。

### 2. 超星学习通全链路深度集成（桌面端 & Android）
- **独立持久化绑定**：应用内登录学习通并本地加密保存会话，切换/退出教务账号时保留学习通绑定状态；支持智能课程匹配（严格区分同类分期课程，如「思政课1」与「思政课4」不串课）与手动换绑。
- **任务、分组活动与多级资料目录**：在课程详情卡片中直接查看章节任务点进度、进行中作业/问卷/分组任务详情（含发布时间、剩余时间、小组设置与分组名单），支持 Mooc2 课程资料多级文件夹就地展开与 `← 返回` 导航。
- **应用内文档预览与持久化缓存**：支持直接在软件内预览学习通中的 `.docx`、`.pptx`、`.pdf`、`.txt/.md/.csv/.json` 文件（含返回与外部打开按钮）；统一持久化本地缓存（`cxCache`）大幅减少重复网络等待。

### 3. AI 课表助手（大模型自主工具调用 + Word `.docx` 编辑）
- **双模式自由切换**：
  - **官网托管模式**：开箱即用免配置，服务端与客户端协同支持多轮自主工具调用；
  - **自定义直连模式**：内置 DeepSeek、通义千问、Kimi、豆包方舟、硅基流动、OpenAI、Gemini 及任意 OpenAI 兼容协议预设，国内直连秒回并支持一键测速。
- **大模型自主判断调用工具**：全模式支持 OpenAI Function Calling（`tool_choice: "auto"`），AI 自动联动查课表、找空课、查好友共同空课、查南宁校园天气、查学习通任务/分组/多级专题目录、发起校园导航、添加考试/日程与保存课程备注。
- **Word (`.docx`) 读写与无损原地编辑**：支持上传本地文档分析，也支持 AI 在线拉取学习通中的 `.docx` 文件，按用户意图**保留原排版原地替换修改**或生成全新 `.docx` 文档并以卡片形式直接下载。
- **内置本校权威概况**：内置广西职业技术大学简介、历史沿革、校训、地址、官网、学院及首批职业本科专业信息，随问随答。

### 4. 22 套主题、液态玻璃与多布局排版工作室
- **22 套带特征元素主题**：全适配浅色 / 跟随系统 / 深色模式（含星空甜梦、深海鲸梦、森林物语、复古像素、水墨青瓷、落日橘海、初雪冰晶、枫林晚秋等意境主题）。
- **全应用液态玻璃与水滴折射滑块**：60fps 弹簧阻尼水滴交互覆盖全软件分段开关与移动端导航栏，支持直接点击切换与按住拖拽折射；首次导入课表支持光学融散揭幕动画。
- **动态背景与单课自定义外观**：支持 5 种随主题变色的 GPU 动态背景，以及自定义静态图、GIF 与 MP4/WebM/MOV 视频壁纸（IndexedDB 本地存储）；支持单门课程独立配色、简称、专属图片/视频卡片背景及按周隐藏停课。
- **双人课表对比、课时统计与高清海报导出**：支持保存多位舍友/好友查共同空课；支持学期课时进度统计；支持导出**横版高清周表**与 **9:19.5 手机锁屏壁纸 PNG**，完整同步亮/暗色真实课表色板、卡片背景图、壁纸遮罩、字号、教师与节次时间开关、楼层徽标及今日高亮。

### 5. 公网课表共享 & 云端头像同步
- 由 **Cloudflare Worker + KV** 托管，共享默认关闭；开启后仅上传**严格脱敏**课表（不含学号、密码、Cookie，默认隐藏姓名），同班同学用浏览器/微信点开短链（`https://class.violet27chen.com/xxxxxx`）即可免装 App 直看并导出 `.ics`。
- 个人头像支持云端加密哈希同步，多端登录自动保持一致，随时可一键清除。

### 6. 高德原生平面图、校内步行导航与桌面托盘提醒
- **高德 JS API 2.0 校园平面图**：28 栋广职楼栋与阶梯教室楼层精准校准，内置校内路网 Dijkstra 零穿模步行导航、GPS 定位与语音提示；高德密钥仅存于 Worker Secrets，客户端零暴露。
- **课前 30 分钟提醒与托盘驻留**：桌面端支持关闭窗口询问弹窗（退出软件 / 保留后台运行 / 不再询问）与开机静默自启进托盘；Android 端支持课前通知与悬浮小窗适配。

---

## 项目结构

```text
.
├── ui/                             # 跨端共用 React 18 前端源码
│   ├── App.jsx                     # 主界面、状态编排、视图切换与弹窗路由
│   ├── clock.mjs                   # 校历周次、作息、下节课预测与防撞色算法
│   ├── timetable.mjs               # 大节行编排与午休/下午休息分隔带计算
│   ├── icsExport.mjs               # RFC 5545 标准 .ics 日历文件导出引擎
│   ├── build.cjs                   # esbuild 单文件打包脚本（生成 ui/bundle.html）
│   ├── clock.test.mjs              # 前端核心逻辑、校内路网与 DOCX 解析单元测试
│   ├── components/                 # 模块化 UI 组件
│   │   ├── DesktopSidebar.jsx      # 桌面侧边栏（默认折叠迷你月历与即将上课卡片）
│   │   ├── ScheduleViews.jsx       # 周表/日表/全部周视图与课程详情 Inspector
│   │   ├── ChaoxingPanel.jsx       # 学习通登录、任务/分组/多级目录与文档预览
│   │   ├── AiAssistant.jsx         # AI 课表助手（多会话、流式输出、客户端工具闭环）
│   │   ├── AiConfigDialog.jsx      # AI 官方托管 / 自定义直连模型配置弹窗
│   │   ├── CampusMap.jsx           # 高德校园平面图、GPS 定位与零穿模导航交互
│   │   ├── Dialogs.jsx             # 登录、共享、提醒、关闭确认、隐私与关于弹窗
│   │   ├── FeatureDialogs.jsx      # 双人课表对比、学期课时统计与高清海报导出弹窗
│   │   ├── ThemeDialog.jsx         # 22 套主题、8 套布局与动态壁纸/卡片工作室
│   │   └── MobileMeView.jsx        # 移动端「我的」与设置页
│   ├── utils/                      # 跨端工具库
│   │   ├── aiConfig.mjs            # 自定义直连引擎、共享客户端工具执行器与学校概况
│   │   ├── cxCache.mjs             # 学习通统一内存 + localStorage 持久化缓存
│   │   ├── docReader.mjs           # 零依赖 .docx / 文本文件解析器
│   │   ├── docxBuilder.mjs         # 零依赖 .docx 生成器与无损原地编辑引擎
│   │   ├── posterExport.mjs        # Canvas 2D 高清周表与锁屏壁纸渲染器
│   │   ├── campusRouter.mjs        # 广职校内路网与 Dijkstra 零穿模步行路由
│   │   ├── liquidDroplet.mjs       # 60fps 液态玻璃弹簧水滴交互引擎
│   │   ├── mediaStore.mjs          # IndexedDB 图片/GIF/视频壁纸本地存储
│   │   └── platform.mjs            # 平台桥接、22 套主题常量与通用工具
│   └── styles/                     # 模块化样式表（base / themes / layouts / liquid-glass / schedule / ai / dialogs / map）
├── electron/                       # 桌面端（Windows / macOS / Linux · Electron）
│   ├── main.cjs                    # 窗口、托盘、关闭确认、定时同步、学习通与文件保存 IPC
│   ├── preload.cjs                 # 安全 IPC 桥接
│   ├── schoolClient.cjs            # 正方教务直连 RSA 登录与课表抓取客户端
│   ├── chaoxingClient.cjs          # 学习通登录、任务/分组/多级目录与多格式文档解析
│   ├── shareClient.cjs             # 公网共享课表与云端头像同步客户端
│   ├── notifier.cjs                # 课前 30 分钟提醒引擎与调课差异对比
│   ├── updater.cjs                 # 严格 SemVer 比较与 12 小时防打扰更新检查
│   ├── store.cjs                   # 系统级本地加密存储（DPAPI / safeStorage）
│   └── schoolClient.test.cjs       # 教务、学习通、共享、Worker 与 AI 工具移交单元测试
├── android/                        # Android 原生 WebView 客户端
│   ├── AndroidManifest.xml         # 应用清单与版本号配置
│   └── src/com/guangzhi/schedule/
│       ├── MainActivity.java       # WebView 桥接、系统通知、文件选择与加密存储
│       └── ChaoxingClient.java     # Android 原生学习通客户端与文档读取
├── server/                         # Cloudflare Worker + KV 后端
│   ├── worker.js                   # Worker 路由入口
│   ├── lib/                        # ai.js（AI Agent 与客户端工具移交）、share、avatar、amap、release 代理
│   └── wrangler.toml               # Wrangler 部署与 KV 绑定配置
├── scripts/                        # 图标生成与 Android APK 构建脚本
├── CHANGELOG.md                    # 完整版本更新日志
└── PRIVACY_AND_DISCLAIMER.md       # 隐私政策与免责声明
```

---

## 本地开发与构建

### 环境要求
- Node.js 18+
- 桌面端打包：Electron + `electron-builder`（`npm install` 自动安装）

### 常用命令

```bash
# 安装依赖
npm install

# 运行全部单元测试（当前 22 项）
npm test

# 仅构建前端单文件包（ui/bundle.html，同时同步到 android/assets）
npm run build:ui

# 本地启动 Electron 桌面端预览
npm start

# 打包 Windows 全套安装包（NSIS / MSI / 便携版，输出到 dist/）
npm run build

# 打包 macOS / Linux 安装包
npm run build:mac
npm run build:linux

# 打包飞牛 fnOS 原生 FPK（需安装 fnpack 1.2.3，或设置 FNPACK_BIN）
npm run build:fnos

# 编译并签名 Android APK（输出到 dist/）
npm run build:apk
```

### GitHub Actions 自动构建与发布 Release

飞牛 fnOS 版提供原生 FPK，适用于 x64 / ARM64，依赖应用中心的 Node.js v22 和统一网关（fnOS 1.1.3100 或更新）。在应用中心手动安装 FPK 后，从飞牛桌面打开广职课表。教务登录要求 NAS 能访问校园内网；此版本暂不显示应用内共享入口。教务登录与学习通会话仅保留在 NAS 应用进程内存中，重启后需重新登录。桌面托盘、系统提醒、移动端系统权限及原生更新安装不适用于此版；FPK 升级通过应用中心完成。当前版本尚需 fnOS 真机验收。

FNOS 教务连接支持自动检测或手动选择 NAS 的 IPv4 网络接口（教务登录页）。NAS 需要实际存在通向 172.20.1.12 的校园网路由，例如校园网网卡或已建立的 VPN；仅选择接口不会建立网络连接。

仓库已配置 [`.github/workflows/release.yml`](./.github/workflows/release.yml)，推送版本标签即可自动跑测试并构建全平台安装包发布到 GitHub Releases：

```bash
git tag -a v0.0.7 -m "v0.0.7"
git push origin main v0.0.7
```

也可在 GitHub 仓库的 **Actions → Build & Release → Run workflow** 手动触发。如需保证 CI 打出的 APK 使用固定签名（支持覆盖安装），请在仓库 **Settings → Secrets and variables → Actions** 配置：
- `ANDROID_KEYSTORE_BASE64`：`android/gzschedule.jks` 的 Base64 内容
- `ANDROID_KEY_ALIAS`、`ANDROID_STORE_PASS`、`ANDROID_KEY_PASS`（可选）

### Cloudflare Worker 部署

```bash
cd server

# 1. 配置密钥到 Cloudflare Secrets（切勿写入源码）
npx wrangler secret put AMAP_KEY
npx wrangler secret put AMAP_JSCODE
npx wrangler secret put AI_API_KEY      # 可选：开启官网托管 AI 大模型模式
npx wrangler secret put AI_BASE_URL     # 官网托管 AI 上游接口地址（仅存服务端 Secret，切勿写入源码或客户端）

# 2. 部署 Worker
npx wrangler deploy --config wrangler.toml
```

---

## 隐私与免责声明

请阅读 [PRIVACY_AND_DISCLAIMER.md](./PRIVACY_AND_DISCLAIMER.md)：

- 本软件为学生自主开发的开源非官方课表辅助工具，与广西职业技术大学及超星学习通官方无隶属关系；
- 教务与学习通账号密码仅使用操作系统原生加密能力保存在你的本地设备中，绝不会上传至任何第三方服务器；
- 开启公网共享仅上传脱敏后的课程安排，且可随时一键删除；AI 助手生成的内容与文档仅供参考，请以学校官方通知为准。

---

## 开源协议

本项目基于 **[GNU General Public License v3.0 (GPL-3.0)](./LICENSE)** 开源发布。

- 允许免费使用、研究、修改和分发本项目代码；
- 任何基于本项目的修改或衍生版本，在对外分发时**必须同样以 GPL-3.0 协议开放源代码**，并保留原始版权声明与协议说明（防止被闭源套壳或植入广告再分发）。
