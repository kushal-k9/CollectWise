import type { AuthResponse, LoginRequest, RegisterRequest } from "@/types/api";

import { request, requestNoContent, setAccessToken } from "./http";

async function authenticate(path: string, body: LoginRequest | RegisterRequest): Promise<AuthResponse> {
  const session = await request<AuthResponse>(path, { method: "POST", body, refreshOnUnauthorized: false });
  setAccessToken(session.access_token);
  return session;
}

export const authService = {
  login: (body: LoginRequest) => authenticate("/auth/login", body),
  register: (body: RegisterRequest) => authenticate("/auth/register", body),
  async logout(): Promise<void> {
    try {
      await requestNoContent("/auth/logout", { method: "POST", refreshOnUnauthorized: false });
    } finally {
      setAccessToken(null);
    }
  },
};
