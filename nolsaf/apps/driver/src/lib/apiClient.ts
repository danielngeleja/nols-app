import { configureApiClient } from "@nolsaf/native-ui";

import { env } from "./env";

configureApiClient({
  apiUrl: env.apiUrl,
  client: "DRIVER_APP",
  allowLocalApi: process.env.EXPO_PUBLIC_ALLOW_LOCAL_API === "true"
});

export { apiBaseUrl, apiRequest, apiUploadFile, getErrorMessage } from "@nolsaf/native-ui";
export type { ApiError } from "@nolsaf/native-ui";
