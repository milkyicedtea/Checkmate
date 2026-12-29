import type { ILogger } from "@/utils/logger/logger.js";
import StatusPageModel from "../../domain/status-pages/status-page.model.js";

export async function migrateStatusPageVisibility(logger: ILogger): Promise<void> {
	const SERVICE_NAME = "Migration:MigrateStatusPageVisibility";
	const log = logger.child({ service: SERVICE_NAME });

	try {
		log.info("Starting migration of StatusPage isPublished to visibility");

		const result = await StatusPageModel.collection.updateMany({ $or: [{ isPublished: { $exists: true } }, { visibility: { $exists: false } }] }, [
			{
				$set: {
					visibility: {
						$cond: [{ $eq: ["$isPublished", true] }, "public", { $ifNull: ["$visibility", "team"] }],
					},
					allowedUserIds: { $ifNull: ["$allowedUserIds", []] },
				},
			},
			{ $unset: "isPublished" },
		]);

		log.info({ modifiedCount: result.modifiedCount }, "Migration complete, mapped StatusPage isPublished to visibility");
	} catch (error) {
		log.error({ err: error }, "Error during StatusPage visibility migration");
		throw error;
	}
}
