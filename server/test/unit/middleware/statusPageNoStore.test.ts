import { describe, expect, it, jest } from "@jest/globals";
import type { NextFunction, Request, Response } from "express";
import { statusPageNoStore } from "../../../src/api/middleware/statusPageNoStore.ts";

describe("statusPageNoStore", () => {
	it("marks status page responses as private and not storable", () => {
		const res = { set: jest.fn() } as unknown as Response;
		const next = jest.fn() as unknown as NextFunction;

		statusPageNoStore({} as Request, res, next);

		expect(res.set).toHaveBeenCalledWith("Cache-Control", "private, no-store");
		expect(next).toHaveBeenCalledTimes(1);
	});
});
