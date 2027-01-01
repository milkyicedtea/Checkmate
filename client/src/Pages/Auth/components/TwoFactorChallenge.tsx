import { useTranslation } from "react-i18next";
import { useForm, FormProvider } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod/dist/zod.js";
import { useDispatch } from "react-redux";
import { useNavigate } from "react-router-dom";
import { z } from "zod";
import { BaseAuthPage } from "@/Pages/Auth/components/BaseAuthPage";
import { Button } from "@/Components/inputs";
import { FormTextField } from "@/Components/inputs/forms/FormTextField";
import { usePost } from "@/Hooks/UseApi";
import { clearSwrCache } from "@/Utils/swrCache";
import { setAuthState } from "@/Features/Auth/authSlice";
import type { AuthResponse } from "@/Types/User";

const twoFactorCodeSchema = z.object({
	code: z.string().trim().min(1, "Enter your authentication code"),
});

type TwoFactorCodeFormData = z.infer<typeof twoFactorCodeSchema>;

interface TwoFactorChallengeProps {
	challengeToken: string;
	redirectTo: string;
}

export const TwoFactorChallenge = ({
	challengeToken,
	redirectTo,
}: TwoFactorChallengeProps) => {
	const { t } = useTranslation();
	const dispatch = useDispatch();
	const navigate = useNavigate();
	const { post, loading } = usePost<
		{ challengeToken: string; code: string },
		AuthResponse
	>();
	const form = useForm<TwoFactorCodeFormData>({
		resolver: zodResolver(twoFactorCodeSchema),
		defaultValues: { code: "" },
	});
	const { handleSubmit } = form;

	const onSubmit = async (data: TwoFactorCodeFormData) => {
		if (loading) return;

		const result = await post("/auth/login/2fa", { challengeToken, code: data.code });
		if (result?.success && result.data) {
			clearSwrCache();
			dispatch(setAuthState(result));
			navigate(redirectTo, { replace: true });
		}
	};

	return (
		<FormProvider {...form}>
			<BaseAuthPage
				component="form"
				onSubmit={handleSubmit(onSubmit)}
				title={t("pages.auth.twoFactor.title")}
				subtitle={t("pages.auth.twoFactor.subtitle")}
			>
				<FormTextField
					name="code"
					autoComplete="one-time-code"
					fieldLabel={t("pages.auth.twoFactor.code.label")}
					placeholder={t("pages.auth.twoFactor.code.placeholder")}
					helperText={t("pages.auth.twoFactor.backupHint")}
				/>
				<Button
					variant="contained"
					type="submit"
					loading={loading}
				>
					{t("pages.auth.twoFactor.submit")}
				</Button>
			</BaseAuthPage>
		</FormProvider>
	);
};
