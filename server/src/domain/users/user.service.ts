import { ISettingsRepository } from "@/domain/app-settings/app-settings-repository.interface.js";
import { IInvitesRepository } from "@/domain/invites/invite.repository.interface.js";
import { IRecoveryTokensRepository } from "@/domain/recovery-tokens/recovery-token.repository.interface.js";
import { ITeamsRepository } from "@/domain/teams/team.repository.interface.js";
import { IUsersRepository } from "@/domain/users/user.repository.interface.js";
import type { User, UserResponse } from "@/domain/users/user.type.js";
import { canManageRole, toUserResponse, type UserRole } from "@/domain/users/user.type.js";
import bcrypt from "bcryptjs";
import { AppError, internalError } from "@/utils/AppError.js";
import { userErrors } from "@/domain/users/user.errors.js";
import { IEmailService } from "@/service/emailService.js";
import { EnvConfig, ISettingsService } from "@/domain/app-settings/app-settings.service.js";
import { ILogger } from "@/utils/logger/logger.js";
import jwt from "jsonwebtoken";
import crypto from "crypto";
import type { IEncryptionService } from "@/service/encryption/encryptionService.js";
import { twoFactorErrors } from "@/domain/two-factor/two-factor.errors.js";
import {
	buildOtpAuthUri,
	generateBackupCodes,
	generateTotpSecret,
	hashBackupCode,
	TWO_FACTOR_CHALLENGE_PURPOSE,
	TWO_FACTOR_CHALLENGE_TTL,
	verifyTotpCode,
} from "@/domain/two-factor/two-factor.js";
type CryptoType = typeof crypto;
type JwtType = typeof jwt;
const SERVICE_NAME = "userService";
const UNKNOWN_USER_PASSWORD = "unknown-user-password";

export type LoginResponse = { user: UserResponse; token: string } | { requiresTwoFactor: true; challengeToken: string };

export interface IUserService {
	issueToken(payload: Partial<User>, appSettings: EnvConfig): string;
	registerUser(
		user: Partial<User>,
		inviteToken: string,
		setupToken: string,
		file: Express.Multer.File | null
	): Promise<{ user: UserResponse; token: string }>;
	createUser(userData: Partial<User>, teamId: string, actorRoles: UserRole[], file: Express.Multer.File | null): Promise<UserResponse>;
	loginUser(email: string, password: string): Promise<LoginResponse>;
	loginWithTwoFactor(challengeToken: string, code: string): Promise<{ user: UserResponse; token: string }>;
	setupTwoFactor(userId: string, password: string): Promise<{ secret: string; otpauthUri: string }>;
	enableTwoFactor(userId: string, code: string): Promise<{ backupCodes: string[] }>;
	disableTwoFactor(userId: string, password: string, code: string): Promise<void>;
	editUser(
		updates: Partial<User & { newPassword?: string; deleteProfileImage?: boolean }>,
		file: Express.Multer.File | null,
		currentUserId: string,
		currentUserEmail: string
	): Promise<{ user: UserResponse; token?: string }>;
	checkSuperadminExists(): Promise<boolean>;
	getSetupState(): Promise<{ superAdminExists: boolean; setupTokenRequired: boolean }>;
	requestRecovery(email: string): Promise<void>;
	validateRecovery(recoveryToken: string): Promise<void>;
	resetPassword(password: string, recoveryToken: string): Promise<LoginResponse>;
	deleteUser(params: { userId: string; roles: UserRole[] }): Promise<void>;
	deleteUserById(params: { actorId: string; actorTeamId: string; actorRoles: UserRole[]; targetUserId: string }): Promise<void>;
	getAllUsers(): Promise<UserResponse[]>;
	getUserById(roles: UserRole[], userId: string): Promise<UserResponse>;
	editUserById(userId: string, patch: Partial<User>): Promise<void>;
	setPasswordByUserId(userId: string, password: string): Promise<UserResponse>;
	markNotificationsSeen(userId: string): Promise<UserResponse>;
}

