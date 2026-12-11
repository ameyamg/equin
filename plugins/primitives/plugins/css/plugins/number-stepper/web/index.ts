import type { PluginDefinition } from "@plugins/framework/plugins/web-sdk/core";

export {
  NumberStepper,
  clampStep,
  type NumberStepperProps,
} from "./internal/number-stepper";

export default {
  description:
    "Number stepper: <NumberStepper value min max step label onChange/> — a − button, the whole number typed in place, a + button, in one sunk track; every value it hands out is a whole number clamped to [min, max] (a step past an end lands on the end), and a typed value is taken while it is one (an empty or partial field is kept as typed and never handed out).",
  contributions: [],
} satisfies PluginDefinition;
