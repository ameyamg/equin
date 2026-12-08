import type { Guard } from "@plugins/framework/plugins/tooling/plugins/guards/core";
import { sealedSecretGuard } from "./sealed-secrets";

export default sealedSecretGuard satisfies Guard;
