import { z } from "zod";
import { passwordPattern, nameValidation, lowercaseEmailValidation } from "./shared.js";
import { UserRoles } from "@/domain/users/user.type.js";
import { userExample, userResponseSchema } from "@/domain/users/user.schema.js";

//****************************************
// Auth Validations
//****************************************

export const loginValidation = z.object({
	email: z.email("Must be a valid email address").transform((val) => val.toLowerCase()),
	password: z.string().min(1, "Password is required"),
});

export const twoFactorChallengeValidation = z.object({
	challengeToken: z.string().min(1, "Challenge token is required"),
	code: z.string().trim().min(1, "Authentication code is required").max(64),
});

export const twoFactorCodeValidation = z.object({
	code: z.string().trim().min(1, "Authentication code is required").max(64),
});

export const twoFactorSetupValidation = z.object({
	password: z.string().min(1, "Password is required"),
});

export const twoFactorDisableValidation = z.object({
	password: z.string().min(1, "Password is required"),
	code: z.string().trim().min(1, "Authentication code is required").max(64),
});

export const registrationBodyValidation = z.object({
	firstName: nameValidation,
	lastName: nameValidation,
	email: lowercaseEmailValidation,
	password: z
		.string()
		.min(8, "Password must be at least 8 characters")
		.regex(passwordPattern, "Password must contain at least one lowercase letter, one uppercase letter, one number, and one special character"),
	profileImage: z.any().optional(),
	inviteToken: z.string().optional().default(""),
});

export const registerSetupTokenValidation = z.string().optional().default("");
export const registerInviteTokenValidation = z.string().optional().default("");

export const recoveryValidation = z.object({
	email: lowercaseEmailValidation,
});

export const recoveryTokenBodyValidation = z.object({
	recoveryToken: z.string().min(1, "Recovery token is required"),
});

export const newPasswordValidation = z.object({
	recoveryToken: z.string().min(1, "Recovery token is required"),
	password: z
		.string()
		.min(8, "Password must be at least 8 characters")
		.regex(passwordPattern, "Password must contain at least one lowercase letter, one uppercase letter, one number, and one special character"),
	confirm: z.string().optional(),
});

export const inviteBodyValidation = z.object({
	email: lowercaseEmailValidation,
	role: z.array(z.enum(UserRoles)).min(1, "At least one role is required"),
	teamId: z.string().min(1, "Team ID is required"),
});

export const inviteVerificationBodyValidation = z.object({
	token: z.string().min(1, "Token is required"),
});

export const authPayloadResponseSchema = z
	.object({
		user: userResponseSchema,
		token: z.string().optional(),
	})
	.meta({ id: "AuthPayload", example: { user: userExample, token: "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9..." } });

export const twoFactorChallengeResponseSchema = z
	.object({
		requiresTwoFactor: z.literal(true),
		challengeToken: z.string(),
	})
	.meta({ id: "TwoFactorChallenge", example: { requiresTwoFactor: true, challengeToken: "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9..." } });

export const loginResponseSchema = z
	.union([authPayloadResponseSchema, twoFactorChallengeResponseSchema])
	.meta({ id: "LoginResponse", example: { user: userExample, token: "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9..." } });

export const twoFactorSetupResponseSchema = z
	.object({
		secret: z.string(),
		otpauthUri: z.string(),
	})
	.meta({ id: "TwoFactorSetup", example: { secret: "JBSWY3DPEHPK3PXP", otpauthUri: "otpauth://totp/Checkmate:ada@example.com?..." } });

export const twoFactorEnableResponseSchema = z
	.object({
		backupCodes: z.array(z.string()),
	})
	.meta({ id: "TwoFactorEnable", example: { backupCodes: ["ABCD-EFGH-IJKL-MNOP"] } });

export const superadminExistsResponseSchema = z.object({ superAdminExists: z.boolean(), setupTokenRequired: z.boolean() });
