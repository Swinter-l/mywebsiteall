# 校园记忆墙 · campus-cloud-board

校园公开留言板：每个人写下校园里的一个词和一段故事，贴在软木板上；所有人都能来看，登录后可以留言、点赞、收藏。

## 功能

- **词云首页**：词条按热度排列在软木板上，超过 30 个自动分页
- **留言板**：分类筛选、搜索、排序（最新/最热）、加载更多
- **词条详情**：配图、故事、点赞、收藏、分享链接、评论区
- **用户系统**：注册/登录、密码强度提示、密码小眼睛切换
- **头像**：上传照片或选择内置印章头像，全站统一显示
- **他人主页**：点击作者名进入其主页，查看已发布词条和获赞总数
- **个人中心**：我的词条（含审核状态）、我的留言、我的收藏、编辑资料
- **管理后台**：审核待发布词条（通过/拒绝）、用户管理（封禁/解封）
- **新用户审核**：前 3 条词条需管理员审核，之后自动发布

## 技术栈

- 前端：原生 HTML/CSS/JavaScript，零依赖
- 后端：Node.js 原生 HTTP 服务器
- 数据库：MySQL (MariaDB)
- 部署：阿里云 ECS + systemd + Nginx HTTPS

## 快速开始

```bash
# 1. 安装依赖（无第三方依赖，仅需 Node.js ≥ 16）
# 2. 配置数据库
mysql -u root -p mywebsite < db-social.sql

# 3. 启动服务
node server.js
# 默认监听 3000 端口
```

## 环境变量

| 变量 | 默认值 | 说明 |
|------|--------|------|
| `PORT` | 3000 | 监听端口 |
| `WEB_ROOT` | `__dirname` | 静态文件根目录 |
| `DB_HOST` | localhost | 数据库地址 |
| `DB_USER` | root | 数据库用户 |
| `DB_PASS` | (空) | 数据库密码 |
| `DB_NAME` | mywebsite | 数据库名 |

## API 概览

| 方法 | 路径 | 说明 |
|------|------|------|
| GET | /api/cloud | 词云数据 |
| GET | /api/entries | 词条列表（分页/搜索/分类/排序） |
| GET | /api/entries/:id | 词条详情 |
| POST | /api/entries | 发布词条（需登录） |
| DELETE | /api/entries/:id | 删除自己的词条 |
| POST | /api/entries/:id/like | 点赞/取消 |
| POST | /api/entries/:id/favorite | 收藏/取消 |
| GET | /api/entries/:id/comments | 评论列表 |
| POST | /api/entries/:id/comments | 发表评论 |
| GET | /api/users/:id | 用户主页（公开） |
| GET | /api/favorites | 我的收藏 |
| POST | /api/avatar | 上传头像 |
| POST | /api/avatar/builtin | 选择内置头像 |
| POST | /api/auth/register | 注册 |
| POST | /api/auth/login | 登录 |
| PUT | /api/auth/profile | 编辑资料 |
| GET | /api/admin/pending | 待审核列表 |
| POST | /api/admin/entries/:id/review | 审核操作 |
| GET | /api/admin/users | 用户列表 |
| POST | /api/admin/users/:id/ban | 封禁/解封 |

## License

MIT
