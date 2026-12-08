import { registerAuthProvider } from "@plugins/auth/central";
import { runwareDescriptor } from "./descriptor";

export const runwareAuthRegistration = registerAuthProvider(runwareDescriptor);
