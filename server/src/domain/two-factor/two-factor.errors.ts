import type { ErrorDefinition } from "@/utils/AppError.js";

export const twoFactorErrors = {
	invalidTwoFactorChallenge: { status: 401, description: "Invalid or expired two-factor challenge" },
	invalidTwoFactorCode: { status: 401, description: "Invalid two-factor authentication code" },
	twoFactorAlreadyEnabled: { status: 409, description: "Two-factor authentication is already enabled" },
	twoFactorNotEnabled: { status: 400, description: "Two-factor authentication is not enabled" },
	twoFactorSetupRequired: { status: 400, description: "Two-factor authentication setup has not been started" },
	twoFactorEncryptionRequired: { status: 422, description: "Two-factor authentication requires ENCRYPTION_KEY set on the server" },
} satisfies Record<string, ErrorDefinition>;