export class UserService implements IUserService {
	static SERVICE_NAME = SERVICE_NAME;

	private hashPassword = (password: string): string => {
		const salt = bcrypt.genSaltSync(10);
		return bcrypt.hashSync(password, salt);
	};

	private unknownUserPasswordHash: string | null = null;

	private getUnknownUserPasswordHash = (): string => {
		if (this.unknownUserPasswordHash) return this.unknownUserPasswordHash;
		this.unknownUserPasswordHash = this.hashPassword(UNKNOWN_USER_PASSWORD);
		return this.unknownUserPasswordHash;
	};

	private newPasswordPatch = (password: string): { password: string; passwordChangedAt: string } => ({
		password: this.hashPassword(password),
		passwordChangedAt: new Date().toISOString(),
	});

	private emailService: IEmailService;
	private settingsService: ISettingsService;
	private logger: ILogger;
	private jwt: JwtType;
	private crypto: CryptoType;
	private encryptionService: IEncryptionService;
	private usersRepository: IUsersRepository;
	private invitesRepository: IInvitesRepository;
	private recoveryTokensRepository: IRecoveryTokensRepository;
	private settingsRepository: ISettingsRepository;
	private teamsRepository: ITeamsRepository;

	constructor({
		crypto,
		emailService,
		settingsService,
		logger,
		jwt,
		encryptionService,
		usersRepository,
		invitesRepository,
		recoveryTokensRepository,
		settingsRepository,
		teamsRepository,
	}: {
		crypto: CryptoType;
		emailService: IEmailService;
		settingsService: ISettingsService;
		logger: ILogger;
		jwt: JwtType;
		encryptionService: IEncryptionService;
		usersRepository: IUsersRepository;
		invitesRepository: IInvitesRepository;
		recoveryTokensRepository: IRecoveryTokensRepository;
		settingsRepository: ISettingsRepository;
		teamsRepository: ITeamsRepository;
	}) {
		this.emailService = emailService;
		this.settingsService = settingsService;
		this.logger = logger.child({ service: SERVICE_NAME });
		this.jwt = jwt;
		this.crypto = crypto;
		this.encryptionService = encryptionService;
		this.usersRepository = usersRepository;
		this.invitesRepository = invitesRepository;
		this.recoveryTokensRepository = recoveryTokensRepository;
		this.settingsRepository = settingsRepository;
		this.teamsRepository = teamsRepository;
	}

	issueToken = (payload: Partial<User>, appSettings: EnvConfig) => {
		return this.jwt.sign(payload, appSettings.jwtSecret, { expiresIn: appSettings.jwtTTL });
	};

	private assertSetupToken = (setupToken: string) => {
		const expectedToken = this.settingsService.getSettings().setupToken;
		if (!expectedToken) return;
		const submittedDigest = this.crypto.createHash("sha256").update(setupToken).digest();
		const expectedDigest = this.crypto.createHash("sha256").update(expectedToken).digest();
		if (this.crypto.timingSafeEqual(submittedDigest, expectedDigest)) return;
		throw new AppError(userErrors.setupTokenInvalid, { service: SERVICE_NAME });
	};

