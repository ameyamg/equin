// The after-layout phase driven by a jsdom test: reads queue as in a browser
// and run when the test runs the phase, through the module's own drain —
// and the passes after which that drain gives up on a loop.
export { manualPhase, MAX_PASSES } from "../internal/after-layout";
