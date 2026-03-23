# 龟速雨景俄罗斯方块

网页端全屏氛围游戏：俄罗斯方块以极慢速度下落，支持中文自然语言语音控制与循环背景音乐。

## 功能说明

- 全屏画布渲染（占满视口）
- 方块超慢下落（单方块约 1 小时到达底部）
- 语音自然语言控制：左移 / 右移 / 旋转 / 下移，支持连续口令
- 背景音乐循环播放
- 无框架，纯 HTML/CSS/JS

## 目录结构

- `index.html`
- `styles.css`
- `app.js`
- `assets/ambient.mp3`
- `assets/bg-user.jpg`
- `assets/block-user.jpg`
- `assets/bg-rain-reference.png`（历史参考图，当前样式未启用）

## 运行方式

1. 直接打开 `index.html`。
2. 首次进入后点击页面一次，浏览器将解锁音频和麦克风权限。
3. 建议使用 Chrome / Edge 最新版本以获得更稳定语音识别。

## 语音示例

- 左移：`左`、`往左`、`左一点`、`向左移动`
- 右移：`右`、`往右`、`右一点`、`向右移动`
- 旋转：`旋转`、`转一下`、`翻转`、`换方向`
- 连续命令：`左 左 旋转 下`

## Resources & Attribution

下表列出本项目引用或包含的素材来源（含音乐）。

| Resource | Local Path | Source / Provider | Usage |
|---|---|---|---|
| Ambient background music | `assets/ambient.mp3` | 用户提供（原始文件：`E:\新版\结局\slowlyBox\ambient.mp3`） | 页面循环背景音乐（`<audio id="bgm">`） |
| Main background image | `assets/bg-user.jpg` | 用户提供（原始文件：`E:\新版\汇总\beij\微信图片_20260309130301_1687_225.jpg`） | 全屏直铺背景（`styles.css`） |
| Block texture image | `assets/block-user.jpg` | 用户提供（原始文件：`E:\新版\汇总\beij\微信图片_20260309130323_1688_225.jpg`） | 方块纹理/视觉样式参考 |
| Legacy background reference | `assets/bg-rain-reference.png` | 用户提供（历史版本引用） | 当前版本未启用，保留于仓库 |

## 技术引用

- Web Speech API (`SpeechRecognition` / `webkitSpeechRecognition`)：用于语音识别
- HTML5 Audio API：用于背景音乐播放与循环
- Canvas 2D API：用于棋盘与方块绘制

## 版权与使用说明

本项目中的音频与图片素材由用户提供并仅用于该项目演示。若需对外发布、商用或二次分发，请先确认素材版权与授权范围。