	private createRegisteredUser = async (user: Partial<User>, inviteToken: string, setupToken: string, file: Express.Multer.File | null) => {
		// Create a new user
		// If superAdmin exists, a token should be attached to all further register requests
		const superAdminExists = await this.usersRepository.findSuperAdmin();
		if (superAdminExists) {
			const invite = await this.invitesRepository.findByTokenAndDelete(inviteToken);
			user.role = invite.role ?? ["user"];
			user.teamId = invite.teamId;
			user.email = invite.email.toLowerCase();
		} else {
			this.assertSetupToken(setupToken);
			// This is the first account, create JWT secret to use if one is not supplied by env
			const jwtSecret = this.crypto.randomBytes(64).toString("hex");
			await this.settingsRepository.update({ jwtSecret });
			// Create a new team
			if (!user.email) {
				throw new AppError(userErrors.firstUserEmailRequired, { service: SERVICE_NAME });
			}
			const team = await this.teamsRepository.create(user.email);
			user.teamId = team.id;
			user.role = ["superadmin"];
		}

		// Hash password before storing
		if (user.password) {
			user.password = this.hashPassword(user.password);
		}

		const newUser = await this.usersRepository.create(user as User, file);

		this.logger.debug({ userId: newUser.id }, "New user created");

		delete newUser.avatarImage;

		const appSettings = await this.settingsService.getSettings();

		const token = this.issueToken(newUser, appSettings);

		try {
			const html = await this.emailService.buildEmail("welcomeEmailTemplate", {
				name: newUser.firstName,
			});
			if (!html) {
				throw new Error("Failed to build welcome email HTML");
			}
			this.emailService.sendEmail(newUser.email, "Welcome to Uptime Monitor", html).catch((error: unknown) => {
				this.logger.warn({ err: error }, "Failed to send welcome email");
			});
		} catch (error: unknown) {
			this.logger.warn({ err: error }, "Failed to send welcome email");
		}

		return { user: newUser, token };
	};

	private isRegistering = false;

	registerUser = async (user: Partial<User>, inviteToken: string, setupToken: string, file: Express.Multer.File | null) => {
		if (this.isRegistering) {
			throw new AppError(userErrors.registrationInProgress, { service: SERVICE_NAME });
		}
		this.isRegistering = true;
		try {
			return await this.createRegisteredUser(user, inviteToken, setupToken, file);
		} finally {
			this.isRegistering = false;
		}
	};

	createUser = async (userData: Partial<User>, teamId: string, actorRoles: UserRole[], file: Express.Multer.File | null) => {
		// Validate that the creator can assign the requested roles
		const targetRoles = userData.role ?? [];
		for (const targetRole of targetRoles) {
			const canManage = actorRoles.some((actorRole) => canManageRole(actorRole, targetRole));
			if (!canManage) {
				throw new AppError(userErrors.roleAboveCaller, { service: SERVICE_NAME });
			}
		}

		userData.teamId = teamId;

		if (userData.password) {
			userData.password = this.hashPassword(userData.password);
		}

		const newUser = await this.usersRepository.create(userData as User, file);

		this.logger.debug({ userId: newUser.id }, "New user created by superadmin");

		newUser.avatarImage = undefined;

		return newUser;
	};

	loginUser = async (email: string, password: string): Promise<LoginResponse> => {
		const user = await this.usersRepository.findByEmailOrNull(email);
		const passwordHash = user?.password ?? this.getUnknownUserPasswordHash();
		const match = await bcrypt.compare(password, passwordHash);

		if (!user || !match) {
			throw new AppError(userErrors.invalidCredentials, { service: SERVICE_NAME });
		}

		return this.createLoginResponse(user);
	};

	private createLoginResponse = async (user: User): Promise<LoginResponse> => {
		const userResponse = toUserResponse(user);
		const appSettings = await this.settingsService.getSettings();
		if (user.twoFactorEnabled) {
			if (!user.twoFactorSecret) {
				throw new AppError(internalError, { message: "Two-factor authentication is enabled without a secret", service: SERVICE_NAME });
			}
			const challengeToken = this.jwt.sign({ id: user.id, purpose: TWO_FACTOR_CHALLENGE_PURPOSE }, appSettings.jwtSecret, {
				expiresIn: TWO_FACTOR_CHALLENGE_TTL,
			});
			return { requiresTwoFactor: true, challengeToken };
		}

		const token = this.issueToken({ ...userResponse, avatarImage: "" }, appSettings);
		return { user: userResponse, token };
	};

	private challengeUserId = (challengeToken: string): string => {
		let decoded: unknown;
		try {
			decoded = this.jwt.verify(challengeToken, this.settingsService.getSettings().jwtSecret);
		} catch {
			throw new AppError(twoFactorErrors.invalidTwoFactorChallenge, { service: SERVICE_NAME });
		}
		if (
			typeof decoded !== "object" ||
			decoded === null ||
			!("id" in decoded) ||
			typeof decoded.id !== "string" ||
			!("purpose" in decoded) ||
			decoded.purpose !== TWO_FACTOR_CHALLENGE_PURPOSE
		) {
			throw new AppError(twoFactorErrors.invalidTwoFactorChallenge, { service: SERVICE_NAME });
		}
		return decoded.id;
	};

