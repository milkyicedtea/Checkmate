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
import { UserModel } from "../../src/domain/users/user.model.ts";
import MongoUsersRepository from "../../src/domain/users/user.repository.mongo.ts";
import { UserService } from "../../src/domain/users/user.service.ts";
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
	const usersRepository = new MongoUsersRepository();
	const service = new UserService({ logger, usersRepository } as never);
	const verifyJWT = createVerifyJWT({ getSettings: () => ({ jwtSecret: JWT_SECRET }) } as never, usersRepository);
	const lookup = { jwt: verifyJWT, statusPage: verifyJWT, apiKey: () => [verifyJWT] };

	const app = express();
	app.use(express.json());
	app.use("/auth", buildRouter(authRoutes, new AuthController(service), lookup));
	app.use(handleErrors(logger));
	const server = app.listen(0);
	const { promise: listening, resolve: onListening } = Promise.withResolvers<void>();
	server.once("listening", onListening);
	await listening;
	base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/auth`;
	close = () => {
		const { promise, resolve } = Promise.withResolvers<void>();
		server.close(() => resolve());
		return promise;
	};
}, 120_000);

afterAll(async () => {
	await close();
	await mongoose.disconnect();
	await mongod.stop();
});

beforeEach(async () => {
	await UserModel.deleteMany({});
});

const createUser = async (email: string, role = "user") => {
	const user = await UserModel.create({
		firstName: "Ada",
		lastName: "Lovelace",
		email,
		password: "hashed",
		role: [role],
		teamId,
	});
	return user._id.toString();
};

const session = (id: string, role = "user") => tokenUsers.sign({ id, teamId, role: [role] });

const getCurrentUser = async (token?: string) => {
	const headers: Record<string, string> = {};
	if (token) headers.Authorization = `Bearer ${token}`;
	const response = await fetch(`${base}/user`, { method: "GET", headers });
	return { status: response.status, body: await response.json() };
};

describe("GET /auth/user", () => {
	it("returns the caller's current role after an admin changes it in the database", async () => {
		const id = await createUser("ada@example.com");

		await UserModel.updateOne({ _id: id }, { $set: { role: ["admin"] } });

		const { status, body } = await getCurrentUser(session(id));

		expect(status).toBe(200);
		expect(body.data).toMatchObject({ id, role: ["admin"], email: "ada@example.com" });
		expect(body.data.password).toBeUndefined();
	});

	it("requires a valid session", async () => {
		const { status } = await getCurrentUser();
		expect(status).toBe(401);
	});

	it("rejects a deleted user's token", async () => {
		const id = await createUser("ada@example.com");

		await UserModel.deleteOne({ _id: id });

		const { status } = await getCurrentUser(session(id));
		expect(status).toBe(401);
	});
});
