import http from "node:http";
import https from "node:https";
import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const publicDir = path.join(__dirname, "public");
const dataFile = path.join(__dirname, "data", "tasks.json");

await loadEnv(path.join(__dirname, ".env"));

const config = {
  port: Number(process.env.PORT || 5174),
  notionApiKey: process.env.NOTION_API_KEY || "",
  notionDatabaseId: normalizeDatabaseId(process.env.NOTION_DATABASE_ID || ""),
  notionVersion: process.env.NOTION_VERSION || "2022-06-28",
  properties: {
    title: process.env.NOTION_TITLE_PROPERTY || "Name",
    assignee: process.env.NOTION_ASSIGNEE_PROPERTY || "Assignee",
    assigneeType: process.env.NOTION_ASSIGNEE_TYPE || "select",
    dueDate: process.env.NOTION_DUE_DATE_PROPERTY || "Due",
    priority: process.env.NOTION_PRIORITY_PROPERTY || "Priority",
    project: process.env.NOTION_PROJECT_PROPERTY || "Project",
    notes: process.env.NOTION_NOTES_PROPERTY || "Notes",
    status: process.env.NOTION_STATUS_PROPERTY || "Status",
    defaultStatus: process.env.NOTION_DEFAULT_STATUS || "Submitted"
  },
  lists: {
    assignees: splitList(process.env.TASK_ROUTER_ASSIGNEES || "Alex,Jamie,Sam"),
    projects: splitList(process.env.TASK_ROUTER_PROJECTS || "Operations,Finance,Customer Support"),
    priorities: splitList(process.env.TASK_ROUTER_PRIORITIES || "Low,Normal,High,Urgent")
  }
};

const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url || "/", `http://${req.headers.host}`);

    if (req.method === "GET" && url.pathname === "/api/config") {
      return sendJson(res, 200, {
        connected: Boolean(config.notionApiKey && config.notionDatabaseId),
        databaseId: maskId(config.notionDatabaseId),
        lists: config.lists,
        properties: {
          title: config.properties.title,
          assignee: config.properties.assignee,
          dueDate: config.properties.dueDate,
          priority: config.properties.priority,
          project: config.properties.project,
          notes: config.properties.notes,
          status: config.properties.status
        }
      });
    }

    if (req.method === "GET" && url.pathname === "/api/tasks") {
      return sendJson(res, 200, { tasks: await readTasks() });
    }

    if (req.method === "POST" && url.pathname === "/api/tasks") {
      const task = await readJsonBody(req);
      const validation = validateTask(task);
      if (validation) return sendJson(res, 400, { error: validation });

      if (!config.notionApiKey || !config.notionDatabaseId) {
        return sendJson(res, 422, {
          error: "Notion API 尚未設定。請建立 .env 並填入 NOTION_API_KEY 與 NOTION_DATABASE_ID。"
        });
      }

      const notionResult = await createNotionTask(task);
      const savedTask = {
        id: notionResult.id,
        url: notionResult.url,
        title: task.title.trim(),
        assignee: task.assignee,
        dueDate: task.dueDate,
        priority: task.priority,
        project: task.project,
        status: "Synced",
        createdAt: new Date().toISOString()
      };
      await prependTask(savedTask);
      return sendJson(res, 201, { task: savedTask });
    }

    if (req.method === "GET") {
      return serveStatic(url.pathname, res);
    }

    sendJson(res, 405, { error: "Method not allowed" });
  } catch (error) {
    sendJson(res, 500, { error: error.message || "Unexpected server error" });
  }
});

server.listen(config.port, () => {
  console.log(`Task Router is running at http://localhost:${config.port}`);
});

async function loadEnv(filePath) {
  try {
    const content = await fs.readFile(filePath, "utf8");
    for (const line of content.split(/\r?\n/)) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith("#")) continue;
      const index = trimmed.indexOf("=");
      if (index === -1) continue;
      const key = trimmed.slice(0, index).trim();
      const value = trimmed.slice(index + 1).trim();
      if (!(key in process.env)) process.env[key] = value;
    }
  } catch {
    // Missing .env is allowed so the UI can explain what still needs setup.
  }
}

