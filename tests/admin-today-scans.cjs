// Run: node --experimental-strip-types tests/admin-today-scans.cjs
const assert = require("node:assert/strict");
const { registerHooks } = require("node:module");
const { resolve } = require("node:path");
const { pathToFileURL } = require("node:url");
registerHooks({ resolve(specifier, context, next) {
	if (specifier === "next/server") return next("next/server.js", context);
	if (specifier === "@/lib/session") return { url: "data:text/javascript," + encodeURIComponent("export const getAppSession = async () => globalThis.testSession; export const clickUpToken = async () => 'test';"), shortCircuit: true };
	if (specifier === "@/lib/projects") return { url: "data:text/javascript," + encodeURIComponent("export const getPanelProject = async (_, id) => ({ name: 'Project ' + id });"), shortCircuit: true };
	return next(specifier.startsWith("@/") ? pathToFileURL(resolve(__dirname, "../src", `${specifier.slice(2)}.ts`)).href : specifier, context);
} });
process.env.TURSO_DATABASE_URL = "file::memory:";
process.env.TURSO_AUTH_TOKEN = "local-test-only";
const { db } = require("../src/lib/db.ts");
const { GET } = require("../src/app/api/admin/users/today-scans/route.ts");
(async () => {
	await db.execute('CREATE TABLE "user" (id TEXT PRIMARY KEY, role TEXT, allowed_status TEXT, active INTEGER)');
	await db.execute('CREATE TABLE account ("userId" TEXT, "accountId" TEXT, "providerId" TEXT)');
	await db.execute("INSERT INTO user VALUES ('admin', 'SUPER_ADMIN', NULL, 1), ('member', 'MEMBER', 'BARANG_DITERIMA', 1)");
	await db.execute("INSERT INTO account VALUES ('admin', 'admin', 'clickup'), ('member', 'member', 'clickup')");
	await db.execute("CREATE TABLE ppic_scan_history (id INTEGER PRIMARY KEY, clickup_user_id TEXT, status TEXT, scanned_at TEXT, project_task_id TEXT)");
	Date.now = () => Date.parse("2026-10-23T10:00:00+07:00");
	await db.execute("INSERT INTO ppic_scan_history VALUES (1, 'member', 'BARANG_DITERIMA', '2026-10-22 16:59:59', 'old'), (2, 'member', 'BARANG_DITERIMA', '2026-10-22 17:00:00', 'first'), (3, 'member', 'legacy', '2026-10-23 02:00:00', 'latest'), (4, 'member', 'SEDANG_DIPACKING', '2026-10-23 04:00:00', 'future'), (5, 'another', 'BARANG_DITERIMA', '2026-10-23 02:30:00', 'other')");
	const request = () => new Request("http://localhost/api/admin/users/today-scans?user_id=member");
	globalThis.testSession = null;
	assert.equal((await GET(request())).status, 401);
	globalThis.testSession = { user_id: "member" };
	assert.equal((await GET(request())).status, 403);
	globalThis.testSession = { user_id: "admin" };
	const response = await GET(request());
	assert.equal(response.status, 200);
	const data = await response.json();
	assert.equal(data.total, 2);
	assert.deepEqual(data.statuses, [{ status: "BARANG_DITERIMA", count: 1 }, { status: "OTHER", count: 1 }]);
	assert.deepEqual(data.latest, { scannedAt: "2026-10-23 02:00:00", projectName: "Project latest" });
	console.log("admin today scans passed");
})().catch((error) => { console.error(error); process.exitCode = 1; });
