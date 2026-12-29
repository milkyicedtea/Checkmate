import { afterAll, beforeAll, beforeEach, describe, expect, it } from "@jest/globals";
import mongoose from "mongoose";
import { MongoMemoryServer } from "mongodb-memory-server";
import { StatusPageModel } from "../../src/domain/status-pages/status-page.model.ts";
import { migrateStatusPageVisibility } from "../../src/db/migration/0022_migrateStatusPageVisibility.ts";
import { createMockLogger } from "../helpers/createMockLogger.ts";

const logger = createMockLogger();
let mongod: MongoMemoryServer;

beforeAll(async () => {
	mongod = await MongoMemoryServer.create();
	await mongoose.connect(mongod.getUri());
}, 120_000);

afterAll(async () => {
	await mongoose.disconnect();
	await mongod.stop();
});

beforeEach(async () => {
	await StatusPageModel.collection.deleteMany({});
});

const insertPage = (url: string, fields: Record<string, unknown>) =>
	StatusPageModel.collection.insertOne({
		userId: new mongoose.Types.ObjectId(),
		teamId: new mongoose.Types.ObjectId(),
		companyName: url,
		url,
		...fields,
	});

const find = (url: string) => StatusPageModel.collection.findOne({ url });

describe("0022_migrateStatusPageVisibility", () => {
	it("maps isPublished true to public and removes isPublished", async () => {
		await insertPage("published", { isPublished: true });

		await migrateStatusPageVisibility(logger);

		const page = await find("published");
		expect(page?.visibility).toBe("public");
		expect(page).not.toHaveProperty("isPublished");
	});

	it("maps isPublished false to team", async () => {
		await insertPage("draft", { isPublished: false });

		await migrateStatusPageVisibility(logger);

		const page = await find("draft");
		expect(page?.visibility).toBe("team");
		expect(page).not.toHaveProperty("isPublished");
	});

	it("maps a missing isPublished to team", async () => {
		await insertPage("legacy", {});

		await migrateStatusPageVisibility(logger);

		const page = await find("legacy");
		expect(page?.visibility).toBe("team");
		expect(page).not.toHaveProperty("isPublished");
	});

	it("preserves customDomain and existing visibility values", async () => {
		await insertPage("published", { isPublished: true, customDomain: "status.example.com" });
		await insertPage("restricted", { visibility: "users", allowedUserIds: ["user-2"] });

		await migrateStatusPageVisibility(logger);

		const published = await find("published");
		expect(published?.visibility).toBe("public");
		expect(published?.customDomain).toBe("status.example.com");
		const restricted = await find("restricted");
		expect(restricted?.visibility).toBe("users");
		expect(restricted?.allowedUserIds).toEqual(["user-2"]);
	});

	it("leaves migrated pages unchanged on a second run", async () => {
		await insertPage("published", { isPublished: true });
		await insertPage("draft", { isPublished: false });

		await migrateStatusPageVisibility(logger);
		await migrateStatusPageVisibility(logger);

		expect((await find("published"))?.visibility).toBe("public");
		expect((await find("draft"))?.visibility).toBe("team");
	});
});