function validateTask(task) {
  if (!task || typeof task !== "object") return "任務資料格式不正確。";
  if (!String(task.title || "").trim()) return "請輸入任務名稱。";
  if (!String(task.assignee || "").trim()) return "請選擇負責人。";
  if (!String(task.dueDate || "").trim()) return "請選擇截止日期。";
  if (!String(task.priority || "").trim()) return "請選擇優先順序。";
  if (!String(task.project || "").trim()) return "請選擇專案。";
  return "";
}

async function createNotionTask(task) {
  const body = {
    parent: { database_id: config.notionDatabaseId },
    properties: buildNotionProperties(task)
  };

  return notionRequest("/v1/pages", "POST", body);
}

function buildNotionProperties(task) {
  const p = config.properties;
  const properties = {
    [p.title]: {
      title: [{ text: { content: task.title.trim() } }]
    },
    [p.dueDate]: {
      date: { start: task.dueDate }
    },
    [p.priority]: {
      select: { name: task.priority }
    },
    [p.project]: {
      select: { name: task.project }
    },
    [p.notes]: {
      rich_text: task.notes
        ? [{ text: { content: String(task.notes).slice(0, 1800) } }]
        : []
    }
  };

  if (p.status) {
    properties[p.status] = { select: { name: p.defaultStatus } };
  }

  if (p.assigneeType.toLowerCase() === "rich_text") {
    properties[p.assignee] = { rich_text: [{ text: { content: task.assignee } }] };
  } else {
    properties[p.assignee] = { select: { name: task.assignee } };
  }

  return properties;
}

function notionRequest(endpoint, method, body) {
  const payload = JSON.stringify(body);
  const options = {
    hostname: "api.notion.com",
    path: endpoint,
    method,
    headers: {
      Authorization: `Bearer ${config.notionApiKey}`,
      "Content-Type": "application/json",
      "Notion-Version": config.notionVersion,
      "Content-Length": Buffer.byteLength(payload)
    }
  };

  return new Promise((resolve, reject) => {
    const req = https.request(options, (res) => {
      let response = "";
      res.setEncoding("utf8");
      res.on("data", (chunk) => (response += chunk));
      res.on("end", () => {
        const parsed = response ? JSON.parse(response) : {};
        if (res.statusCode >= 200 && res.statusCode < 300) {
          resolve(parsed);
        } else {
          reject(new Error(parsed.message || `Notion API error ${res.statusCode}`));
        }
      });
    });

    req.on("error", reject);
    req.write(payload);
    req.end();
  });
}

async function serveStatic(urlPath, res) {
  const safePath = urlPath === "/" ? "/index.html" : urlPath;
  const filePath = path.normalize(path.join(publicDir, safePath));
  if (!filePath.startsWith(publicDir)) return sendText(res, 403, "Forbidden");

  try {
    const data = await fs.readFile(filePath);
    sendBuffer(res, 200, data, contentType(filePath));
  } catch {
    sendText(res, 404, "Not found");
  }
}

async function readJsonBody(req) {
  let body = "";
  for await (const chunk of req) body += chunk;
  return JSON.parse(body || "{}");
}

async function readTasks() {
  try {
    return JSON.parse(await fs.readFile(dataFile, "utf8"));
  } catch {
    return [];
  }
}

async function prependTask(task) {
  const tasks = await readTasks();
  tasks.unshift(task);
  await fs.mkdir(path.dirname(dataFile), { recursive: true });
  await fs.writeFile(dataFile, JSON.stringify(tasks.slice(0, 25), null, 2));
}

function sendJson(res, status, data) {
  sendText(res, status, JSON.stringify(data), "application/json; charset=utf-8");
}

function sendText(res, status, text, type = "text/plain; charset=utf-8") {
  res.writeHead(status, { "Content-Type": type });
  res.end(text);
}

function sendBuffer(res, status, data, type) {
  res.writeHead(status, { "Content-Type": type });
  res.end(data);
}

function splitList(value) {
  return value.split(",").map((item) => item.trim()).filter(Boolean);
}

function normalizeDatabaseId(value) {
  return value.replace(/-/g, "").trim();
}

function maskId(value) {
  if (!value) return "";
  return `${value.slice(0, 6)}...${value.slice(-4)}`;
}

function contentType(filePath) {
  const ext = path.extname(filePath);
  return {
    ".html": "text/html; charset=utf-8",
    ".css": "text/css; charset=utf-8",
    ".js": "text/javascript; charset=utf-8",
    ".json": "application/json; charset=utf-8",
    ".svg": "image/svg+xml"
  }[ext] || "application/octet-stream";
}