	private hasValidTwoFactorCode = (user: User, code: string): boolean => {
		if (!user.twoFactorSecret) return false;
		const secret = this.encryptionService.decrypt(user.twoFactorSecret);
		if (verifyTotpCode(this.crypto, secret, code)) return true;
		const backupCodeHash = hashBackupCode(this.crypto, code);
		return (user.twoFactorBackupCodeHashes ?? []).includes(backupCodeHash);
	};

	loginWithTwoFactor = async (challengeToken: string, code: string): Promise<{ user: UserResponse; token: string }> => {
		const userId = this.challengeUserId(challengeToken);
		const user = await this.usersRepository.findByIdForAuth(userId);
		if (!user || !user.twoFactorEnabled || !user.twoFactorSecret) {
			throw new AppError(twoFactorErrors.invalidTwoFactorChallenge, { service: SERVICE_NAME });
		}

		const secret = this.encryptionService.decrypt(user.twoFactorSecret);
		if (!verifyTotpCode(this.crypto, secret, code)) {
			const consumed = await this.usersRepository.consumeTwoFactorBackupCode(user.id, hashBackupCode(this.crypto, code));
			if (!consumed) {
				throw new AppError(twoFactorErrors.invalidTwoFactorCode, { service: SERVICE_NAME });
			}
		}

		const userResponse = toUserResponse(user);
		const token = this.issueToken({ ...userResponse, avatarImage: "" }, await this.settingsService.getSettings());
		return { user: userResponse, token };
	};

	setupTwoFactor = async (userId: string, password: string): Promise<{ secret: string; otpauthUri: string }> => {
		if (!this.encryptionService.isConfigured()) {
			throw new AppError(twoFactorErrors.twoFactorEncryptionRequired, { service: SERVICE_NAME });
		}
		const user = await this.usersRepository.findByIdForAuth(userId);
		if (!user) {
			throw new AppError(userErrors.notFound, { service: SERVICE_NAME });
		}
		if (!(await bcrypt.compare(password, user.password))) {
			throw new AppError(userErrors.incorrectCurrentPassword, { service: SERVICE_NAME });
		}
		if (user.twoFactorEnabled) {
			throw new AppError(twoFactorErrors.twoFactorAlreadyEnabled, { service: SERVICE_NAME });
		}

		const secret = generateTotpSecret(this.crypto);
		const encryptedSecret = this.encryptionService.encrypt(secret);
		await this.usersRepository.updateById(userId, { twoFactorSecret: encryptedSecret, twoFactorEnabled: false, twoFactorBackupCodeHashes: [] }, null);
		return { secret, otpauthUri: buildOtpAuthUri(user.email, secret) };
	};

	enableTwoFactor = async (userId: string, code: string): Promise<{ backupCodes: string[] }> => {
		const user = await this.usersRepository.findByIdForAuth(userId);
		if (!user) {
			throw new AppError(userErrors.notFound, { service: SERVICE_NAME });
		}
		if (user.twoFactorEnabled) {
			throw new AppError(twoFactorErrors.twoFactorAlreadyEnabled, { service: SERVICE_NAME });
		}
		if (!user.twoFactorSecret) {
			throw new AppError(twoFactorErrors.twoFactorSetupRequired, { service: SERVICE_NAME });
		}

		const secret = this.encryptionService.decrypt(user.twoFactorSecret);
		if (!verifyTotpCode(this.crypto, secret, code)) {
			throw new AppError(twoFactorErrors.invalidTwoFactorCode, { service: SERVICE_NAME });
		}

		const backupCodes = generateBackupCodes(this.crypto);
		const backupCodeHashes = backupCodes.map((backupCode) => hashBackupCode(this.crypto, backupCode));
		await this.usersRepository.updateById(userId, { twoFactorEnabled: true, twoFactorBackupCodeHashes: backupCodeHashes }, null);
		return { backupCodes };
	};

