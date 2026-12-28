const baseUrl = process.env.SMOKE_BASE_URL?.replace(/\/$/, "");
const publicOnly = process.env.SMOKE_PUBLIC === "1";
if (!baseUrl) throw new Error("SMOKE_BASE_URL est requis");
const parsedBaseUrl = new URL(baseUrl);
const loopback = ["127.0.0.1", "localhost", "::1"].includes(parsedBaseUrl.hostname);
if (parsedBaseUrl.protocol !== "https:" && !(parsedBaseUrl.protocol === "http:" && loopback))
  throw new Error("Le smoke distant exige HTTPS ; HTTP est réservé au loopback local");

async function expectOk(response, label) {
  if (!response.ok)
    throw new Error(`${label}: HTTP ${response.status} sur ${response.url}`);
  return response;
}

const page = await expectOk(await fetch(`${baseUrl}/`), "Asset SPA");
const html = await page.text();
if (!html.includes("id=\"root\"")) throw new Error("Asset SPA: racine absente");
const status = await expectOk(await fetch(`${baseUrl}/api/auth/status`), "Statut initial");
const statusBody = await status.json();
if (typeof statusBody.setupRequired !== "boolean") throw new Error("Statut initial: setupRequired absent");

if (publicOnly) {
  console.log(`Smoke public OK : SPA et statut d’authentification. setupRequired=${statusBody.setupRequired}. Aucun compte créé.`);
} else {
  const password = process.env.SMOKE_PASSWORD;
  const mcpSecret = process.env.SMOKE_MCP_SECRET;
  if (!password || !mcpSecret) throw new Error("SMOKE_PASSWORD et SMOKE_MCP_SECRET sont requis hors mode public");
  if (statusBody.setupRequired) throw new Error("Le compte initial n’est pas créé ; le smoke authentifié est impossible");

  const login = await expectOk(await fetch(`${baseUrl}/api/auth/login`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Origin: baseUrl },
    body: JSON.stringify({ password }),
  }), "Login");
  const loginBody = await login.json();
  const cookies = login.headers.getSetCookie().map((cookie) => cookie.split(";")[0]).filter(Boolean);
  if (cookies.length !== 2 || !loginBody.csrfToken) throw new Error("Login: cookies ou CSRF absents");
  const cookie = cookies.join("; ");

  await expectOk(await fetch(`${baseUrl}/api/properties`, { headers: { Cookie: cookie } }), "Lecture API authentifiée");
  const filters = process.env.SMOKE_FILTERS_JSON;
  if (filters) {
    await expectOk(await fetch(`${baseUrl}/api/properties?filters=${encodeURIComponent(filters)}`, { headers: { Cookie: cookie } }), "Filtre métier");
  }

  async function mcp(body) {
    const response = await expectOk(await fetch(`${baseUrl}/mcp`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${mcpSecret}` },
      body: JSON.stringify({ jsonrpc: "2.0", id: crypto.randomUUID(), ...body }),
    }), `MCP ${body.method}`);
    const payload = await response.json();
    if (payload.error) throw new Error(`MCP ${body.method}: erreur JSON-RPC`);
    return payload.result;
  }

  const initialized = await mcp({ method: "initialize", params: { protocolVersion: "2025-03-26", capabilities: {}, clientInfo: { name: "smoke", version: "1" } } });
  if (!initialized.serverInfo?.name) throw new Error("MCP initialize: serverInfo absent");
  const tools = await mcp({ method: "tools/list", params: {} });
  if (!Array.isArray(tools.tools) || !tools.tools.some((tool) => tool.name === "get_agent_documentation")) throw new Error("MCP tools/list: guide absent");
  await mcp({ method: "tools/call", params: { name: "get_agent_documentation", arguments: { topic: "overview" } } });
  await mcp({ method: "tools/call", params: { name: "list_properties", arguments: { candidates_only: true } } });

  await expectOk(await fetch(`${baseUrl}/api/auth/logout`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Origin: baseUrl, Cookie: cookie, "X-CSRF-Token": loginBody.csrfToken },
    body: "{}",
  }), "Logout");
  console.log("Smoke OK : SPA, session, CSRF, API, filtre optionnel, initialize MCP, outils, guide et lecture. Aucun contenu métier journalisé.");
}
