import { mutate } from "swr";

// Drop every cached response so data fetched for one viewer is never shown after an auth change.
export const clearSwrCache = (): void => {
	void mutate(() => true, undefined, { revalidate: false });
};
