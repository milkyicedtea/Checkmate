import { RequestHandler } from "express";
import { Handler, requireTeamId, requireUserEmail, requireUserId, requireUserRoles } from "@/api/controllers/controllerUtils.js";

import {
	registerSetupTokenValidation,
	registrationBodyValidation,
	registerInviteTokenValidation,
	loginValidation,
	recoveryValidation,
	recoveryTokenBodyValidation,
	newPasswordValidation,
	twoFactorChallengeValidation,
	twoFactorCodeValidation,
	twoFactorSetupValidation,
	twoFactorDisableValidation,
} from "@/api/validation/authValidation.js";

import {
	editUserBodyValidation,
	createUserBodyValidation,
	getUserByIdParamValidation,
	editUserByIdParamValidation,
	editUserByIdBodyValidation,
	editUserPasswordByIdBodyValidation,
} from "@/api/validation/userValidation.js";
import { IUserService } from "@/domain/users/user.service.js";

export interface IAuthController {
	registerUser: RequestHandler;
	createUser: RequestHandler;
	loginUser: RequestHandler;
	loginWithTwoFactor: RequestHandler;
	setupTwoFactor: RequestHandler;
	enableTwoFactor: RequestHandler;
	disableTwoFactor: RequestHandler;
	editUser: RequestHandler;
	checkSuperadminExists: RequestHandler;
	requestRecovery: RequestHandler;
	validateRecovery: RequestHandler;
	resetPassword: RequestHandler;
	deleteUser: RequestHandler;
	deleteUserById: RequestHandler;
	getAllUsers: RequestHandler;
	getCurrentUser: RequestHandler;
	getUserById: RequestHandler;
	editUserById: RequestHandler;
	markNotificationsSeen: RequestHandler;
	editUserPasswordById: RequestHandler;
}

class AuthController implements IAuthController {
	private userService: IUserService;

	constructor(userService: IUserService) {
		this.userService = userService;
	}

	registerUser: Handler = async (req, res) => {
		const newUserToken = registerInviteTokenValidation.parse(req.body.token);
		const setupToken = registerSetupTokenValidation.parse(req.body.setupToken);
		const validatedBody = registrationBodyValidation.parse(req.body.user);
		const { user, token } = await this.userService.registerUser(validatedBody, newUserToken, setupToken, req?.file ?? null);
		res.json({ success: true, msg: "User registered successfully", data: { user, token } });
	};

	createUser: Handler = async (req, res) => {
		const validatedBody = createUserBodyValidation.parse(req.body);

		const teamId = requireTeamId(req.user?.teamId);
		const actorRoles = requireUserRoles(req.user?.role);
		const newUser = await this.userService.createUser(validatedBody, teamId, actorRoles, req?.file ?? null);
		res.status(201).json({ success: true, msg: "User created successfully", data: newUser });
	};

	loginUser: Handler = async (req, res) => {
		const { email, password } = loginValidation.parse(req.body);
		const data = await this.userService.loginUser(email, password);
		res.json({ success: true, msg: "User logged in successfully", data });
	};

	loginWithTwoFactor: Handler = async (req, res) => {
		const { challengeToken, code } = twoFactorChallengeValidation.parse(req.body);
		const data = await this.userService.loginWithTwoFactor(challengeToken, code);
		res.json({ success: true, msg: "Two-factor authentication verified", data });
	};

	setupTwoFactor: Handler = async (req, res) => {
		const userId = requireUserId(req.user?.id);
		const { password } = twoFactorSetupValidation.parse(req.body);
		const data = await this.userService.setupTwoFactor(userId, password);
		res.json({ success: true, msg: "Two-factor authentication setup started", data });
	};

	enableTwoFactor: Handler = async (req, res) => {
		const userId = requireUserId(req.user?.id);
		const { code } = twoFactorCodeValidation.parse(req.body);
		const data = await this.userService.enableTwoFactor(userId, code);
		res.json({ success: true, msg: "Two-factor authentication enabled", data });
	};

	disableTwoFactor: Handler = async (req, res) => {
		const userId = requireUserId(req.user?.id);
		const { password, code } = twoFactorDisableValidation.parse(req.body);
		await this.userService.disableTwoFactor(userId, password, code);
		res.json({ success: true, msg: "Two-factor authentication disabled" });
	};

