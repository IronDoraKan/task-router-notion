# Task Router for Notion

本機任務分配網頁：輸入任務後，由本機後端透過 Notion API 新增到指定 Notion database。

## 使用方式

1. 複製 `.env.example` 為 `.env`
2. 在 Notion 建立 integration，取得 `NOTION_API_KEY`
3. 把目標 database 分享給該 integration
4. 填入 `NOTION_DATABASE_ID`
5. 確認 `.env` 內的 property 名稱與 Notion database 欄位一致
6. 啟動：

```powershell
npm start
```

開啟：

```text
http://localhost:5174
```

## Notion 欄位建議

| App 欄位 | Notion property type | 預設 property name |
| --- | --- | --- |
| Task title | Title | Name |
| Assignee | Select 或 Rich text | Assignee |
| Due date | Date | Due |
| Priority | Select | Priority |
| Project | Select | Project |
| Notes | Rich text | Notes |
| Status | Select | Status |

如果 `Assignee` 是 Notion 的 People 欄位，需要改用 Notion user id；目前這版預設支援 select 或 rich text，最適合先用 select 建立團隊成員名單。

## 安全性

`NOTION_API_KEY` 只放在本機後端 `.env`，不會被送到瀏覽器。請不要把 `.env` 上傳到版本控制。
