import type * as nodeCrypto from "node:crypto";

export const TWO_FACTOR_CHALLENGE_PURPOSE = "twoFactor";
export const TWO_FACTOR_CHALLENGE_TTL = "5m";
export const TWO_FACTOR_ISSUER = "Checkmate";
export const TOTP_PERIOD_SECONDS = 30;
export const TOTP_DIGITS = 6;
export const TOTP_WINDOW_STEPS = 1;
export const BACKUP_CODE_COUNT = 10;

const TOTP_SECRET_BYTES = 20;
const BACKUP_CODE_BYTES = 10;
const BACKUP_CODE_LENGTH = 16;
const BASE32_ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";

export type TotpCryptoLib = Pick<typeof nodeCrypto, "createHash" | "createHmac" | "randomBytes" | "timingSafeEqual">;

export const base32Encode = (buffer: Buffer): string => {
	let bits = 0;
	let value = 0;
	let output = "";

	for (const byte of buffer) {
		value = (value << 8) | byte;
		bits += 8;
		while (bits >= 5) {
			output += BASE32_ALPHABET[(value >>> (bits - 5)) & 31];
			bits -= 5;
		}
	}

	if (bits > 0) {
		output += BASE32_ALPHABET[(value << (5 - bits)) & 31];
	}

	return output;
};

export const base32Decode = (encoded: string): Buffer => {
	const cleaned = encoded.toUpperCase().replace(/=+$/, "").replace(/[\s-]/g, "");
	let bits = 0;
	let value = 0;
	const bytes: number[] = [];

	for (const char of cleaned) {
		const index = BASE32_ALPHABET.indexOf(char);
		if (index === -1) {
			throw new Error("Invalid base32 secret");
		}
		value = (value << 5) | index;
		bits += 5;
		if (bits >= 8) {
			bytes.push((value >>> (bits - 8)) & 0xff);
			bits -= 8;
		}
	}

	return Buffer.from(bytes);
};

export const generateTotpSecret = (cryptoLib: TotpCryptoLib): string => {
	return base32Encode(cryptoLib.randomBytes(TOTP_SECRET_BYTES));
};

const generateHotp = (cryptoLib: TotpCryptoLib, secret: string, counter: number, digits = TOTP_DIGITS): string => {
	const key = base32Decode(secret);
	const counterBuffer = Buffer.alloc(8);
	counterBuffer.writeBigUInt64BE(BigInt(counter));
	const digest = cryptoLib.createHmac("sha1", key).update(counterBuffer).digest();
	const offset = (digest[digest.length - 1] ?? 0) & 0x0f;
	const binary =
		(((digest[offset] ?? 0) & 0x7f) << 24) |
		(((digest[offset + 1] ?? 0) & 0xff) << 16) |
		(((digest[offset + 2] ?? 0) & 0xff) << 8) |
		((digest[offset + 3] ?? 0) & 0xff);
	return String(binary % 10 ** digits).padStart(digits, "0");
};

export const generateTotpCode = (cryptoLib: TotpCryptoLib, secret: string, nowMs = Date.now(), digits = TOTP_DIGITS): string => {
	const step = Math.floor(nowMs / 1000 / TOTP_PERIOD_SECONDS);
	return generateHotp(cryptoLib, secret, step, digits);
};

export const verifyTotpCode = (cryptoLib: TotpCryptoLib, secret: string, code: string, nowMs = Date.now(), window = TOTP_WINDOW_STEPS): boolean => {
	const normalized = code.trim();
	if (!new RegExp(`^\\d{${TOTP_DIGITS}}$`).test(normalized)) {
		return false;
	}

	const step = Math.floor(nowMs / 1000 / TOTP_PERIOD_SECONDS);
	for (let offset = -window; offset <= window; offset++) {
		const candidateStep = step + offset;
		if (candidateStep < 0) continue;
		const expected = generateHotp(cryptoLib, secret, candidateStep);
		if (cryptoLib.timingSafeEqual(Buffer.from(expected), Buffer.from(normalized))) {
			return true;
		}
	}

	return false;
};

export const buildOtpAuthUri = (email: string, secret: string, issuer = TWO_FACTOR_ISSUER): string => {
	const label = encodeURIComponent(`${issuer}:${email}`);
	const params = new URLSearchParams({
		secret,
		issuer,
		algorithm: "SHA1",
		digits: String(TOTP_DIGITS),
		period: String(TOTP_PERIOD_SECONDS),
	});
	return `otpauth://totp/${label}?${params.toString()}`;
};

export const normalizeBackupCode = (code: string): string => {
	return code.toUpperCase().replace(/[\s-]/g, "");
};

export const generateBackupCodes = (cryptoLib: TotpCryptoLib, count = BACKUP_CODE_COUNT): string[] => {
	return Array.from({ length: count }, () => {
		const code = base32Encode(cryptoLib.randomBytes(BACKUP_CODE_BYTES)).slice(0, BACKUP_CODE_LENGTH);
		return code.match(/.{1,4}/g)?.join("-") ?? code;
	});
};

export const hashBackupCode = (cryptoLib: TotpCryptoLib, code: string): string => {
	return cryptoLib.createHash("sha256").update(normalizeBackupCode(code)).digest("hex");
};