	editUser: Handler = async (req, res) => {
		const validatedBody = editUserBodyValidation.parse(req.body);
		const userId = requireUserId(req.user?.id);
		const userEmail = requireUserEmail(req.user?.email);
		const { user, token } = await this.userService.editUser(validatedBody, req?.file ?? null, userId, userEmail);

		res.json({ success: true, msg: "User updated successfully", data: { ...user, ...(token && { token }) } });
	};

	checkSuperadminExists: Handler = async (req, res) => {
		const setupState = await this.userService.getSetupState();
		res.json({ success: true, msg: "Superadmin existence checked successfully", data: setupState });
	};

	requestRecovery: Handler = async (req, res) => {
		const { email } = recoveryValidation.parse(req.body);
		await this.userService.requestRecovery(email);
		res.json({ success: true, msg: "If an account exists for this email, a recovery link is on its way" });
	};

	validateRecovery: Handler = async (req, res) => {
		const { recoveryToken } = recoveryTokenBodyValidation.parse(req.body);
		await this.userService.validateRecovery(recoveryToken);
		res.json({ success: true, msg: "Recovery token is valid" });
	};

	resetPassword: Handler = async (req, res) => {
		const { password, recoveryToken } = newPasswordValidation.parse(req.body);
		const data = await this.userService.resetPassword(password, recoveryToken);
		res.json({ success: true, msg: "Password has been reset successfully", data });
	};

	deleteUser: Handler = async (req, res) => {
		const userId = requireUserId(req.user?.id);
		const roles = requireUserRoles(req.user?.role);

		await this.userService.deleteUser({
			userId,
			roles,
		});
		res.json({ success: true, msg: "User deleted successfully" });
	};

	deleteUserById: Handler = async (req, res) => {
		const validatedParams = getUserByIdParamValidation.parse(req.params);
		const targetUserId = validatedParams.userId;
		const actorId = requireUserId(req.user?.id);
		const actorTeamId = requireTeamId(req.user?.teamId);
		const actorRoles = requireUserRoles(req.user?.role);
		await this.userService.deleteUserById({ actorId, actorTeamId, actorRoles, targetUserId });
		res.json({ success: true, msg: "User removed successfully" });
	};

	getAllUsers: Handler = async (req, res) => {
		const allUsers = await this.userService.getAllUsers();
		res.json({ success: true, msg: "Users retrieved successfully", data: allUsers });
	};

	getCurrentUser: Handler = async (req, res) => {
		const userId = requireUserId(req.user?.id);
		const actorRoles = requireUserRoles(req.user?.role);
		const user = await this.userService.getUserById(actorRoles, userId);
		res.json({ success: true, msg: "User retrieved successfully", data: user });
	};

	getUserById: Handler = async (req, res) => {
		const validatedParams = getUserByIdParamValidation.parse(req.params);
		const actorRoles = requireUserRoles(req.user?.role);
		const user = await this.userService.getUserById(actorRoles, validatedParams.userId);

		res.json({ success: true, msg: "ok", data: user });
	};

	editUserById: Handler = async (req, res) => {
		const validatedParams = editUserByIdParamValidation.parse(req.params);
		const validatedBody = editUserByIdBodyValidation.parse(req.body);
		await this.userService.editUserById(validatedParams.userId, validatedBody);
		res.json({ success: true, msg: "ok" });
	};

	markNotificationsSeen: Handler = async (req, res) => {
		const userId = requireUserId(req.user?.id);
		const updatedUser = await this.userService.markNotificationsSeen(userId);
		res.json({ success: true, msg: "Notifications marked as seen", data: updatedUser });
	};

	editUserPasswordById: Handler = async (req, res) => {
		const validatedParams = editUserByIdParamValidation.parse(req.params);
		const validatedBody = editUserPasswordByIdBodyValidation.parse(req.body);
		await this.userService.setPasswordByUserId(validatedParams.userId, validatedBody.password);
		res.json({ success: true, msg: "Password reset successfully" });
	};
}

export default AuthController;
