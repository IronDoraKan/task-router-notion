const form = document.querySelector("#taskForm");
const formMessage = document.querySelector("#formMessage");
const connectionState = document.querySelector("#connectionState");
const taskRows = document.querySelector("#taskRows");
const emptyState = document.querySelector("#emptyState");
const databaseLabel = document.querySelector("#databaseLabel");
const resetButton = document.querySelector("#resetButton");
const refreshButton = document.querySelector("#refreshButton");

const state = {
  config: null,
  tasks: []
};

init();

async function init() {
  setDefaultDate();
  await loadConfig();
  await loadTasks();
  form.addEventListener("submit", handleSubmit);
  resetButton.addEventListener("click", () => {
    form.reset();
    setDefaultDate();
    setMessage("");
  });
  refreshButton.addEventListener("click", loadTasks);
}

async function loadConfig() {
  const response = await fetch("/api/config");
  state.config = await response.json();

  fillSelect(form.elements.assignee, state.config.lists.assignees);
  fillSelect(form.elements.priority, state.config.lists.priorities, "Normal");
  fillSelect(form.elements.project, state.config.lists.projects);

  connectionState.classList.toggle("ready", state.config.connected);
  connectionState.classList.toggle("missing", !state.config.connected);
  connectionState.querySelector("span:last-child").textContent = state.config.connected
    ? "Notion API 已設定"
    : "尚未設定 Notion API";
  databaseLabel.textContent = state.config.connected
    ? `Database ${state.config.databaseId}`
    : "請先完成 .env 設定";
}

async function loadTasks() {
  const response = await fetch("/api/tasks");
  const data = await response.json();
  state.tasks = data.tasks || [];
  renderTasks();
}

async function handleSubmit(event) {
  event.preventDefault();
  const submitButton = form.querySelector("button[type='submit']");
  submitButton.disabled = true;
  setMessage("正在送到 Notion...");

  const payload = Object.fromEntries(new FormData(form).entries());

  try {
    const response = await fetch("/api/tasks", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload)
    });
    const data = await response.json();

    if (!response.ok) {
      throw new Error(data.error || "送出失敗。");
    }

    state.tasks.unshift(data.task);
    state.tasks = state.tasks.slice(0, 25);
    renderTasks();
    form.reset();
    setDefaultDate();
    setMessage("已建立 Notion 任務。", "success");
  } catch (error) {
    setMessage(error.message, "error");
  } finally {
    submitButton.disabled = false;
  }
}

function renderTasks() {
  taskRows.innerHTML = "";
  emptyState.classList.toggle("hidden", state.tasks.length > 0);

  for (const task of state.tasks) {
    const row = document.createElement("tr");
    row.innerHTML = `
      <td>${escapeHtml(task.url ? `<a href="${task.url}" target="_blank" rel="noreferrer">${task.title}</a>` : task.title)}</td>
      <td>${escapeHtml(task.assignee)}</td>
      <td>${escapeHtml(task.dueDate)}</td>
      <td><span class="priority-pill">${escapeHtml(task.priority)}</span></td>
      <td><span class="status-pill">${escapeHtml(task.status || "Synced")}</span></td>
    `;

    const firstCell = row.querySelector("td");
    if (task.url) {
      firstCell.innerHTML = "";
      const link = document.createElement("a");
      link.href = task.url;
      link.target = "_blank";
      link.rel = "noreferrer";
      link.textContent = task.title;
      firstCell.append(link);
    }

    taskRows.append(row);
  }
}

function fillSelect(select, values, preferred) {
  select.innerHTML = "";
  for (const value of values) {
    const option = document.createElement("option");
    option.value = value;
    option.textContent = value;
    if (preferred && value.toLowerCase() === preferred.toLowerCase()) option.selected = true;
    select.append(option);
  }
}

function setDefaultDate() {
  const date = new Date();
  date.setDate(date.getDate() + 3);
  form.elements.dueDate.value = date.toISOString().slice(0, 10);
}

function setMessage(text, type = "") {
  formMessage.textContent = text;
  formMessage.className = `message ${type}`.trim();
}

function escapeHtml(value) {
  return String(value ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#039;");
}
