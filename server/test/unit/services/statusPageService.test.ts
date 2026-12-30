import { describe, expect, it, jest } from "@jest/globals";
import { StatusPageService } from "../../../src/domain/status-pages/status-page.service.ts";
import type { IStatusPagesRepository } from "../../../src/domain/status-pages/status-page-repository.interface.ts";
import type { ISettingsService } from "../../../src/domain/app-settings/app-settings.service.ts";
import type { IMonitorsRepository } from "../../../src/domain/monitors/monitor.repository.interface.ts";
import type { IChecksRepository } from "../../../src/domain/checks/check.repository.interface.ts";
import type { IIncidentsRepository } from "../../../src/domain/incidents/incident.repository.interface.ts";
import type { IUsersRepository } from "../../../src/domain/users/user.repository.interface.ts";
import type { CheckSnapshot } from "../../../src/domain/checks/check.type.ts";
import type { Monitor } from "../../../src/domain/monitors/monitor.type.ts";
import type { StatusPage } from "../../../src/domain/status-pages/status-page.type.ts";
import { DEFAULT_STATUS_PAGE_THEME, DEFAULT_STATUS_PAGE_THEME_MODE } from "../../../src/domain/status-pages/status-page.type.ts";

// ── Helpers ──────────────────────────────────────────────────────────────────

const makeStatusPage = (overrides?: Partial<StatusPage>): StatusPage =>
	({
		id: "sp-1",
		teamId: "team-1",
		userId: "user-1",
		url: "my-status-page",
		companyName: "Test Co",
		timezone: "UTC",
		monitors: ["mon-1"],
		visibility: "public",
		allowedUserIds: [],
		theme: "modern",
		themeMode: "dark",
		createdAt: "2026-01-01T00:00:00Z",
		updatedAt: "2026-01-01T00:00:00Z",
		...overrides,
	}) as StatusPage;

const createRepo = () =>
	({
		create: jest.fn().mockResolvedValue(makeStatusPage()),
		findByUrl: jest.fn().mockResolvedValue(makeStatusPage()),
		findByCustomDomain: jest.fn().mockResolvedValue(makeStatusPage()),
		findByTeamId: jest.fn().mockResolvedValue([makeStatusPage()]),
		updateById: jest.fn().mockResolvedValue(makeStatusPage()),
		deleteById: jest.fn().mockResolvedValue(makeStatusPage()),
		removeMonitorFromStatusPages: jest.fn().mockResolvedValue(1),
	}) as unknown as jest.Mocked<IStatusPagesRepository>;

const makeMonitor = (overrides?: Partial<Monitor>): Monitor =>
	({
		id: "mon-1",
		name: "API Health",
		type: "http",
		status: "up",
		url: "http://internal.example.com/health",
		port: 8080,
		uptimePercentage: 99.9,
		recentChecks: [],
		secret: "super-secret-bearer-token",
		userId: "user-1",
		teamId: "team-1",
		notifications: ["notif-1"],
		jsonPath: "$.status",
		expectedValue: "ok",
		matchMethod: "equal",
		useAdvancedMatching: true,
		customUpCodes: ["200"],
		dnsServer: "10.0.0.53",
		dnsRecordType: "A",
		ignoreTlsErrors: false,
		cpuAlertThreshold: 90,
		memoryAlertThreshold: 90,
		diskAlertThreshold: 90,
		tempAlertThreshold: 90,
		selectedDisks: ["sda"],
		...overrides,
	}) as Monitor;

const createSettingsService = (themesEnabled: boolean, clientHost = "http://localhost:5173", showURL = false) =>
	({
		areStatusPageThemesEnabled: jest.fn().mockReturnValue(themesEnabled),
		getSettings: jest.fn().mockReturnValue({ clientHost }),
		getDBSettings: jest.fn().mockResolvedValue({ showURL, checkTTL: 30 }),
	}) as unknown as jest.Mocked<ISettingsService>;

const createMonitorsRepo = () =>
	({
		findByIds: jest.fn().mockResolvedValue([makeMonitor()]),
		countByIdsAndTeamId: jest.fn<IMonitorsRepository["countByIdsAndTeamId"]>().mockResolvedValue(1),
	}) as unknown as jest.Mocked<IMonitorsRepository>;

const createChecksRepo = () =>
	({
		getDailyStatusBuckets: jest.fn().mockResolvedValue([]),
	}) as unknown as jest.Mocked<IChecksRepository>;

