# 🎲 来一把 1game · V2

八个极简的「手感挑战」小游戏合集：凭感觉逼近目标，误差越小评价越高。
纯静态项目（原生 HTML / CSS / JavaScript，零依赖、零素材），双击 `index.html` 即可开玩。

> V2 保持深色玻璃拟态与品牌渐变的设计语言不变，重点升级了**算法**、**手感反馈**与**细节设计**。

## 目录结构

```
1game/
├── index.html           # 首页（卡片与最佳成绩由 js/manifest.js 渲染）
├── CHANGELOG.md         # 更新日志（V2 → V2.4）
├── css/
│   ├── base.css         # 设计令牌 + 通用组件 + 弹窗 + 基础响应式
│   ├── home.css         # 首页
│   ├── common-games.css # 多游戏共享组件（画布 / 文字色 / 玩家面板 / 图例）
│   └── games/           # 各游戏独有样式：water / angle / color / second / ladder / sound / centroid / split
├── js/
│   ├── core.js          # 数学工具 / 安全 DOM / 本地存储 / 洗牌袋
│   ├── manifest.js      # 唯一游戏注册表：首页卡片、最佳成绩文案、清空记录
│   ├── audio.js         # WebAudio 合成音效 sfx + 静音事件
│   ├── ui.js            # 提示 / 弹窗 / 评级 / 统一结算 / 成绩追踪
│   ├── input.js         # Canvas 高清适配 / 指针拖拽 / 动画循环
│   ├── geometry.js      # 多边形与线段几何（重一把、分一把共用）
│   ├── boot.js          # 全局快捷键 / 音效开关挂载 / 音频解锁
│   └── games/           # 8 个游戏脚本：water.js … split.js
├── WATER/index.html
├── ANGLE/index.html
├── COLOR/index.html
├── SECOND/index.html
├── LADDER/index.html
├── SOUND/index.html
├── CENTROID/index.html
└── SPLIT/index.html
```

每个游戏页面的引入顺序固定：

- **样式**：`base.css` → `common-games.css` → `games/<游戏>.css`
- **脚本**：`core.js` → `manifest.js` → `audio.js` → `ui.js` → `input.js` →（重一把 / 分一把额外引入 `geometry.js`）→ `games/<游戏>.js` → `boot.js`

新增游戏时只需：写页面与 `js/games/<id>.js`、`css/games/<id>.css`，并在 `js/manifest.js` 的 `GAMES` 里登记一项（首页卡片、最佳成绩文案、首页计数与清空记录自动生效）。

## 玩法速览

| 游戏 | 目标 | 操作 | 评级（误差 / 色差） |
| --- | --- | --- | --- |
| 💧 水一把 | 目标水位 10%~95% | 长按水杯 / 按住 `空格`（双人 `F` / `J`）注水，松手锁定 | ≤1% S+ 起 |
| 📐 角一把 | 目标角度 1°~359° | 拖动手柄或点击圆盘，方向键 ±1°（`Shift` ±5°），精度 0.1° | ≤1° S+ 起 |
| 🌈 色一把 | 随机目标色 | 色环（色相 + 彩度）+ 明度条调色，按 **CIEDE2000** 色差评分 | ΔE ≤1.5 S+ 起 |
| ⏱️ 秒一把 | 目标时长 1.0~30.0s（0.1s 精度） | `空格`（双人 `F` / `J`）开始与掐表 | ≤0.1s S+ 起 |
| 🪜 梯一把 | 目标距离 60~400px | 长按画布 / 按住 `空格`（双人 `F` / `J`）拉伸，松手放倒 | ≤3px S+ 起 |
| 🎧 声一把 | 算法合成的约 6s 原音（限听 3 次） | 调音台音频被整体变速变调；`◀▶` / `←→` 调振频（单人 0.1 半音/档、双人 0.2 半音/档，范围 ±4 半音），长按连调 | 误差 0.0 半音 S+ 起 |
| 📍 重一把 | 随机实心均匀密度多边形（困难模式可中空）的真实重心 | 在图上点击 / 拖动落点，或方向键微调（Shift 加速）、`Enter` 锁定 | ≤4px S+ 起 |
| 🪚 分一把 | 一刀把随机多边形切成两半，越接近五五开越好 | 依次点选起点 / 终点（吸附边缘），只沿两点之间线段下刀，`Tab` 切换、`Enter` 确定；切出 3 块以上会振动拒绝 | ≤1% S+ 起 |

每个游戏都支持 **单人模式** 与 **双人 Battle（BO1 / BO3 / BO5 / BO7 / 无限）**。
页面右上角的 🔊 可开关音效（快捷键 `M`），状态会记住。

## 本地运行

直接打开 `index.html`，或起个静态服务避免部分浏览器的本地文件限制：

```bash
cd 1game && python3 -m http.server 8000
# 浏览器访问 http://localhost:8000
```

## 更新日志

见 [CHANGELOG.md](CHANGELOG.md)（V2 → V2.4：声一把、重一把、分一把与各版本升级记录）。
