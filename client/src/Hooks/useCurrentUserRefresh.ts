import { useEffect } from "react";
import { useDispatch, useSelector } from "react-redux";
import useSWR from "swr";
import { get } from "@/Utils/ApiClient";
import { setUser } from "@/Features/Auth/authSlice";
import type { ApiResponse } from "@/Hooks/UseApi";
import type { RootState } from "@/Types/state";
import type { User } from "@/Types/User";

const CURRENT_USER_POLL_MS = 60_000;

const fetchCurrentUser = async () => {
	const res = await get<ApiResponse<User>>("/auth/user");
	return res.data;
};

// Keep the signed-in user's role and profile fresh when an admin changes them in another session.
export const useCurrentUserRefresh = () => {
	const dispatch = useDispatch();
	const authToken = useSelector((state: RootState) => state.auth.authToken);
	const { data } = useSWR<ApiResponse<User>>(
		authToken ? ["/auth/user", authToken] : null,
		fetchCurrentUser,
		{
			refreshInterval: CURRENT_USER_POLL_MS,
			revalidateOnFocus: true,
			revalidateOnReconnect: true,
			shouldRetryOnError: false,
		}
	);

	useEffect(() => {
		if (data?.data) dispatch(setUser(data.data));
	}, [data, dispatch]);
};
