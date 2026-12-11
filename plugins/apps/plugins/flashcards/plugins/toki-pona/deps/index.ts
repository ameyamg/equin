// The sitelen sitelen renderer, collected into infra/deps' registry through
// the `default` array (Debug → Dependencies, `./equin deps install <id>`).
import { sitelenSitelenRendererDep } from "./internal/renderer";

export {
  sitelenSitelenRendererDep,
  SITELEN_WASM_FILE,
} from "./internal/renderer";

export default [sitelenSitelenRendererDep];
