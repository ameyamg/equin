import { registerAuthProvider } from "@plugins/auth/central";
import { geminiDescriptor } from "./descriptor";

export const geminiAuthRegistration = registerAuthProvider(geminiDescriptor);
