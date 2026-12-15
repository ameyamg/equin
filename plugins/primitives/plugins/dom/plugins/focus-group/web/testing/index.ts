// For another plugin's test that draws stops in a group around its own
// component (virtual-rows: a window's reveal and tab-stop pin). The same
// hooks are the public API in the web barrel.
export {
  FocusGroup,
  useFocusSequence,
  useFocusStop,
} from "../internal/focus-group";
