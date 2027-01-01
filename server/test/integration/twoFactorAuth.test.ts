import { afterAll, beforeAll, beforeEach, describe, expect, it, jest } from "@jest/globals";
import express from "express";
import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
import * as nodeCrypto from "node:crypto";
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
import { generateTotpCode } from "../../src/domain/two-factor/two-factor.ts";
import { EncryptionService } from "../../src/service/encryption/encryptionService.ts";
import { createMockLogger } from "../helpers/createMockLogger.ts";

const JWT_SECRET = "test-2fa-jwt-secret";
const JWT_TTL = "1h";
const ENCRYPTION_KEY = Buffer.alloc(32, 7);
const teamId = new mongoose.Types.ObjectId().toString();

let mongod: MongoMemoryServer;
let base: string;
let close: () => Promise<void>;

const settingsService = {
	getSettings: () => ({ jwtSecret: JWT_SECRET, jwtTTL: JWT_TTL, nodeEnv: "test", clientHost: "http://localhost:5173" }),
};

const call = async (path: string, init: RequestInit = {}) => {
	const response = await fetch(`${base}${path}`, init);
	return { status: response.status, body: await response.json() };
};

const postJson = (path: string, body: unknown, token?: string) =>
	call(path, {
		method: "POST",
		headers: {
			"Content-Type": "application/json",
			...(token ? { Authorization: `Bearer ${token}` } : {}),
		},
		body: JSON.stringify(body),
	});

const login = async (email: string, password: string) => {
	const response = await postJson("/login", { email, password });
	expect(response.status).toBe(200);
	return response.body.data as { token?: string; challengeToken?: string; requiresTwoFactor?: boolean; user?: Record<string, unknown> };
};

beforeAll(async () => {
	mongod = await MongoMemoryServer.create();
	await mongoose.connect(mongod.getUri());
	await UserModel.init();

	const logger = createMockLogger();
	const usersRepository = new MongoUsersRepository();
	const encryptionService = new EncryptionService([ENCRYPTION_KEY], logger, nodeCrypto);
	const service = new UserService({
		crypto: nodeCrypto,
		emailService: {} as never,
		settingsService: settingsService as never,
		logger,
		jwt,
		encryptionService,
		usersRepository,
		invitesRepository: {} as never,
		recoveryTokensRepository: {} as never,
		settingsRepository: {} as never,
		teamsRepository: {} as never,
	});
	const verifyJWT = createVerifyJWT(settingsService as never, usersRepository);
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

const createUser = async (email: string, password: string, role = "user") => {
	const user = await UserModel.create({
		firstName: "Ada",
		lastName: "Lovelace",
		email,
		password: bcrypt.hashSync(password, 10),
		role: [role],
		teamId,
	});
	return user._id.toString();
};

describe("two-factor authentication", () => {
	it("sets up, enables, challenges, consumes backup codes, and disables 2FA", async () => {
		const email = "ada@example.com";
		const password = "S3cure!Passw0rd";
		const userId = await createUser(email, password);

		const initialLogin = await login(email, password);
		expect(initialLogin.requiresTwoFactor).toBeUndefined();
		expect(initialLogin.token).toEqual(expect.any(String));

		const setup = await postJson("/two-factor/setup", { password }, initialLogin.token);
		expect(setup.status).toBe(200);
		const secret = setup.body.data.secret as string;
		expect(setup.body.data.otpauthUri).toContain("otpauth://totp/");
		const storedAfterSetup = await UserModel.findById(userId).lean();
		expect(storedAfterSetup?.twoFactorSecret).not.toBe(secret);
		expect(storedAfterSetup?.twoFactorEnabled).toBe(false);

		const code = generateTotpCode(nodeCrypto, secret);
		const enable = await postJson("/two-factor/enable", { code }, initialLogin.token);
		expect(enable.status).toBe(200);
		expect(enable.body.data.backupCodes).toHaveLength(10);
		const backupCode = enable.body.data.backupCodes[0] as string;

		const challenged = await login(email, password);
		expect(challenged.requiresTwoFactor).toBe(true);
		expect(challenged.token).toBeUndefined();
		expect(challenged.challengeToken).toEqual(expect.any(String));

		const userWithChallenge = await call("/user", { headers: { Authorization: `Bearer ${challenged.challengeToken}` } });
		expect(userWithChallenge.status).toBe(401);

		const verified = await postJson("/login/2fa", { challengeToken: challenged.challengeToken, code: generateTotpCode(nodeCrypto, secret) });
		expect(verified.status).toBe(200);
		expect(verified.body.data.user).toMatchObject({ id: userId, twoFactorEnabled: true });
		expect(verified.body.data.user.twoFactorSecret).toBeUndefined();
		expect(verified.body.data.user.twoFactorBackupCodeHashes).toBeUndefined();
		const sessionToken = verified.body.data.token as string;

		const backupChallenge = await login(email, password);
		const backupLogin = await postJson("/login/2fa", { challengeToken: backupChallenge.challengeToken, code: backupCode });
		expect(backupLogin.status).toBe(200);

		const reusedChallenge = await login(email, password);
		const reused = await postJson("/login/2fa", { challengeToken: reusedChallenge.challengeToken, code: backupCode });
		expect(reused.status).toBe(401);

		const disable = await postJson("/two-factor/disable", { password, code: generateTotpCode(nodeCrypto, secret) }, sessionToken);
		expect(disable.status).toBe(200);
		const disabled = await UserModel.findById(userId).lean();
		expect(disabled?.twoFactorEnabled).toBe(false);
		expect(disabled?.twoFactorSecret).toBe("");
		expect(disabled?.twoFactorBackupCodeHashes).toEqual([]);

		const afterDisable = await login(email, password);
		expect(afterDisable.requiresTwoFactor).toBeUndefined();
		expect(afterDisable.token).toEqual(expect.any(String));
	});

	it("returns an invalid-code error and does not consume backup codes for failed logins", async () => {
		const email = "wrong-code@example.com";
		const password = "S3cure!Passw0rd";
		await createUser(email, password);
		const initialLogin = await login(email, password);
		const setup = await postJson("/two-factor/setup", { password }, initialLogin.token);
		const secret = setup.body.data.secret as string;
		const enable = await postJson("/two-factor/enable", { code: generateTotpCode(nodeCrypto, secret) }, initialLogin.token);
		const backupCode = enable.body.data.backupCodes[0] as string;

		const challenged = await login(email, password);
		const failed = await postJson("/login/2fa", { challengeToken: challenged.challengeToken, code: "000000" });
		expect(failed.status).toBe(401);

		const valid = await postJson("/login/2fa", { challengeToken: challenged.challengeToken, code: backupCode });
		expect(valid.status).toBe(200);
	});
});
