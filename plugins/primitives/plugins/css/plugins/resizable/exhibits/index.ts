import { resizableExhibits } from "./internal/resizable-exhibits";

// Default-export `Exhibit[]` — the shape codegen collects into the exhibit
// catalog's `exhibits.generated.ts`. JSX lives in `internal/resizable-exhibits.tsx`.
export default resizableExhibits;
