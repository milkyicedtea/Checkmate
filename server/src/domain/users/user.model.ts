import { Schema, model, type Types } from "mongoose";
import bcrypt from "bcryptjs";
import { UserRoles, type User, type UserProfileImage } from "@/domain/users/user.type.js";

type UserDocumentBase = Omit<User, "id" | "teamId" | "notificationsSeenAt" | "passwordChangedAt" | "createdAt" | "updatedAt"> & {
	teamId?: Types.ObjectId;
	profileImage?: Required<UserProfileImage>;
};

interface UserDocument extends UserDocumentBase {
	_id: Types.ObjectId;
	teamId?: Types.ObjectId;
	notificationsSeenAt?: Date;
	passwordChangedAt?: Date;
	createdAt: Date;
	updatedAt: Date;
}

const profileImageSchema = new Schema<Required<UserProfileImage>>(
	{
		data: { type: Buffer },
		contentType: { type: String },
	},
	{ _id: false }
);

const UserSchema = new Schema<UserDocument>(
	{
		firstName: { type: String, required: true },
		lastName: { type: String, required: true },
		email: { type: String, required: true, unique: true },
		password: { type: String, required: true },
		avatarImage: { type: String },
		profileImage: { type: profileImageSchema },
		isActive: { type: Boolean, default: true },
		isVerified: { type: Boolean, default: false },
		role: {
			type: [String],
			enum: UserRoles,
			default: ["user"],
		},
		teamId: {
			type: Schema.Types.ObjectId,
			ref: "Team",
			immutable: true,
		},
		checkTTL: { type: Number },
		whatsNewSeen: { type: String },
		notificationsSeenAt: { type: Date },
		passwordChangedAt: { type: Date },
		twoFactorEnabled: { type: Boolean, default: false },
		twoFactorSecret: { type: String },
		twoFactorBackupCodeHashes: { type: [String], default: [] },
	},
	{ timestamps: true }
);

UserSchema.methods.comparePassword = async function (submittedPassword: string) {
	return bcrypt.compare(submittedPassword, this.password);
};

const UserModel = model<UserDocument>("User", UserSchema);

export type { UserDocument };
export { UserModel };
export default UserModel;
