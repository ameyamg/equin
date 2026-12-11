import { registerAuthProvider } from "@plugins/auth/central";
import { anthropicAdminDescriptor } from "./descriptor";

export const anthropicAdminAuthRegistration = registerAuthProvider(
  anthropicAdminDescriptor,
);
