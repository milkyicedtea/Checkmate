import type { AuthenticatedUser, User, UserResponse } from "@/domain/users/user.type.js";
export interface IUsersRepository {
	// create
	create(user: Partial<User>, imageFile?: Express.Multer.File | null): Promise<UserResponse>;
	// fetch
	findByEmail(email: string): Promise<User>;
	findByEmailOrNull(email: string): Promise<User | null>;
	findById(id: string): Promise<UserResponse>;
	findByIdForAuth(id: string): Promise<User | null>;
	findAuthenticatedUser(id: string): Promise<AuthenticatedUser | null>;
	findAll(): Promise<UserResponse[]>;
	// Returns the id only if the user exists and belongs to the team
	findIdInTeam(userId: string, teamId: string): Promise<string | null>;
	findIdsInTeam(userIds: string[], teamId: string): Promise<string[]>;
	findSuperAdminIdByTeamId(teamId: string): Promise<string | null>;
	findAllTwoFactorSecrets(): Promise<{ id: string; twoFactorSecret: string }[]>;
	// update
	updateById(id: string, patch: Partial<User>, file?: Express.Multer.File | null): Promise<UserResponse>;
	consumeTwoFactorBackupCode(userId: string, codeHash: string): Promise<boolean>;
	updateTwoFactorSecret(userId: string, twoFactorSecret: string): Promise<void>;
	// delete
	deleteById(id: string): Promise<User>;
	// other
	findSuperAdmin(): Promise<boolean>;
	hasOtherSuperAdmin(userId: string): Promise<boolean>;
}
