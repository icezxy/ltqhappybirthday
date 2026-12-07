# 手势圣诞树 · Gesture Christmas Tree

生日页里那棵会听手势的 3D 圣诞树。照片全部来自 `assets/photos/`，散开是星空，收回还是树，编号永远不变。

- 视觉：Three.js 原生 ES Module，无构建步骤
- 交互：MediaPipe Hand Landmarker 识别 👌 / 🖐️ / ✊
- 降级：没有摄像头也能用页面上的按钮把三个动作走完

---

## 怎么本地打开

双击项目根目录的 `start.cmd`（Python 起 127.0.0.1:5510 并自动开浏览器）。

`file://` 直接双击 `index.html` 时这一节是空的：浏览器会拦掉 `<script type="module">`，
照片也因为 canvas 跨源污染进不了 WebGL。页面里已经放了提示卡，按它换成 http:// 打开即可。

---

## 文件

| 文件 | 作用 |
| --- | --- |
| `tree/tree.js` | 场景：树体点云、彩灯、装饰球、顶星、雪花、宝丽来照片、放大层、星空模式 |
| `tree/tree.css` | 舞台、HUD 胶囊、手势镜头小窗、提示条、图例、按钮组、移动端适配 |
| `tree/gesture.js` | 手势分类（`classify`）与摄像头循环（`GestureTracker`） |
| `../assets/models/hand_landmarker.task` | MediaPipe 手部模型，本地加载，断网也能用 |

页面侧的挂载点在 `../index.html`：`<section id="tree">` + `<script type="module" src="tree/tree.js">`，以及 head 里的 `importmap`（three 0.161.0）。

---

## 交互

### 手势

| 手势 | 动作 | 提示 |
| --- | --- | --- |
| 👌 | 第一次：放大离屏幕中心最近的那张 | `放大了第 N 张` |
| 👌（已放大时） | 换下一张，循环 | `第 N+1 张` |
| 🖐️ | 所有照片散成星空，树体针叶散成萤火 | `照片散成星空，编号还在原地等你` |
| ✊ | 聚回圣诞树，照片编号不变；顺手收起放大卡片 | `聚回圣诞树 · 照片编号不变` |

手势需要连续 3 帧才确认，两次触发之间至少间隔 0.9 秒，避免手抖连发。

### 鼠标 / 触摸

- 拖动旋转，滚轮 / 双指缩放
- 直接点树上任意一张照片，也能放大
- 放大状态下点 `👌 放大下一张` 或按 `O` 继续翻

### 键盘（舞台在视口内时）

`O` 放大 / 下一张 · `S` 散成星空 · `F` 聚回圣诞树 · `Esc` 收起放大卡片

---

## 换照片

1. 把照片放进 `assets/photos/`，命名为 `1.jpg`、`2.jpg`……
2. 打开 `tree/tree.js`，改这一个数组即可：

```js
const PHOTO_NUMBERS = [
  1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12,
  13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24
];
```

数组第 `i` 项会显示成 `No.0(i+1)`，也就是提示里说的「第 N 张」。缺号跳过、顺序随你排，加照片只要往数组里补编号（目前是 24 张，顶部胶囊的数字会自动跟着变）。

卡片会按每张图自己的宽高比生成：竖图是竖长卡片、横图是扁卡片，图片整体等比放进纸框里，不裁切也不拉伸（极端比例会在纸框里留一点纸色边）。建议长边 1000px 左右。

---

## 打开方式

摄像头只允许在 **https** 或 **localhost** 下调用，所以：

```powershell
# 本地预览（推荐）：在项目根目录起一个静态服务器
python -m http.server 5510
# 或
npx serve .
```

然后访问 `http://127.0.0.1:5510/index.html`，点「✋ 开启手势控制」，浏览器会询问摄像头权限。

直接双击 `index.html`（`file://`）时，3D 树和按钮都能用，只有摄像头会被浏览器拦掉 —— 这时舞台里会提示「手势：不可用」，不影响其它功能。

---

## 性能与兼容

- 桌面 12000 根松针，窄屏 6500 根；装饰球 74 / 44 个
- `IntersectionObserver` 懒加载：滚动到附近才创建 WebGL 上下文，离开视口暂停渲染
- `prefers-reduced-motion` 下提示条动画减半
- Three.js 与 MediaPipe 走 CDN（jsDelivr / unpkg），模型走本地文件；CDN 拿不到时手势按钮会提示不可用，树照常显示

---

## 调试钩子

浏览器控制台里可以直接驱动场景：

```js
__TREE__.photos()        // 19
__TREE__.state()         // { mode, focusIndex, photos }
__TREE__.gesture('ok')   // 模拟 👌，'palm' / 'fist' 同理
__TREE__.scatter(); __TREE__.gather(); __TREE__.focus(3); __TREE__.close();
```
