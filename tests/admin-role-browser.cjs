// Run after npm run build: node tests/admin-role-browser.cjs
const assert = require("node:assert/strict");
const { mkdtempSync, readFileSync } = require("node:fs");
const { tmpdir } = require("node:os");
const { join } = require("node:path");
const { createHmac } = require("node:crypto");
const { spawn } = require("node:child_process");
const { createClient } = require("@libsql/client");
const { chromium, expect } = require("@playwright/test");

(async () => {
	const directory = mkdtempSync(join(tmpdir(), "trackerprod-admin-browser-"));
	const databaseUrl = `file:${join(directory, "roles.db").replaceAll("\\", "/")}`;
	const db = createClient({ url: databaseUrl });
	const secret = "local-role-browser-secret-at-least-32-characters", base = "http://127.0.0.1:3358";
	const statements = (path) => readFileSync(path, "utf8").split("--> statement-breakpoint").map((sql) => sql.trim()).filter(Boolean);
	await db.batch(statements("drizzle/0004_mean_carlie_cooper.sql"), "write");
	await db.batch(statements("drizzle/0006_absurd_redwing.sql").slice(0, 6), "write");
	const now = Date.now();
	await db.execute({
		sql: 'INSERT INTO "user" (id,name,email,"emailVerified",role,allowed_status,active,can_import_lby,"createdAt","updatedAt") VALUES (?,?,?,?,?,?,?,?,?,?)',
		args: ["test-user", "Test User", "test-user@example.test", 0, "ADMIN", '["BARANG_DITERIMA"]', 1, 0, now, now],
	});
	await db.execute({
		sql: 'INSERT INTO account (id,"accountId","providerId","userId","accessToken","createdAt","updatedAt") VALUES (?,?,?,?,?,?,?)',
		args: ["test-account", "test-user", "clickup", "test-user", "local-only", now, now],
	});
	const sessionToken = "local-role-browser-session";
	await db.execute({
		sql: 'INSERT INTO session (id,token,"userId","expiresAt","createdAt","updatedAt") VALUES (?,?,?,?,?,?)',
		args: ["test-session", sessionToken, "test-user", now + 60 * 60 * 1000, now, now],
	});
	const server = spawn(process.execPath, ["node_modules/next/dist/bin/next", "start", "-p", "3358"], {
		windowsHide: true, stdio: ["ignore", "pipe", "pipe"],
		env: { ...process.env, TURSO_DATABASE_URL: databaseUrl, TURSO_AUTH_TOKEN: "local-only", CLICKUP_CLIENT_SECRET: secret, BETTER_AUTH_SECRET: secret, BETTER_AUTH_URL: base, ABLY_API_KEY: "" },
	});
	let logs = "", browser;
	server.stdout.on("data", (chunk) => { logs += chunk; });
	server.stderr.on("data", (chunk) => { logs += chunk; });
	try {
		for (let attempt = 0; ; attempt++) {
			try { if ((await fetch(`${base}/login`)).ok) break; } catch {}
			if (attempt > 60 || server.exitCode !== null) throw new Error(logs);
			await new Promise((resolve) => setTimeout(resolve, 250));
		}
		browser = await chromium.launch();
		for (const role of ["ADMIN", "SUPER_ADMIN", "MEMBER"]) {
			await db.execute({ sql: 'UPDATE "user" SET role=? WHERE id=?', args: [role, "test-user"] });
			await db.execute({ sql: 'UPDATE "user" SET can_import_lby=0 WHERE id=?', args: ["test-user"] });
			const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
			const writes = [];
			let importer = false;
			let superImporter = false;
			await context.route("**/*", (route) => {
				const url = new URL(route.request().url());
				if (url.origin !== base) return route.abort();
				if (url.pathname === "/api/panel/members" && route.request().method() === "POST") {
					const body = route.request().postDataJSON(); writes.push(body);
					if (typeof body.can_import_lby === "boolean") {
						if (body.user_id === "super") superImporter = body.can_import_lby;
						else importer = body.can_import_lby;
					}
					return route.fulfill({ json: { ok: true } });
				}
				if (url.pathname === "/api/auth/refresh")
					return route.fulfill({ json: { ok: true, path: "/admin" } });
				if (url.pathname === "/api/panel/members") return route.fulfill({ json: {
					members: [{ id: "member", name: "Member Example" }, { id: "owner", name: "Highest Role" }, { id: "super", name: "Super Admin Example" }],
					roles: { member: "MEMBER", owner: "ADMIN", super: "SUPER_ADMIN" }, permissions: { member: ["BARANG_DITERIMA"], owner: null, super: null },
					lbyImporters: { member: importer, super: superImporter },
				} });
				if (url.pathname.startsWith("/api/")) return route.fulfill({ status: 401, json: {} });
				return route.continue();
			});
			const signature = createHmac("sha256", secret).update(sessionToken).digest("base64");
			await context.addCookies([
				{ name: "better-auth.session_token", value: encodeURIComponent(`${sessionToken}.${signature}`), url: base },
			]);
			const page = await context.newPage();
			const errors = [];
			page.on("pageerror", (error) => errors.push(error.message));
			await page.goto(`${base}/admin/users`);
			if (role === "MEMBER") {
				await expect(page).toHaveURL(`${base}/unauthorized`);
				await db.execute({ sql: 'UPDATE "user" SET can_import_lby=1 WHERE id=?', args: ["test-user"] });
				await page.goto(`${base}/admin/import-3d`);
				await expect(page).toHaveURL(`${base}/unauthorized`);
				await page.goto(`${base}/drafter`);
				await expect(page.getByRole("heading", { name: "Model LBY 3D Ver2", exact: true })).toBeVisible();
				assert.deepEqual(await page.getByRole("navigation").getByRole("link").allTextContents(), ["Models", "Cari", "Profile"]);
			} else {
				await expect(page.getByRole("heading", { name: "Pengguna & aktivitas" })).toBeVisible();
				await expect(page.getByRole("navigation").getByRole("link")).toHaveCount(5);
				if (role === "ADMIN") {
					const profileLink = page.getByRole("navigation").getByRole("link", { name: "Profile", exact: true });
					const settingsLink = page.getByRole("navigation").getByRole("link", { name: "Settings", exact: true });
					const pending = profileLink.locator("[data-navigation-pending]");
					const isHighlighted = (link) => link.evaluate((element) => element.classList.contains("bg-primary-foreground/10"));
					// Prefetched: the loading page opens at once. Prefetch still running (slow network): the link shows a spinner instead.
					for (const prefetched of [true, false]) {
						let releaseProfile;
						const profileGate = new Promise((resolve) => { releaseProfile = resolve; });
						const holdProfile = async (route) => {
							if (prefetched && route.request().headers()["next-router-prefetch"]) return route.continue();
							await profileGate;
							await route.continue();
						};
						await page.route("**/admin/profile*", holdProfile);
						await page.goto(`${base}/admin/settings`, { waitUntil: prefetched ? "networkidle" : "load" });
						const navigation = profileLink.click();
						if (prefetched) {
							await expect(page.getByText("Memuat…").first()).toBeVisible();
							await expect(profileLink).toHaveAttribute("aria-current", "page");
							await expect(pending).toHaveCount(0);
						} else {
							await expect(pending).toBeVisible();
							await expect(profileLink).not.toHaveAttribute("aria-current", "page");
							await expect(settingsLink).toHaveAttribute("aria-current", "page");
							assert(await isHighlighted(settingsLink), "current page stays highlighted while pending");
							assert(!await isHighlighted(profileLink), "pending destination must not look active");
						}
						releaseProfile();
						await navigation;
						await expect(page).toHaveURL(`${base}/admin/profile`);
						await expect(page.getByText("test-user@example.test", { exact: true })).toBeVisible();
						await expect(pending).toHaveCount(0);
						await page.unroute("**/admin/profile*", holdProfile);
					}
					await page.goto(`${base}/admin/users`);
				}
				await page.getByRole("link", { name: "Lihat detail Highest Role", exact: true }).click();
				await page.getByRole("tab", { name: "Akses", exact: true }).click();
				const adminRole = page.getByRole("button", { name: "Admin", exact: true });
				if (role === "SUPER_ADMIN") {
					await expect(adminRole).toBeDisabled();
					await expect(page.getByText("Hanya Admin yang dapat mengubah akses Admin.")).toBeVisible();
				} else {
					await expect(adminRole).toBeEnabled();
				}
				await page.goto(`${base}/admin/users`);
				await page.getByRole("link", { name: "Lihat detail Member Example", exact: true }).click();
				await page.getByRole("tab", { name: "Akses", exact: true }).click();
				await expect(page.getByRole("button", { name: "Admin", exact: true })).toHaveCount(role === "ADMIN" ? 1 : 0);
				await expect(page.getByRole("button", { name: "Super Admin", exact: true })).toBeVisible();
				await page.getByRole("checkbox", { name: /Drafter/ }).click();
				await page.getByRole("button", { name: "Simpan", exact: true }).click();
				assert.deepEqual(writes, [{ user_id: "member", can_import_lby: true }], "changing LBY access must not resave unrelated status permissions");
				await page.reload();
				await page.getByRole("tab", { name: "Akses", exact: true }).click();
				await expect(page.getByRole("checkbox", { name: /Drafter/ })).toBeChecked();
				await page.goto(`${base}/admin/users`);
				await page.getByRole("link", { name: "Lihat detail Super Admin Example", exact: true }).click();
				await page.getByRole("tab", { name: "Akses", exact: true }).click();
				await expect(page.getByRole("checkbox", { name: /Drafter/ })).toBeEnabled();
				await page.getByRole("checkbox", { name: /Drafter/ }).click();
				await page.getByRole("button", { name: "Simpan", exact: true }).click();
				assert.deepEqual(writes.at(-1), { user_id: "super", can_import_lby: true }, "granting LBY to SUPER_ADMIN does not rewrite its role or scan access");
				await db.execute({ sql: 'UPDATE "user" SET can_import_lby=1 WHERE id=?', args: ["test-user"] });
				await page.goto(`${base}/admin/profile`);
				await expect(page.getByRole("heading", { name: "Profil", exact: true })).toBeVisible();
				await page.goto(`${base}/admin/import-3d`);
				await expect(page).toHaveURL(`${base}/admin/import-3d`);
				await expect(page.getByRole("heading", { name: "Model LBY 3D Ver2", exact: true })).toBeVisible();
				await expect(page.locator("header").getByText("Admin", { exact: true })).toBeVisible();
				assert.deepEqual(await page.getByRole("navigation").getByRole("link").allTextContents(), ["Home", "Projects", "Scan", "Settings", "Profile"]);
				if (role === "SUPER_ADMIN") {
					await db.execute({ sql: 'UPDATE "user" SET can_import_lby=0 WHERE id=?', args: ["test-user"] });
					await page.reload();
					await expect(page).toHaveURL(`${base}/unauthorized`);
				}
			}
			assert.deepEqual(errors, []);
			await context.close();
		}
		console.log("PASS: ADMIN and SUPER_ADMIN navigation/settings access, highest-role editor protection, MEMBER denial and zero hydration errors (local DB, no external requests).");
	} finally {
		await browser?.close();
		server.kill();
		db.close();
	}
})().catch((error) => { console.error(error); process.exitCode = 1; });
