# 广职课表（Guangzhi Schedule）

专为**广西职业技术大学**（明阳大道 19 号）学生打造的轻量跨平台课表工具，同一套 React 前端驱动 **Windows 便携版（Electron）** 与 **Android 客户端（原生 WebView + 闹钟/灵动岛服务）**，配合 **Cloudflare Worker + KV** 提供公网课表共享与高德地图密钥安全反代。

---

## 界面预览

### 动态交互演示（桌面端 & 手机端）

<table>
  <tr>
    <td align="center" width="66%">
      <img src="./docs/screenshots/desktop-demo.gif" alt="广职课表桌面端动态演示" width="600" /><br />
      <sub><b>Windows 桌面端</b> · 周表聚焦 → 课程详情 → 按日午休高亮 → 全部周筛选 → 公网共享 → 提醒设置</sub>
    </td>
    <td align="center" width="34%">
      <img src="./docs/screenshots/mobile-demo.gif" alt="广职课表手机端动态演示" width="240" /><br />
      <sub><b>Android 手机端</b> · 午休高亮 → 点选周几 → 周表清单/网格 → 详情 → 灵动岛与系统日历上岛</sub>
    </td>
  </tr>
</table>

<details>
<summary>展开查看高清静态大图（桌面端周表 / 手机端按日与周表网格）</summary>

#### 桌面端（Windows 便携版）

<p align="center">
  <img src="./docs/screenshots/desktop-week.png" alt="广职课表桌面端周表视图" width="880" />
</p>

#### 手机端（Android 客户端）

<table>
  <tr>
    <td align="center" width="50%">
      <img src="./docs/screenshots/mobile-day.png" alt="广职课表手机端按日视图与午休高亮" width="320" /><br />
      <sub><b>按日视图</b> · 午休时段动态高亮 & 黑金下节课聚焦</sub>
    </td>
    <td align="center" width="50%">
      <img src="./docs/screenshots/mobile-week.png" alt="广职课表手机端周表网格视图" width="320" /><br />
      <sub><b>周表网格</b> · 正在上课 & 下节课同屏高亮</sub>
    </td>
  </tr>
</table>

</details>

---

## 核心功能

### 1. 直连教务与零配置同步
- **应用内直连正方 V9.0 教务系统**（`http://172.20.1.12/jwglxt/`）：自动处理 RSA 公钥加密与验证码，登录凭据仅保存在本机系统级加密存储（Windows DPAPI / Android Keystore AES-256-GCM）。
- **自动拉取官方作息与校历**：自动获取学校日节次与教学周并内置广西职大官方默认作息（午休 `11:10–14:00`、下午休息/晚餐 `17:10–19:00`），学生登录即可使用，无需手动配置作息。
- **30 秒无感同步 + 离线缓存**：校园网内自动刷新，离校断网时无缝展示本地缓存课表；顶部实时显示内网连通性与账号状态，支持一键退出登录与清空本地课表。

### 2. 现代高辨识度课表界面
- **多视图适配**：
  - **桌面端**：紧凑居中大节周表 + 全部周结构化筛选视图；
  - **手机端**：默认单日清晰卡片视图，支持一键切换周表清单/网格与全部周，支持点击周几直接切换（保留顺滑上下滚动，防误触横滑）。
- **视觉聚焦与防撞色**：
  - 14 套非绿高区分度课程色板，按当前可见周零重复分配；
  - **下节课**采用黑金高对比高亮（Obsidian + Gold），**正在上课**采用深空紫电青光晕；
  - **休息时间高亮**：午休与晚餐时段四端同步亮出动态流光分隔带与顶部状态徽标。

### 3. 公网课表共享（脱敏免登录同步）
- 由 **Cloudflare Worker + KV** 托管，仅在用户主动开启共享时上传**严格脱敏**的课表内容（自动拦截并拒绝包含密码、Cookie、学号等敏感字段的数据）。
- 同班同学在公网环境下输入 6 位短码或共享链接即可免登录订阅并自动同步，发布者可随时一键停止共享并彻底删除云端数据。

### 4. 2026 官网彩图与零穿模校内步行导航
- **内置 2026 版高清官网校园彩图**（压缩为 320 KB WebP 本地内嵌，打开秒出不反复拉取），按真实 GCJ-02 坐标精准叠加在高德 JS API 2.0 引擎上；高德 API Key 与安全密钥仅存放于 Cloudflare Worker Secrets，客户端零明文暴露。
- **28 栋官方楼栋精准校准**：覆盖 `第一/二/三教学楼`、`第一/二实训楼`、`综合实训楼`、`涉农大楼（产教融合楼）`、`思源楼`、`综合楼`、`图书信息大楼（含党性教育中心）`、`文体馆`、`游泳馆`、`一/二食堂`、`体育场`、`西门/南门` 等，点任意课表教室即可直达对应楼栋。
- **专属校内路网零穿模规划**：内置 `崇德路`、`芒果路`、`博雅路`、`榕树路`、`职大路`、`礼和路`、`尚美路`、`金光路` 等校内道路图与 Dijkstra 最短路径引擎，路线严格贴合校内道路行走不穿楼，支持设备原生 GPS 定位、电脑端「点图选位置」与逐步路名导航。

