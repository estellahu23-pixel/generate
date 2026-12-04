# ♠ 德州扑克练习室

单机 6 人桌德州扑克练习工具：和 5 个不同风格的 AI 对手打牌，每手牌自动记录，可以回放和看统计。

## 功能（第一版）

- **6 人单机牌桌**：100BB 起始，盲注 0.5/1BB。AI 有紧凶、松凶、紧弱、跟注站、新手 5 种风格，可以选混合桌、软桌或硬桌。
- **提示面板**：起手牌强度、按 GTO 范围表这手牌该怎么打（Raise / 3Bet / Call / Fold 及频率）、实时胜率（蒙特卡洛模拟）、底池赔率。
- **GTO 范围表**：6 人桌 100BB 的翻前范围，包括各位置 Open、面对 Open（3Bet / Call）、Open 后面对 3Bet（4Bet / Call），用 13×13 表格显示混合频率。数据是近似的 Solver 范围，在 `src/gto/ranges.ts` 里，可以直接修改。
- **范围练习**：随机出一个场景和一手牌，你选 Fold / Call / Raise，马上告诉你对不对和准确频率。可以只出边缘牌、全部手牌或错题，支持键盘（F / C / R，Enter 下一题），会统计正确率、连对和最薄弱的场景，可以专练某一张表。
- **手牌记录**：每手牌自动保存，可以一步一步回放、写复盘备注、按输赢筛选、导出和导入 JSON。
- **统计**：总盈亏、BB/100、VPIP、PFR、3Bet、WTSD、W$SD、各位置盈亏。
- **规则与术语**：牌型大小、一手牌的流程、常用术语、新手建议。
- 完整规则：最小加注、不完整全下加注、主池和边池、未被跟注的筹码退回、平分底池。

## 三种用法

| 方式 | 怎么做 |
|---|---|
| 在线 | 部署到 Railway 后打开网址 |
| 安装成桌面 App | 用 Chrome 或 Edge 打开在线网址，点地址栏右边的「安装」 |
| 离线单文件 | 在线版右上角「下载离线版」，或者自己运行 `npm run build:single`，然后双击 `poker.html` |

> 手牌记录保存在各自的浏览器里。想在在线版和离线版之间同步，用「导出」和「导入」。

## 开发

```bash
npm install
npm run dev          # 本地开发，打开 http://localhost:5173
npm test             # 引擎单元测试
npm run build        # 在线版 -> dist/
npm run build:single # 离线单文件 -> dist-single/poker.html
```

## 部署到 Railway

仓库里已经有 `railway.json`。在 Railway 上选 **New Project → Deploy from GitHub repo**，选这个仓库和分支，再到 **Settings → Networking → Generate Domain** 生成网址。之后每次推送代码都会自动重新部署。

## 代码结构

```
src/engine/   牌、牌型判定、下注和边池、胜率计算（纯逻辑，有单元测试）
src/ai/       AI 对手的决策
src/ui/       牌桌、手牌记录、规则页
src/storage.ts 手牌记录的保存、统计和回放
server.js     Railway 上用的静态文件服务（没有依赖）
```

## 后续计划

- 手动录入线下打的手牌
- 独立的胜率计算器
- 更强的 AI，以及按对手范围计算的胜率
