import { describe, expect, it, jest, beforeEach } from "@jest/globals";
import { createStatusPageCorsOrigin } from "../../../src/api/middleware/statusPageCorsOrigin.ts";
import type { IStatusPagesRepository } from "../../../src/domain/status-pages/status-page-repository.interface.ts";
import type { StatusPage } from "../../../src/domain/status-pages/status-page.type.ts";

const makeStatusPage = (overrides?: Partial<StatusPage>): StatusPage =>
	({
		id: "sp-1",
		visibility: "public",
		customDomain: "status.example.com",
		...overrides,
	}) as StatusPage;

const createRepo = () =>
	({
		findByCustomDomain: jest.fn().mockResolvedValue(makeStatusPage()),
	}) as unknown as jest.Mocked<Pick<IStatusPagesRepository, "findByCustomDomain">>;

const invokeOrigin = (originFn: ReturnType<typeof createStatusPageCorsOrigin>, origin: string): Promise<boolean | string> =>
	new Promise((resolve, reject) => {
		originFn?.(origin, (error, result) => {
			if (error) {
				reject(error);
				return;
			}
			resolve(result ?? false);
		});
	});

describe("createStatusPageCorsOrigin", () => {
	let repo: jest.Mocked<Pick<IStatusPagesRepository, "findByCustomDomain">>;

	beforeEach(() => {
		repo = createRepo();
	});

	it("allows the configured client host without a repository lookup", async () => {
		const originFn = createStatusPageCorsOrigin("https://checkmate.example.com", repo as IStatusPagesRepository);

		await expect(invokeOrigin(originFn, "https://checkmate.example.com")).resolves.toBe(true);
		expect(repo.findByCustomDomain).not.toHaveBeenCalled();
	});

	it("caches public custom domain lookups", async () => {
		const originFn = createStatusPageCorsOrigin("https://checkmate.example.com", repo as IStatusPagesRepository);

		await expect(invokeOrigin(originFn, "https://status.example.com")).resolves.toBe("https://status.example.com");
		await expect(invokeOrigin(originFn, "https://status.example.com")).resolves.toBe("https://status.example.com");

		expect(repo.findByCustomDomain).toHaveBeenCalledTimes(1);
		expect(repo.findByCustomDomain).toHaveBeenCalledWith("status.example.com");
	});

	it.each(["team", "users"] as const)("rejects %s-restricted custom domains", async (visibility) => {
		repo.findByCustomDomain.mockResolvedValue(makeStatusPage({ visibility }));
		const originFn = createStatusPageCorsOrigin("https://checkmate.example.com", repo as IStatusPagesRepository);

		await expect(invokeOrigin(originFn, "https://status.example.com")).resolves.toBe(false);
		await expect(invokeOrigin(originFn, "https://status.example.com")).resolves.toBe(false);

		expect(repo.findByCustomDomain).toHaveBeenCalledTimes(1);
	});

	it("caches unknown custom domain lookups", async () => {
		repo.findByCustomDomain.mockRejectedValue(new Error("Status page not found"));
		const originFn = createStatusPageCorsOrigin("https://checkmate.example.com", repo as IStatusPagesRepository);

		await expect(invokeOrigin(originFn, "https://unknown.example.com")).resolves.toBe(false);
		await expect(invokeOrigin(originFn, "https://unknown.example.com")).resolves.toBe(false);

		expect(repo.findByCustomDomain).toHaveBeenCalledTimes(1);
		expect(repo.findByCustomDomain).toHaveBeenCalledWith("unknown.example.com");
	});

	it("re-checks a cached custom domain after visibility changes and the cache expires", async () => {
		jest.useFakeTimers();
		jest.setSystemTime(new Date("2026-01-01T00:00:00Z"));
		try {
			const originFn = createStatusPageCorsOrigin("https://checkmate.example.com", repo as IStatusPagesRepository);
			await expect(invokeOrigin(originFn, "https://status.example.com")).resolves.toBe("https://status.example.com");

			repo.findByCustomDomain.mockResolvedValue(makeStatusPage({ visibility: "team" }));
			jest.advanceTimersByTime(5 * 60 * 1000 + 1);

			await expect(invokeOrigin(originFn, "https://status.example.com")).resolves.toBe(false);
			expect(repo.findByCustomDomain).toHaveBeenCalledTimes(2);
		} finally {
			jest.useRealTimers();
		}
	});
});