### 5. 上课提醒、防杀后台与顶部挖孔灵动岛
- **退出软件依然准时唤醒**：Android 端采用系统级 `AlarmManager.setAlarmClock` + 未来 5 节课预排 + `WAKE_LOCK` + 开机/更新自恢复（`BOOT_COMPLETED` / `MY_PACKAGE_REPLACED`）；Windows 端支持最小化至系统托盘并在课前 30 分钟内弹出原生系统通知。
- **顶部挖孔黑色灵动岛胶囊（Android 全品牌通用）**：课前 30 分钟自动从顶部前置摄像头挖孔处长出纯黑圆润胶囊（左右避让镜头，显示教室与实时秒级倒计时），点击可展开大卡片查看详情/打开课表/关闭，上课自动切为下课倒计时，下课自动收起并停止服务。
- **系统日历上岛联动（iQOO 原子岛 / OPPO 流体云 / 小米华为实况窗）**：支持一键将未来 4 周课程写入手机原生系统日历（附带 `[广职课表自动同步]` 标记，支持变动增量更新与一键清除，绝不改动个人日程）。
- **可跳过授权引导**：首次进入 Android 客户端时展示权限清单并支持跳过，后续随时可在「提醒」弹窗内一键重新授权。

---

## 项目结构

```text
.
├── ui/                         # 跨端共用 React 18 前端源码
│   ├── App.jsx                 # 主界面、视图切换、共享与权限/提醒弹窗
│   ├── campusMap.jsx           # 2026 官网彩图地图、GPS 定位与导航交互
│   ├── campusRouter.mjs        # 广职校内路网与 Dijkstra 零穿模步行路由
│   ├── campus-overlay.webp     # 2026 官网高清校园平面图（本地内嵌 WebP）
│   ├── clock.mjs               # 校历周次、作息、下节课预测与防撞色算法
│   ├── timetable.mjs           # 大节行编排与午休/晚餐分隔带计算
│   ├── style.css               # 响应式样式（桌面端与 360px 窄屏手机适配）
│   ├── build.cjs               # esbuild 单文件打包脚本（生成 ui/bundle.html）
│   └── clock.test.mjs          # 前端核心逻辑与校内路网单元测试
├── electron/                   # Windows 桌面端（Electron）
│   ├── main.cjs                # 窗口、托盘、定时同步、课前提醒与权限管理
│   ├── preload.cjs             # 安全 IPC 桥接
│   ├── schoolClient.cjs        # 正方教务直连 RSA 登录与抓取客户端
│   ├── shareClient.cjs         # 公网共享课表客户端
│   ├── notifier.cjs            # 课前 30 分钟提醒引擎
│   ├── store.cjs               # Windows DPAPI 本地加密存储
│   ├── termClock.cjs           # 校历与作息解析
│   └── schoolClient.test.cjs   # 教务登录、共享与 Worker 单元测试
├── android/                    # Android 原生外壳（无 Gradle 轻量直编）
│   ├── AndroidManifest.xml     # 应用清单与权限声明
│   ├── res/                    # 图标与主题样式
│   └── src/com/guangzhi/schedule/
│       ├── MainActivity.java           # WebView 容器、JS Bridge 与权限跳转
│       ├── SchoolClient.java           # 正方教务直连客户端
│       ├── SecureStore.java            # Android Keystore AES-256-GCM 加密存储
│       ├── ShareClient.java            # 公网共享客户端
│       ├── ClassReminderReceiver.java  # 系统闹钟唤醒、开机恢复与实况通知
│       ├── DynamicIslandService.java   # 顶部挖孔黑色灵动岛悬浮胶囊服务
│       └── CalendarSync.java           # 系统日历安全同步（上原子岛/流体云）
├── server/                     # Cloudflare Worker + KV 后端
│   ├── worker.js               # 共享课表 API + 高德 JS API 2.0 安全密钥反代
│   └── wrangler.toml           # Wrangler 部署与 KV 绑定配置
├── scripts/
│   ├── build-apk.ps1           # Android APK 一键编译、对齐与 v2/v3 签名脚本
│   └── gen-icon.ps1            # 统一图标生成脚本（白底绿色「广」字）
└── PRIVACY_AND_DISCLAIMER.md   # 隐私政策与免责声明
```

---

## 本地开发与构建

### 环境要求
- Node.js 18+
- Windows 打包：Electron + `electron-builder`（`npm install` 自动安装）
- Android 打包：JDK 17+ 与 Android SDK（`platforms/android-34`、`build-tools/36.0.0`）

### 常用命令

```bash
# 安装依赖
npm install

# 运行全部单元测试（13 项：教务登录、共享、Worker、提醒、周次、校内零穿模路由）
npm test

# 仅构建前端单文件包（ui/bundle.html）
npm run build:ui

# 本地启动 Electron 桌面端预览
npm start

# 打包 Windows 便携版 EXE（输出到 dist/广职课表-Electron.exe）
npm run build

# 编译并签名 Android APK（输出到 dist/广职课表.apk）
npm run build:apk
```

### Cloudflare Worker 部署

```bash
cd server

# 1. 配置高德 Web端 (JS API) Key 与安全密钥到 Cloudflare Secrets（切勿写入源码）
npx wrangler secret put AMAP_KEY
npx wrangler secret put AMAP_JSCODE

# 2. 部署 Worker
npx wrangler deploy --config wrangler.toml
```

---

## 隐私与免责声明

请阅读 [PRIVACY_AND_DISCLAIMER.md](./PRIVACY_AND_DISCLAIMER.md)：

- 本软件为学生自主开发的非官方课表辅助工具，与广西职业技术大学官方无隶属关系；
- 教务账号密码仅使用操作系统原生加密能力保存在你的本地设备中，绝不会上传至任何第三方服务器；
- 开启公网共享仅上传脱敏后的课程安排，且可随时一键删除。
