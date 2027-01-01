import { describe, expect, it } from "@jest/globals";
import crypto from "node:crypto";
import {
	base32Decode,
	base32Encode,
	buildOtpAuthUri,
	generateBackupCodes,
	generateTotpCode,
	generateTotpSecret,
	hashBackupCode,
	normalizeBackupCode,
	verifyTotpCode,
} from "../../../src/domain/two-factor/two-factor.ts";

const RFC_SECRET_BASE32 = base32Encode(Buffer.from("12345678901234567890", "ascii"));

describe("two-factor utilities", () => {
	it("round-trips base32 secrets", () => {
		const bytes = Buffer.from([0xde, 0xad, 0xbe, 0xef, 0x01]);
		expect(base32Decode(base32Encode(bytes))).toEqual(bytes);
	});

	it("generates a 32-character TOTP secret", () => {
		expect(generateTotpSecret(crypto)).toMatch(/^[A-Z2-7]{32}$/);
	});

	it("matches the RFC 6238 SHA-1 test vector at 6 digits", () => {
		expect(generateTotpCode(crypto, RFC_SECRET_BASE32, 59_000)).toBe("287082");
	});

	it("accepts the current code and one adjacent time step", () => {
		const now = 59_000;
		expect(verifyTotpCode(crypto, RFC_SECRET_BASE32, "287082", now)).toBe(true);
		expect(verifyTotpCode(crypto, RFC_SECRET_BASE32, "287082", now + 30_000)).toBe(true);
		expect(verifyTotpCode(crypto, RFC_SECRET_BASE32, "287082", now + 90_000)).toBe(false);
	});

	it("rejects malformed and incorrect codes", () => {
		expect(verifyTotpCode(crypto, RFC_SECRET_BASE32, "000000", 59_000)).toBe(false);
		expect(verifyTotpCode(crypto, RFC_SECRET_BASE32, "abc123", 59_000)).toBe(false);
	});

	it("builds an otpauth URI with the issuer and secret", () => {
		const uri = buildOtpAuthUri("ada@example.com", "JBSWY3DPEHPK3PXP");
		expect(uri).toContain("otpauth://totp/Checkmate%3Aada%40example.com");
		expect(uri).toContain("secret=JBSWY3DPEHPK3PXP");
		expect(uri).toContain("issuer=Checkmate");
	});

	it("generates normalized one-time backup codes", () => {
		const codes = generateBackupCodes(crypto, 3);
		expect(codes).toHaveLength(3);
		expect(codes[0]).toMatch(/^[A-Z2-7]{4}-[A-Z2-7]{4}-[A-Z2-7]{4}-[A-Z2-7]{4}$/);
		expect(normalizeBackupCode(codes[0]!)).toHaveLength(16);
		expect(hashBackupCode(crypto, codes[0]!)).toBe(hashBackupCode(crypto, normalizeBackupCode(codes[0]!)));
	});
});
