import { afterAll, beforeAll, beforeEach, describe, expect, it } from "@jest/globals";
import express from "express";
import type { AddressInfo } from "node:net";
import mongoose from "mongoose";
import { MongoMemoryServer } from "mongodb-memory-server";
import AuthController from "../../src/api/controllers/authController.ts";
import { handleErrors } from "../../src/api/middleware/handleErrors.ts";
import { createVerifyJWT } from "../../src/api/middleware/verifyJWT.ts";
import { authRoutes } from "../../src/api/routes/authRoutes.ts";
import { buildRouter } from "../../src/api/routes/buildRouter.ts";
import { MonitorModel } from "../../src/domain/monitors/monitor.model.ts";
import { NotificationModel } from "../../src/domain/notifications/notification.model.ts";
import { TeamModel } from "../../src/domain/teams/team.model.ts";
import { UserModel } from "../../src/domain/users/user.model.ts";
import MongoUsersRepository from "../../src/domain/users/user.repository.mongo.ts";
import { UserService } from "../../src/domain/users/user.service.ts";
import type { UserRole } from "../../src/domain/users/user.type.ts";
import { createMockLogger } from "../helpers/createMockLogger.ts";
import { createTokenUsers } from "../helpers/createTokenUsers.ts";

const JWT_SECRET = "test-jwt-secret";
const tokenUsers = createTokenUsers(JWT_SECRET);
const teamId = new mongoose.Types.ObjectId().toString();

let mongod: MongoMemoryServer;
let base: string;
let close: () => Promise<void>;

beforeAll(async () => {
	mongod = await MongoMemoryServer.create();
	await mongoose.connect(mongod.getUri());
	await UserModel.init();

	const logger = createMockLogger();
	const service = new UserService({ logger, usersRepository: new MongoUsersRepository() } as never);
	const verifyJWT = createVerifyJWT({ getSettings: () => ({ jwtSecret: JWT_SECRET }) } as never, tokenUsers.repository);
	const lookup = { jwt: verifyJWT, statusPage: verifyJWT, apiKey: () => [verifyJWT] };

	const app = express();
	app.use(express.json());
	app.use("/auth", buildRouter(authRoutes, new AuthController(service), lookup));
	app.use(handleErrors(logger));
	const server = app.listen(0);
	await new Promise((resolve) => server.once("listening", resolve));
	base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/auth`;
	close = () => new Promise((resolve) => server.close(() => resolve()));
}, 120_000);

afterAll(async () => {
	await close();
	await mongoose.disconnect();
	await mongod.stop();
});

beforeEach(async () => {
	await UserModel.deleteMany({});
});

const createUser = async (email: string, role: UserRole) => {
	const user = await UserModel.create({ firstName: "Ada", lastName: "Lovelace", email, password: "hashed", role: [role], teamId });
	return user._id.toString();
};

const request = async (method: "PATCH" | "DELETE", actor: { id: string; role: UserRole }, targetId: string, role?: UserRole) => {
	const token = tokenUsers.sign({ id: actor.id, teamId, role: [actor.role] });
	const response = await fetch(`${base}/users/${targetId}`, {
		method,
		headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
		body: role && JSON.stringify({ firstName: "Ada", lastName: "Lovelace", role: [role] }),
	});
	return response.status;
};

const storedRole = async (id: string) => (await UserModel.findById(id).lean())?.role;

describe("superadmin self-delete on /auth/user", () => {
	const deleteSelf = async (id: string) => {
		const token = tokenUsers.sign({ id, teamId, role: ["superadmin"] });
		const response = await fetch(`${base}/user`, { method: "DELETE", headers: { Authorization: `Bearer ${token}` } });
		return response.status;
	};

	it("removes only the account, and refuses once one superadmin is left", async () => {
		const owner = await createUser("owner@example.com", "superadmin");
		const peer = await createUser("peer@example.com", "superadmin");
		const member = await createUser("member@example.com", "user");
		const owned = { teamId: new mongoose.Types.ObjectId(teamId), userId: new mongoose.Types.ObjectId(owner) };
		await TeamModel.create({ _id: teamId, email: "owner@example.com" });
		await MonitorModel.collection.insertOne({ ...owned });
		await NotificationModel.collection.insertOne({ ...owned });

		expect(await deleteSelf(owner)).toBe(200);
		expect(await storedRole(owner)).toBeUndefined();
		expect(await storedRole(peer)).toEqual(["superadmin"]);
		expect(await storedRole(member)).toEqual(["user"]);
		expect(await TeamModel.countDocuments({ _id: teamId })).toBe(1);
		expect(await MonitorModel.countDocuments({ teamId })).toBe(1);
		expect(await NotificationModel.countDocuments({ teamId })).toBe(1);

		expect(await deleteSelf(peer)).toBe(409);
		expect(await storedRole(peer)).toEqual(["superadmin"]);
	});

	it("keeps a superadmin when the last two delete themselves at once", async () => {
		const ids = [await createUser("owner@example.com", "superadmin"), await createUser("peer@example.com", "superadmin")];

		await Promise.all(ids.map(deleteSelf));

		expect(await UserModel.countDocuments({ role: "superadmin" })).toBeGreaterThanOrEqual(1);
	});
});

describe("superadmin policy on /auth/users/:userId", () => {
	it("lets a superadmin promote a member, then step down", async () => {
		const owner = await createUser("owner@example.com", "superadmin");
		const member = await createUser("member@example.com", "user");

		expect(await request("PATCH", { id: owner, role: "superadmin" }, member, "superadmin")).toBe(200);
		expect(await request("PATCH", { id: owner, role: "superadmin" }, owner, "admin")).toBe(200);

		expect(await storedRole(member)).toEqual(["superadmin"]);
		expect(await storedRole(owner)).toEqual(["admin"]);
	});

	it("refuses to demote the only superadmin", async () => {
		const owner = await createUser("owner@example.com", "superadmin");
		await createUser("admin@example.com", "admin");

		expect(await request("PATCH", { id: owner, role: "superadmin" }, owner, "admin")).toBe(409);
		expect(await storedRole(owner)).toEqual(["superadmin"]);
	});

	it("does not let an admin promote anyone", async () => {
		const admin = await createUser("admin@example.com", "admin");
		const member = await createUser("member@example.com", "user");

		expect(await request("PATCH", { id: admin, role: "admin" }, member, "superadmin")).toBe(403);
		expect(await storedRole(member)).toEqual(["user"]);
	});

	it("deletes another superadmin only after a demotion", async () => {
		const owner = await createUser("owner@example.com", "superadmin");
		const peer = await createUser("peer@example.com", "superadmin");
		const actor = { id: owner, role: "superadmin" as const };

		expect(await request("DELETE", actor, peer)).toBe(403);
		expect(await request("PATCH", actor, peer, "admin")).toBe(200);
		expect(await request("DELETE", actor, peer)).toBe(200);

		expect(await UserModel.countDocuments()).toBe(1);
	});
});
