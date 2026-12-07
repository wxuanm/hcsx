# hcsx

Cloudflare Pages 静态站点，部署地址 `https://hcsx.pages.dev/`。

## 应用

| 路径 | 说明 |
|---|---|
| `/tavr/` | TAVR 术后居家监测（血压、心率、体重、体温）。数据仅存于患者手机浏览器本地（IndexedDB），服务端不保存任何患者数据。 |

## 文档

规格文档见 [docs/](docs/README.md)。项目按 SDD + TDD 分阶段推进，阶段规划见 [docs/08-roadmap.md](docs/08-roadmap.md)。

## 部署

整个仓库根目录即 Pages 输出目录，无构建步骤。Cloudflare Pages 项目 `hcsx` 连接本仓库，推送到 `main` 自动部署；其他分支生成预览地址。

## 隐私约定

- 本域名下只放自有、可信代码：同源页面可读取 `/tavr/` 的本地健康数据。
- 健康数据备份文件（`*.tavrbak`）不得提交到仓库。
