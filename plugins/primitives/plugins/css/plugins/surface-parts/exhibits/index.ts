import { proofExhibits } from "./internal/proofs";
import { protocolParityExhibits } from "./internal/protocol-parity";
import { recipeExhibits } from "./internal/recipes";

// Default-export `Exhibit[]` — collected into the exhibit catalog by codegen.
export default [...proofExhibits, ...protocolParityExhibits, ...recipeExhibits];
