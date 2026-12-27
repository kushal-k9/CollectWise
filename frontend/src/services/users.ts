import type { User, UserCreate, UserUpdate, UUID } from "@/types/api";

import { request } from "./http";

export const usersService = {
  list: () => request<User[]>("/users"),
  create: (body: UserCreate) => request<User>("/users", { method: "POST", body }),
  update: (id: UUID, body: UserUpdate) => request<User>(`/users/${id}`, { method: "PATCH", body }),
};