	disableTwoFactor = async (userId: string, password: string, code: string): Promise<void> => {
		const user = await this.usersRepository.findByIdForAuth(userId);
		if (!user) {
			throw new AppError(userErrors.notFound, { service: SERVICE_NAME });
		}
		if (!user.twoFactorEnabled) {
			throw new AppError(twoFactorErrors.twoFactorNotEnabled, { service: SERVICE_NAME });
		}
		if (!(await bcrypt.compare(password, user.password))) {
			throw new AppError(userErrors.incorrectCurrentPassword, { service: SERVICE_NAME });
		}
		if (!this.hasValidTwoFactorCode(user, code)) {
			throw new AppError(twoFactorErrors.invalidTwoFactorCode, { service: SERVICE_NAME });
		}

		await this.usersRepository.updateById(userId, { twoFactorEnabled: false, twoFactorSecret: "", twoFactorBackupCodeHashes: [] }, null);
	};

	editUser = async (
		updates: Partial<User & { newPassword?: string; deleteProfileImage?: boolean }>,
		file: Express.Multer.File | null,
		currentUserId: string,
		currentUserEmail: string
	) => {
		// Change Password check
		if (updates.password && updates.newPassword) {
			updates.email = currentUserEmail;
			const user = await this.usersRepository.findByEmail(currentUserEmail);
			const match = await bcrypt.compare(updates.password, user.password);
			// If not a match, throw a 403
			// 403 instead of 401 to avoid triggering axios interceptor
			if (!match) {
				throw new AppError(userErrors.incorrectCurrentPassword, { service: SERVICE_NAME });
			}
			// If a match, update the password
			Object.assign(updates, this.newPasswordPatch(updates.newPassword));
			delete updates.newPassword;

			await this.recoveryTokensRepository.deleteManyByEmail(user.email);
			const updatedUser = await this.usersRepository.updateById(currentUserId, updates, file);
			const token = this.issueToken({ ...updatedUser, avatarImage: "" }, this.settingsService.getSettings());
			return { user: updatedUser, token };
		}

		return { user: await this.usersRepository.updateById(currentUserId, updates, file) };
	};

	checkSuperadminExists = async () => {
		return await this.usersRepository.findSuperAdmin();
	};

	getSetupState = async () => {
		const superAdminExists = await this.usersRepository.findSuperAdmin();
		const expectedToken = this.settingsService.getSettings().setupToken;
		const setupTokenRequired = !superAdminExists && Boolean(expectedToken);
		return { superAdminExists, setupTokenRequired };
	};

	requestRecovery = async (email: string) => {
		await this.emailService.assertConfigured();

		const user = await this.usersRepository.findByEmailOrNull(email);
		if (!user) return;

		this.sendRecoveryEmail(user).catch((error: unknown) => {
			this.logger.error({ err: error, userId: user.id }, "Failed to send password recovery email");
		});
	};

	private sendRecoveryEmail = async ({ email, firstName }: User) => {
		// Delete existing tokens
		await this.recoveryTokensRepository.deleteManyByEmail(email);
		const recoveryToken = await this.recoveryTokensRepository.create(email);
		const settings = this.settingsService.getSettings();
		const url = `${settings.clientHost}/set-new-password/${recoveryToken.token}`;

		const html = await this.emailService.buildEmail("passwordResetTemplate", {
			name: firstName,
			email,
			url,
		});
		if (!html) {
			throw new AppError(internalError, {
				message: "Failed to build password reset email HTML",
				service: SERVICE_NAME,
			});
		}
		await this.emailService.sendEmail(email, "Checkmate Password Reset", html);
	};

	validateRecovery = async (recoveryToken: string) => {
		// Throws if token not found, validating
		await this.recoveryTokensRepository.findByToken(recoveryToken);
	};

