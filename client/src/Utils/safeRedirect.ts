export const DEFAULT_REDIRECT = "/dashboard";

const hasControlCharacter = (value: string) =>
	Array.from(value).some((char) => {
		const code = char.charCodeAt(0);
		return code < 0x20 || code === 0x7f;
	});

export const getSafeRedirect = (redirect: string | null | undefined): string => {
	if (!redirect) return DEFAULT_REDIRECT;
	if (!redirect.startsWith("/") || redirect.startsWith("//")) return DEFAULT_REDIRECT;
	if (redirect.includes("\\") || hasControlCharacter(redirect)) return DEFAULT_REDIRECT;
	const pathname = (redirect.split(/[?#]/)[0] ?? "").toLowerCase();
	if (pathname === "/login" || pathname === "/login/") return DEFAULT_REDIRECT;
	return redirect;
};