const createIncidentsRepo = () =>
	({
		findByMonitorIdAndDate: jest.fn().mockResolvedValue([]),
	}) as unknown as jest.Mocked<IIncidentsRepository>;

const createUsersRepo = () =>
	({
		findIdsInTeam: jest.fn<IUsersRepository["findIdsInTeam"]>().mockImplementation(async (ids) => ids),
	}) as unknown as jest.Mocked<IUsersRepository>;

const createService = (themesEnabled = true, clientHost = "http://localhost:5173", showURL = false) => {
	const repo = createRepo();
	const settingsService = createSettingsService(themesEnabled, clientHost, showURL);
	const monitorsRepo = createMonitorsRepo();
	const checksRepo = createChecksRepo();
	const incidentsRepo = createIncidentsRepo();
	const usersRepo = createUsersRepo();
	const service = new StatusPageService(repo, settingsService, monitorsRepo, checksRepo, incidentsRepo, usersRepo);
	return { service, repo, settingsService, monitorsRepo, checksRepo, incidentsRepo, usersRepo };
};

// ── Tests ────────────────────────────────────────────────────────────────────

describe("StatusPageService", () => {
	describe("createStatusPage", () => {
		it("delegates to repository with all parameters when themes enabled", async () => {
			const { service, repo, monitorsRepo } = createService(true);
			const data = { companyName: "New Co", monitors: ["mon-1"], subMonitors: ["mon-1"] };
			const file = { originalname: "logo.png" } as Express.Multer.File;

			const result = await service.createStatusPage("user-1", "team-1", file, data);

			expect(monitorsRepo.countByIdsAndTeamId).toHaveBeenCalledWith(["mon-1"], "team-1");
			expect(repo.create).toHaveBeenCalledWith("user-1", "team-1", file, { ...data, visibility: "team", allowedUserIds: [] });
			expect(result).toEqual(makeStatusPage());
		});

		it("defaults a new page to team visibility and clears allowed users", async () => {
			const { service, repo } = createService(true);

			await service.createStatusPage("user-1", "team-1", undefined, { allowedUserIds: ["user-2"] });

			expect(repo.create).toHaveBeenCalledWith("user-1", "team-1", undefined, { visibility: "team", allowedUserIds: [] });
		});

		it("creates a users-restricted page with deduplicated same-team users", async () => {
			const { service, repo, usersRepo } = createService(true);

			await service.createStatusPage("user-1", "team-1", undefined, {
				visibility: "users",
				allowedUserIds: ["user-2", "user-2", "user-3"],
			});

			expect(usersRepo.findIdsInTeam).toHaveBeenCalledWith(["user-2", "user-3"], "team-1");
			expect(repo.create).toHaveBeenCalledWith("user-1", "team-1", undefined, {
				visibility: "users",
				allowedUserIds: ["user-2", "user-3"],
			});
		});

		it("rejects a users-restricted page without allowed users", async () => {
			const { service, repo, usersRepo } = createService(true);

			await expect(service.createStatusPage("user-1", "team-1", undefined, { visibility: "users", allowedUserIds: [] })).rejects.toMatchObject({
				status: 400,
			});
			expect(usersRepo.findIdsInTeam).not.toHaveBeenCalled();
			expect(repo.create).not.toHaveBeenCalled();
		});

		it("rejects allowed users that are not on the owning team", async () => {
			const { service, repo, usersRepo } = createService(true);
			usersRepo.findIdsInTeam.mockResolvedValue(["user-2"]);

			await expect(
				service.createStatusPage("user-1", "team-1", undefined, { visibility: "users", allowedUserIds: ["user-2", "user-3"] })
			).rejects.toMatchObject({ status: 400 });
			expect(repo.create).not.toHaveBeenCalled();
		});

		it("passes undefined image when not provided", async () => {
			const { service, repo } = createService(true);

			await service.createStatusPage("user-1", "team-1", undefined, {});

			expect(repo.create).toHaveBeenCalledWith("user-1", "team-1", undefined, { visibility: "team", allowedUserIds: [] });
		});

		it("rejects a monitor selection that the team cannot fully resolve", async () => {
			const { service, repo } = createService();
			const data = { monitors: ["mon-1", "unavailable"] };

			await expect(service.createStatusPage("user-1", "team-1", undefined, data)).rejects.toMatchObject({ status: 404 });
			expect(repo.create).not.toHaveBeenCalled();
		});

		it("strips theme fields from input and applies defaults to result when themes disabled", async () => {
			const { service, repo } = createService(false);
			const data = { companyName: "New Co", theme: "bold" as const, themeMode: "light" as const };

			const result = await service.createStatusPage("user-1", "team-1", undefined, data);

			expect(repo.create).toHaveBeenCalledWith("user-1", "team-1", undefined, { companyName: "New Co", visibility: "team", allowedUserIds: [] });
			expect(result.theme).toBe(DEFAULT_STATUS_PAGE_THEME);
			expect(result.themeMode).toBe(DEFAULT_STATUS_PAGE_THEME_MODE);
		});
	});

	describe("getStatusPageByUrl", () => {
		it("delegates to repository", async () => {
			const { service, repo } = createService(true);

			const result = await service.getStatusPageByUrl("my-status-page");

			expect(repo.findByUrl).toHaveBeenCalledWith("my-status-page");
			expect(result).toEqual(makeStatusPage());
		});

		it("applies default theme when themes disabled", async () => {
			const { service } = createService(false);

			const result = await service.getStatusPageByUrl("my-status-page");

			expect(result.theme).toBe(DEFAULT_STATUS_PAGE_THEME);
			expect(result.themeMode).toBe(DEFAULT_STATUS_PAGE_THEME_MODE);
		});
	});

	describe("getStatusPageByCustomDomain", () => {
		it("delegates to repository", async () => {
			const { service, repo } = createService(true);

			const result = await service.getStatusPageByCustomDomain("status.example.com");

			expect(repo.findByCustomDomain).toHaveBeenCalledWith("status.example.com");
			expect(result).toEqual(makeStatusPage());
		});
	});

	describe("createStatusPage custom domain validation", () => {
		it("rejects custom domains that match the Checkmate instance host", async () => {
			const { service } = createService(true, "https://checkmate.example.com");

			await expect(
				service.createStatusPage("user-1", "team-1", undefined, {
					customDomain: "checkmate.example.com",
				})
			).rejects.toMatchObject({
				status: 400,
			});
		});

		it("normalizes custom domains before create", async () => {
			const { service, repo } = createService(true);

			await service.createStatusPage("user-1", "team-1", undefined, {
				customDomain: "https://Status.Example.COM",
			});

			expect(repo.create).toHaveBeenCalledWith("user-1", "team-1", undefined, expect.objectContaining({ customDomain: "status.example.com" }));
		});

		it("allows multiple status pages without a custom domain", async () => {
			const { service, repo } = createService(true);

			await service.createStatusPage("user-1", "team-1", undefined, { companyName: "First" });
			await service.createStatusPage("user-1", "team-1", undefined, { companyName: "Second" });

			expect(repo.create).toHaveBeenCalledTimes(2);
		});
	});

	describe("getStatusPagesByTeamId", () => {
		it("delegates to repository", async () => {
			const { service, repo } = createService(true);

			const result = await service.getStatusPagesByTeamId("team-1");

			expect(repo.findByTeamId).toHaveBeenCalledWith("team-1");
			expect(result).toEqual([makeStatusPage()]);
		});

		it("applies default theme to every result when themes disabled", async () => {
			const { service, repo } = createService(false);
			(repo.findByTeamId as jest.Mock).mockResolvedValue([
				makeStatusPage({ id: "sp-1", theme: "bold" }),
				makeStatusPage({ id: "sp-2", theme: "editorial" }),
			]);

			const result = await service.getStatusPagesByTeamId("team-1");

			expect(result).toHaveLength(2);
			for (const sp of result) {
				expect(sp.theme).toBe(DEFAULT_STATUS_PAGE_THEME);
				expect(sp.themeMode).toBe(DEFAULT_STATUS_PAGE_THEME_MODE);
			}
		});
	});

	describe("updateStatusPage", () => {
		it("delegates to repository with all parameters", async () => {
			const { service, repo, monitorsRepo } = createService(true);
			const updated = makeStatusPage({ companyName: "Updated Co" });
			(repo.updateById as jest.Mock).mockResolvedValue(updated);
			const file = { originalname: "new-logo.png" } as Express.Multer.File;

			const data = { companyName: "Updated Co", monitors: ["mon-1"] };
			const result = await service.updateStatusPage("sp-1", "team-1", file, data);

			expect(monitorsRepo.countByIdsAndTeamId).toHaveBeenCalledWith(["mon-1"], "team-1");
			expect(repo.updateById).toHaveBeenCalledWith("sp-1", "team-1", file, data);
			expect(result).toBe(updated);
		});

		it("leaves the saved page untouched when any selected monitor is unavailable to the team", async () => {
			const { service, repo } = createService();
			const data = { monitors: ["mon-1"], subMonitors: ["unavailable"] };

			await expect(service.updateStatusPage("sp-1", "team-1", undefined, data)).rejects.toMatchObject({ status: 404 });
			expect(repo.updateById).not.toHaveBeenCalled();
		});

		it("passes theme and themeMode through to the repository when themes enabled", async () => {
			const { service, repo } = createService(true);
			const patch = { theme: "modern" as const, themeMode: "dark" as const };

			await service.updateStatusPage("sp-1", "team-1", undefined, patch);

			expect(repo.updateById).toHaveBeenCalledWith("sp-1", "team-1", undefined, patch);
		});

		it("preserves the stored visibility and allowed users when visibility is omitted", async () => {
			const { service, repo, usersRepo } = createService(true);
			const patch = { companyName: "Updated Co", allowedUserIds: ["user-2"] };

			await service.updateStatusPage("sp-1", "team-1", undefined, patch);

			expect(usersRepo.findIdsInTeam).not.toHaveBeenCalled();
			expect(repo.updateById).toHaveBeenCalledWith("sp-1", "team-1", undefined, { companyName: "Updated Co" });
		});

		it.each(["team", "public"] as const)("clears allowed users when visibility becomes %s", async (visibility) => {
			const { service, repo, usersRepo } = createService(true);

			await service.updateStatusPage("sp-1", "team-1", undefined, { visibility, allowedUserIds: ["user-2"] });

			expect(usersRepo.findIdsInTeam).not.toHaveBeenCalled();
			expect(repo.updateById).toHaveBeenCalledWith("sp-1", "team-1", undefined, { visibility, allowedUserIds: [] });
		});

		it("validates allowed users when visibility becomes users", async () => {
			const { service, repo, usersRepo } = createService(true);

			await service.updateStatusPage("sp-1", "team-1", undefined, { visibility: "users", allowedUserIds: ["user-2", "user-2"] });

			expect(usersRepo.findIdsInTeam).toHaveBeenCalledWith(["user-2"], "team-1");
			expect(repo.updateById).toHaveBeenCalledWith("sp-1", "team-1", undefined, { visibility: "users", allowedUserIds: ["user-2"] });
		});

		it("rejects stale allowed users when visibility becomes users", async () => {
			const { service, repo, usersRepo } = createService(true);
			usersRepo.findIdsInTeam.mockResolvedValue(["user-2"]);

			await expect(
				service.updateStatusPage("sp-1", "team-1", undefined, { visibility: "users", allowedUserIds: ["user-2", "deleted-user"] })
			).rejects.toMatchObject({ status: 400 });
			expect(repo.updateById).not.toHaveBeenCalled();
		});

		it("rejects setting users visibility without allowed users", async () => {
			const { service, repo } = createService(true);

			await expect(service.updateStatusPage("sp-1", "team-1", undefined, { visibility: "users" })).rejects.toMatchObject({ status: 400 });
			expect(repo.updateById).not.toHaveBeenCalled();
		});

		it("strips theme fields from input and applies defaults to result when themes disabled", async () => {
			const { service, repo } = createService(false);
			const patch = { companyName: "Updated Co", theme: "modern" as const, themeMode: "dark" as const };

			const result = await service.updateStatusPage("sp-1", "team-1", undefined, patch);

			expect(repo.updateById).toHaveBeenCalledWith("sp-1", "team-1", undefined, { companyName: "Updated Co" });
			expect(result.theme).toBe(DEFAULT_STATUS_PAGE_THEME);
			expect(result.themeMode).toBe(DEFAULT_STATUS_PAGE_THEME_MODE);
		});
	});

	describe("getPublicStatusPagePayload", () => {
		const SENSITIVE_FIELDS = [
			"secret",
			"userId",
			"teamId",
			"notifications",
			"jsonPath",
			"expectedValue",
			"matchMethod",
			"useAdvancedMatching",
			"customUpCodes",
			"dnsServer",
			"dnsRecordType",
			"ignoreTlsErrors",
			"cpuAlertThreshold",
			"memoryAlertThreshold",
			"diskAlertThreshold",
			"tempAlertThreshold",
			"selectedDisks",
		] as const;

		const publishedPage = () => makeStatusPage({ visibility: "public" });

		it("never exposes secret or internal fields — even when showURL is ON (regression)", async () => {
			const { service } = createService(true, "http://localhost:5173", true);

			const { monitors } = await service.getPublicStatusPagePayload(publishedPage());

			expect(monitors).toHaveLength(1);
			for (const field of SENSITIVE_FIELDS) {
				expect(monitors[0]).not.toHaveProperty(field);
			}
		});

		it("withholds the same fields when showURL is OFF", async () => {
			const { service } = createService(true, "http://localhost:5173", false);

			const { monitors } = await service.getPublicStatusPagePayload(publishedPage());

			for (const field of SENSITIVE_FIELDS) {
				expect(monitors[0]).not.toHaveProperty(field);
			}
		});

		it("includes url/port only when showURL is ON", async () => {
			const withShowURL = createService(true, "http://localhost:5173", true);
			const withoutShowURL = createService(true, "http://localhost:5173", false);

			const shown = await withShowURL.service.getPublicStatusPagePayload(publishedPage());
			const hidden = await withoutShowURL.service.getPublicStatusPagePayload(publishedPage());

			expect(shown.monitors[0]).toHaveProperty("url", "http://internal.example.com/health");
			expect(shown.monitors[0]).toHaveProperty("port", 8080);
			expect(shown.monitors[0]).not.toHaveProperty("secret");
			expect(hidden.monitors[0]).not.toHaveProperty("url");
			expect(hidden.monitors[0]).not.toHaveProperty("port");
		});

		it("keeps the display fields the public themes consume", async () => {
			const { service } = createService();

			const { monitors } = await service.getPublicStatusPagePayload(publishedPage());

			expect(monitors[0]).toMatchObject({
				id: "mon-1",
				name: "API Health",
				type: "http",
				status: "up",
				uptimePercentage: 99.9,
				recentChecks: [],
			});
			expect(monitors[0]).not.toHaveProperty("checks");
		});

		it("orders monitors to match the status page's monitor list", async () => {
			const { service, monitorsRepo } = createService();
			(monitorsRepo.findByIds as jest.Mock).mockResolvedValue([makeMonitor({ id: "mon-1" }), makeMonitor({ id: "mon-2" })]);
			const page = makeStatusPage({ visibility: "public", monitors: ["mon-2", "mon-1"] });

			const { monitors } = await service.getPublicStatusPagePayload(page);

			expect(monitors.map((monitor) => monitor.id)).toEqual(["mon-2", "mon-1"]);
		});

		it.each(["latest", "30d"] as const)("limits %s page references to monitors returned for the page's team", async (range) => {
			const { service, monitorsRepo, checksRepo } = createService();
			monitorsRepo.findByIds.mockResolvedValue([makeMonitor({ id: "secondary" }), makeMonitor({ id: "primary" })]);
			const page = makeStatusPage({
				monitors: ["primary", "retired"],
				subMonitors: ["secondary", "retired"],
				originalMonitors: ["retired", "primary"],
			});

			const payload = await service.getPublicStatusPagePayload(page, range);

			expect(monitorsRepo.findByIds).toHaveBeenCalledWith(["primary", "retired", "secondary"], expect.objectContaining({ teamId: page.teamId }));
			expect(payload.statusPage).toMatchObject({ monitors: ["primary"], subMonitors: ["secondary"], originalMonitors: ["primary"] });
			expect(payload.monitors.map((monitor) => monitor.id)).toEqual(["primary"]);
			if (range === "30d") {
				expect(checksRepo.getDailyStatusBuckets).toHaveBeenCalledWith(["primary"], 30, "UTC");
			}
		});

		it("serves a published page to an anonymous requester", async () => {
			const { service } = createService();

			await expect(service.getPublicStatusPagePayload(publishedPage())).resolves.toMatchObject({
				statusPage: expect.objectContaining({ id: "sp-1" }),
			});
		});

		it("never includes allowedUserIds in the public payload", async () => {
			const { service } = createService();
			const page = makeStatusPage({ visibility: "users", allowedUserIds: ["user-2"] });

			const payload = await service.getPublicStatusPagePayload(page);

			expect(payload.statusPage).not.toHaveProperty("allowedUserIds");
		});

		describe("range", () => {
			it("includes the page timezone but omits other range-mode fields and never queries buckets for the default (latest) range", async () => {
				const { service, checksRepo, monitorsRepo } = createService();

				const implicitLatest = await service.getPublicStatusPagePayload(publishedPage());
				const explicitLatest = await service.getPublicStatusPagePayload(publishedPage(), "latest");

				for (const payload of [implicitLatest, explicitLatest]) {
					expect(payload).not.toHaveProperty("range");
					expect(payload.bucketTimezone).toBe("UTC");
					expect(payload).not.toHaveProperty("checkTTLDays");
					expect(payload.monitors[0]).not.toHaveProperty("dailyChecks");
				}
				expect(checksRepo.getDailyStatusBuckets).not.toHaveBeenCalled();
				expect(monitorsRepo.findByIds).toHaveBeenCalledWith(["mon-1"], { teamId: "team-1", recentChecks: "all" });
			});

			it("returns the page's configured timezone for the latest range so tooltips are not rendered in UTC", async () => {
				const { service } = createService();
				const page = makeStatusPage({ visibility: "public", timezone: "Asia/Shanghai" });

				const payload = await service.getPublicStatusPagePayload(page, "latest");

				expect(payload.bucketTimezone).toBe("Asia/Shanghai");
			});

			it("attaches dailyChecks, passes the repo-trimmed recentChecks through, and echoes range metadata for a day range", async () => {
				const { service, checksRepo, monitorsRepo } = createService();
				const bucket = { monitorId: "mon-1", date: "2026-08-01", totalChecks: 10, upChecks: 9, downChecks: 1, avgResponseTime: 120 };
				const hardwareSnapshot = { id: "chk-1" } as CheckSnapshot;
				(checksRepo.getDailyStatusBuckets as jest.Mock).mockResolvedValue([bucket]);
				(monitorsRepo.findByIds as jest.Mock).mockResolvedValue([
					makeMonitor({ id: "mon-1", type: "hardware", recentChecks: [hardwareSnapshot] }),
					makeMonitor({ id: "mon-2", recentChecks: [] }),
				]);
				const page = makeStatusPage({ visibility: "public", timezone: "America/Toronto", monitors: ["mon-1", "mon-2"] });

				const payload = await service.getPublicStatusPagePayload(page, "30d");

				expect(checksRepo.getDailyStatusBuckets).toHaveBeenCalledWith(["mon-1", "mon-2"], 30, "America/Toronto");
				expect(monitorsRepo.findByIds).toHaveBeenCalledWith(["mon-1", "mon-2"], { teamId: "team-1", recentChecks: "latestHardware" });
				expect(payload).toMatchObject({ range: "30d", bucketTimezone: "America/Toronto", checkTTLDays: 30 });
				expect(payload.monitors[0].recentChecks).toEqual([hardwareSnapshot]);
				expect(payload.monitors[0].dailyChecks).toEqual([bucket]);
				expect(payload.monitors[1].recentChecks).toEqual([]);
				expect(payload.monitors[1].dailyChecks).toEqual([]);
				for (const field of SENSITIVE_FIELDS) {
					expect(payload.monitors[0]).not.toHaveProperty(field);
				}
			});

			it("buckets in the page timezone and defaults dailyChecks to empty", async () => {
				const { service, checksRepo } = createService();

				const payload = await service.getPublicStatusPagePayload(publishedPage(), "60d");

				expect(checksRepo.getDailyStatusBuckets).toHaveBeenCalledWith(["mon-1"], 60, "UTC");
				expect(payload.bucketTimezone).toBe("UTC");
				expect(payload.monitors[0].dailyChecks).toEqual([]);
			});
		});
	});

	describe("getPublicStatusPageByUrl", () => {
		const requester = (overrides: Record<string, unknown> = {}) => ({
			id: "user-1",
			teamId: "team-A",
			role: ["user"],
			...overrides,
		});

		it("serves a public page to an anonymous requester", async () => {
			const { service, repo } = createService();
			(repo.findByUrl as jest.Mock).mockResolvedValue(makeStatusPage({ visibility: "public", teamId: "team-A" }));

			const { monitors } = await service.getPublicStatusPageByUrl("my-status-page", undefined, "latest");

			expect(monitors).toHaveLength(1);
		});

		it("requires authentication for a team page (401), and rejects another team (403)", async () => {
			const { service, repo } = createService();
			(repo.findByUrl as jest.Mock).mockResolvedValue(makeStatusPage({ visibility: "team", teamId: "team-A" }));

			await expect(service.getPublicStatusPageByUrl("my-status-page", undefined, "latest")).rejects.toMatchObject({ status: 401 });
			await expect(service.getPublicStatusPageByUrl("my-status-page", requester({ teamId: "team-B" }), "latest")).rejects.toMatchObject({
				status: 403,
			});
		});

		it("serves a team page to its own team", async () => {
			const { service, repo } = createService();
			(repo.findByUrl as jest.Mock).mockResolvedValue(makeStatusPage({ visibility: "team", teamId: "team-A" }));

			const { monitors } = await service.getPublicStatusPageByUrl("my-status-page", requester(), "latest");

			expect(monitors).toHaveLength(1);
		});

		it("serves a users page to a same-team allowed user and rejects other same-team users", async () => {
			const { service, repo } = createService();
			(repo.findByUrl as jest.Mock).mockResolvedValue(makeStatusPage({ visibility: "users", teamId: "team-A", allowedUserIds: ["user-2"] }));

			await expect(service.getPublicStatusPageByUrl("my-status-page", requester({ id: "user-2" }), "latest")).resolves.toMatchObject({
				statusPage: expect.objectContaining({ id: "sp-1" }),
			});
			await expect(service.getPublicStatusPageByUrl("my-status-page", requester({ id: "user-1" }), "latest")).rejects.toMatchObject({
				status: 403,
			});
		});

		it("rejects a users page for an allowed user on another team", async () => {
			const { service, repo } = createService();
			(repo.findByUrl as jest.Mock).mockResolvedValue(makeStatusPage({ visibility: "users", teamId: "team-A", allowedUserIds: ["user-2"] }));

			await expect(service.getPublicStatusPageByUrl("my-status-page", requester({ id: "user-2", teamId: "team-B" }), "latest")).rejects.toMatchObject(
				{
					status: 403,
				}
			);
		});

		it("serves a users page when the stored allow list also contains a deleted user", async () => {
			const { service, repo } = createService();
			(repo.findByUrl as jest.Mock).mockResolvedValue(
				makeStatusPage({ visibility: "users", teamId: "team-A", allowedUserIds: ["deleted-user", "user-2"] })
			);

			const payload = await service.getPublicStatusPageByUrl("my-status-page", requester({ id: "user-2" }), "latest");
			expect(payload.statusPage).not.toHaveProperty("allowedUserIds");
			await expect(service.getPublicStatusPageByUrl("my-status-page", requester({ id: "user-3" }), "latest")).rejects.toMatchObject({
				status: 403,
			});
		});

		it.each(["admin", "superadmin"] as const)("lets an own-team %s preview a users page", async (role) => {
			const { service, repo } = createService();
			(repo.findByUrl as jest.Mock).mockResolvedValue(makeStatusPage({ visibility: "users", teamId: "team-A", allowedUserIds: ["user-2"] }));

			await expect(service.getPublicStatusPageByUrl("my-status-page", requester({ id: "admin-1", role: [role] }), "latest")).resolves.toMatchObject({
				statusPage: expect.objectContaining({ id: "sp-1" }),
			});
		});

		it("does not let an admin from another team preview a users page", async () => {
			const { service, repo } = createService();
			(repo.findByUrl as jest.Mock).mockResolvedValue(makeStatusPage({ visibility: "users", teamId: "team-A", allowedUserIds: ["user-2"] }));

			await expect(
				service.getPublicStatusPageByUrl("my-status-page", requester({ id: "admin-1", teamId: "team-B", role: ["admin"] }), "latest")
			).rejects.toMatchObject({ status: 403 });
		});

		it("does not bypass the non-public 401 or 403 for a range request", async () => {
			const { service, repo, checksRepo } = createService();
			(repo.findByUrl as jest.Mock).mockResolvedValue(makeStatusPage({ visibility: "team", teamId: "team-A" }));

			await expect(service.getPublicStatusPageByUrl("my-status-page", undefined, "90d")).rejects.toMatchObject({ status: 401 });
			await expect(service.getPublicStatusPageByUrl("my-status-page", requester({ teamId: "team-B" }), "90d")).rejects.toMatchObject({
				status: 403,
			});
			expect(checksRepo.getDailyStatusBuckets).not.toHaveBeenCalled();
		});
	});

	describe("getPublicMonitorIncidents", () => {
		const publishedPage = () => makeStatusPage({ visibility: "public", url: "my-status-page", monitors: ["mon-1"], teamId: "team-1" });
		const requester = (overrides: Record<string, unknown> = {}) => ({ id: "user-1", teamId: "team-1", role: ["user"], ...overrides });

		it("requires authentication for a team page (401) and rejects another team (403)", async () => {
			const { service, repo, incidentsRepo } = createService();
			(repo.findByUrl as jest.Mock).mockResolvedValue(makeStatusPage({ visibility: "team", url: "my-status-page", teamId: "team-1" }));

			await expect(service.getPublicMonitorIncidents("my-status-page", "mon-1", "2026-08-01")).rejects.toMatchObject({ status: 401 });
			await expect(service.getPublicMonitorIncidents("my-status-page", "mon-1", "2026-08-01", requester({ teamId: "team-2" }))).rejects.toMatchObject(
				{ status: 403 }
			);
			expect(incidentsRepo.findByMonitorIdAndDate).not.toHaveBeenCalled();
		});

		it("serves incidents for a users page to allowed users and own-team admins only", async () => {
			const { service, repo } = createService();
			(repo.findByUrl as jest.Mock).mockResolvedValue(
				makeStatusPage({ visibility: "users", url: "my-status-page", monitors: ["mon-1"], teamId: "team-1", allowedUserIds: ["user-2"] })
			);

			await expect(service.getPublicMonitorIncidents("my-status-page", "mon-1", "2026-08-01", requester({ id: "user-2" }))).resolves.toEqual([]);
			await expect(
				service.getPublicMonitorIncidents("my-status-page", "mon-1", "2026-08-01", requester({ id: "admin-1", role: ["admin"] }))
			).resolves.toEqual([]);
			await expect(service.getPublicMonitorIncidents("my-status-page", "mon-1", "2026-08-01", requester({ id: "user-3" }))).rejects.toMatchObject({
				status: 403,
			});
		});

		it("rejects if monitor is not on the page (404)", async () => {
			const { service, repo } = createService();
			(repo.findByUrl as jest.Mock).mockResolvedValue(publishedPage());
			await expect(service.getPublicMonitorIncidents("my-status-page", "mon-99", "2026-08-01")).rejects.toMatchObject({ status: 404 });
		});

		it("skips the incident query for an unavailable monitor on a saved page", async () => {
			const { service, repo, monitorsRepo, incidentsRepo } = createService();
			repo.findByUrl.mockResolvedValue(publishedPage());
			monitorsRepo.countByIdsAndTeamId.mockResolvedValue(0);

			await expect(service.getPublicMonitorIncidents("my-status-page", "mon-1", "2026-08-01", requester())).rejects.toMatchObject({ status: 404 });
			expect(monitorsRepo.countByIdsAndTeamId).toHaveBeenCalledWith(["mon-1"], "team-1");
			expect(incidentsRepo.findByMonitorIdAndDate).not.toHaveBeenCalled();
		});

		it("fetches and sanitizes incidents successfully", async () => {
			const { service, repo, incidentsRepo } = createService();
			(repo.findByUrl as jest.Mock).mockResolvedValue(publishedPage());

			const mockIncident = {
				id: "inc-1",
				monitorId: "mon-1",
				teamId: "team-1",
				resolvedBy: "user-99",
				status: false,
				startTime: "2026-08-01T10:00:00Z",
				endTime: "2026-08-01T11:00:00Z",
				resolutionType: "manual" as const,
				message: "Test incident",
				createdAt: "2026-08-01T10:00:00Z",
				updatedAt: "2026-08-01T10:00:00Z",
			};
			(incidentsRepo.findByMonitorIdAndDate as jest.Mock).mockResolvedValue([mockIncident]);

			const results = await service.getPublicMonitorIncidents("my-status-page", "mon-1", "2026-08-01");

			expect(incidentsRepo.findByMonitorIdAndDate).toHaveBeenCalled();
			expect(results).toHaveLength(1);
			expect(results[0]).toHaveProperty("id", "inc-1");
			expect(results[0]).not.toHaveProperty("teamId");
			expect(results[0]).not.toHaveProperty("resolvedBy");
			expect(results[0]).not.toHaveProperty("updatedAt");
		});
	});

	describe("deleteStatusPage", () => {
		it("delegates to repository and returns deleted page", async () => {
			const { service, repo } = createService(true);

			const result = await service.deleteStatusPage("sp-1", "team-1");

			expect(repo.deleteById).toHaveBeenCalledWith("sp-1", "team-1");
			expect(result).toEqual(makeStatusPage());
		});
	});
});
