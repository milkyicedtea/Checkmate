import type { NextFunction, Request, Response } from "express";

// Status-page payloads vary by viewer, so browser and shared caches must not reuse them across viewers.
export const statusPageNoStore = (_req: Request, res: Response, next: NextFunction) => {
	res.set("Cache-Control", "private, no-store");
	return next();
};
