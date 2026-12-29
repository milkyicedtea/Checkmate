import { describe, expect, it, jest } from "@jest/globals";
import StatusPageController from "../../../src/api/controllers/statusPageController.ts";
import type { StatusPage } from "../../../src/domain/status-pages/status-page.type.ts";

const makePage = (visibility: StatusPage["visibility"]): StatusPage =>
	({
		id: "sp-1",
		visibility,
	}) as StatusPage;

const setup = (page: StatusPage) => {
	const statusPageService = {
		getStatusPageByCustomDomain: jest.fn().mockResolvedValue(page),
		getPublicStatusPagePayload: jest.fn().mockResolvedValue({ statusPage: page, monitors: [] }),
	};
	const controller = new StatusPageController(statusPageService as never);
	const req = { query: { type: "uptime", range: "latest", domain: "status.example.com" }, hostname: "localhost" };
	return { controller, statusPageService, req };
};

describe("StatusPageController resolveStatusPageByDomain", () => {
	it.each(["team", "users"] as const)("returns not found for a %s page", async (visibility) => {
		const { controller, statusPageService, req } = setup(makePage(visibility));

		await expect(controller.resolveStatusPageByDomain(req as never, {} as never)).rejects.toMatchObject({ status: 404 });
		expect(statusPageService.getPublicStatusPagePayload).not.toHaveBeenCalled();
	});

	it("serves a public page", async () => {
		const { controller, statusPageService, req } = setup(makePage("public"));
		const res = { json: jest.fn() };

		await controller.resolveStatusPageByDomain(req as never, res as never);

		expect(statusPageService.getPublicStatusPagePayload).toHaveBeenCalledWith(expect.objectContaining({ visibility: "public" }), "latest");
		expect(res.json).toHaveBeenCalledWith(expect.objectContaining({ success: true }));
	});
});
