import { describe, expect, it, jest } from "@jest/globals";
import type { NextFunction, Request, Response } from "express";
import { createVerifyStatusPageAccess } from "../../../src/api/middleware/verifyStatusPageAccess.ts";
import { createVerifyJWT } from "../../../src/api/middleware/verifyJWT.ts";
import type { IStatusPagesRepository } from "../../../src/domain/status-pages/status-page-repository.interface.ts";
import type { StatusPage } from "../../../src/domain/status-pages/status-page.type.ts";

const makeStatusPage = (visibility: StatusPage["visibility"]): StatusPage => ({ id: "sp-1", visibility }) as StatusPage;

const repoWithVisibility = (visibility: StatusPage["visibility"]): IStatusPagesRepository =>
	({
		findByUrl: jest.fn().mockResolvedValue(makeStatusPage(visibility)),
	}) as unknown as IStatusPagesRepository;

type StatusPageAccessHandler = (req: Request, res: Response, next: NextFunction) => Promise<void>;

const run = async (handler: StatusPageAccessHandler, authorization?: string) => {
	const req = { params: { url: "my-status-page" }, headers: authorization ? { authorization } : {} } as unknown as Request;
	const res = {} as Response;
	let nextArg: unknown;
	const { promise, resolve } = Promise.withResolvers<void>();
	const next: NextFunction = (error?: unknown) => {
		nextArg = error;
		resolve();
	};
	await handler(req, res, next);
	await promise;
	return nextArg as { status?: number } | undefined;
};

const jwtVerify = () => {
	const verifyJWT = createVerifyJWT(
		{ getSettings: () => ({ jwtSecret: "test-secret" }) } as never,
		{ findAuthenticatedUser: async () => null } as never
	);
	return verifyJWT;
};

describe("createVerifyStatusPageAccess", () => {
	it("lets anonymous requests reach a public page without calling verifyJWT", async () => {
		const verifyJWT = jest.fn();
		const handler = createVerifyStatusPageAccess(repoWithVisibility("public"), verifyJWT);

		await expect(run(handler)).resolves.toBeUndefined();
		expect(verifyJWT).not.toHaveBeenCalled();
	});

	it.each(["team", "users"] as const)("requires a JWT for a %s page", async (visibility) => {
		const verifyJWT = jest.fn((_req, _res, next) => next());
		const handler = createVerifyStatusPageAccess(repoWithVisibility(visibility), verifyJWT);

		await run(handler);

		expect(verifyJWT).toHaveBeenCalledTimes(1);
	});

	it.each(["team", "users"] as const)("returns 401 for a %s page with no token or an invalid token", async (visibility) => {
		const handler = createVerifyStatusPageAccess(repoWithVisibility(visibility), jwtVerify());

		await expect(run(handler)).resolves.toMatchObject({ status: 401 });
		await expect(run(handler, "Bearer not-a-valid-token")).resolves.toMatchObject({ status: 401 });
	});
});