	resetPassword = async (password: string, recoveryToken: string) => {
		const existingToken = await this.recoveryTokensRepository.findByToken(recoveryToken);
		const existingUser = await this.usersRepository.findByEmail(existingToken.email);

		const match = await bcrypt.compare(password, existingUser.password);
		if (match === true) {
			throw new AppError(userErrors.passwordUnchanged, { service: SERVICE_NAME });
		}

		await this.usersRepository.updateById(existingUser.id, this.newPasswordPatch(password), null);
		await this.recoveryTokensRepository.deleteManyByEmail(existingUser.email);

		return this.createLoginResponse(existingUser);
	};

	deleteUser = async ({ userId, roles }: { userId: string; roles: UserRole[] }) => {
		if (roles.includes("demo")) {
			throw new AppError(userErrors.demoUserProtected, { service: SERVICE_NAME });
		}

		// Stepping down first reuses the last-superadmin guard, including its check for concurrent changes
		if (roles.includes("superadmin")) {
			await this.editUserById(userId, { role: ["admin"] });
		}
		await this.usersRepository.deleteById(userId);
	};

	deleteUserById = async ({
		actorId,
		actorRoles,
		actorTeamId,
		targetUserId,
	}: {
		actorId: string;
		actorTeamId: string;
		actorRoles: UserRole[];
		targetUserId: string;
	}) => {
		if (actorId === targetUserId) {
			throw new AppError(userErrors.cannotDeleteSelf, { service: SERVICE_NAME });
		}

		const targetUser = await this.usersRepository.findById(targetUserId);

		if (targetUser.teamId !== actorTeamId) {
			throw new AppError(userErrors.notOnTeam, { service: SERVICE_NAME });
		}

		if (targetUser.role.includes("demo")) {
			throw new AppError(userErrors.demoUserProtected, { service: SERVICE_NAME });
		}

		const targetRoles = targetUser.role;

		// Check actor can manage all of target's roles
		for (const targetRole of targetRoles) {
			const canManage = actorRoles.some((actorRole) => canManageRole(actorRole, targetRole));
			if (!canManage) {
				throw new AppError(userErrors.roleAboveCaller, { service: SERVICE_NAME });
			}
		}

		await this.usersRepository.deleteById(targetUserId);

		this.logger.info({ userId: targetUserId, actorId }, "User deleted");
	};

	getAllUsers = async () => {
		return await this.usersRepository.findAll();
	};

	getUserById = async (roles: UserRole[], userId: string) => {
		return await this.usersRepository.findById(userId);
	};

	// There can be several superadmins but never zero: without one, /register reopens and the next caller becomes superadmin
	editUserById = async (userId: string, patch: Partial<User>) => {
		if (!patch.role || patch.role.includes("superadmin")) {
			await this.usersRepository.updateById(userId, patch, null);
			return;
		}

		const { firstName, lastName, role } = await this.usersRepository.findById(userId);
		const demotesSuperadmin = role.includes("superadmin");
		if (demotesSuperadmin && !(await this.usersRepository.hasOtherSuperAdmin(userId))) {
			throw new AppError(userErrors.lastSuperadmin, { service: SERVICE_NAME });
		}

		await this.usersRepository.updateById(userId, patch, null);

		// Two superadmins demoted at the same moment both pass the check above
		if (demotesSuperadmin && !(await this.usersRepository.findSuperAdmin())) {
			await this.usersRepository.updateById(userId, { firstName, lastName, role }, null);
			throw new AppError(userErrors.lastSuperadmin, { service: SERVICE_NAME });
		}
	};

	setPasswordByUserId = async (userId: string, password: string) => {
		const { email } = await this.usersRepository.findById(userId);
		await this.recoveryTokensRepository.deleteManyByEmail(email);
		const updatedUser = await this.usersRepository.updateById(userId, this.newPasswordPatch(password), null);
		return updatedUser;
	};

	markNotificationsSeen = async (userId: string) => {
		return await this.usersRepository.updateById(userId, { notificationsSeenAt: new Date().toISOString() });
	};
}
