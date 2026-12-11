import type { PluginDefinition } from "@plugins/framework/plugins/web-sdk/core";
import { symbol } from "@plugins/ui/plugins/icons/core";
import { JsonlViewerTool } from "@plugins/conversations/plugins/conversation-view/plugins/jsonl-viewer/plugins/tool-call/web";
import {
  RequestAccountWriteInputSchema,
  RequestAccountWriteView,
  RequestMainWriteInputSchema,
  RequestMainWriteView,
} from "./components/request-main-write-view";
import {
  ReleaseAccountWriteView,
  ReleaseBoxWindowView,
  ReleaseGrantInputSchema,
  ReleaseMainWriteView,
} from "./components/release-grant-view";

export default {
  description:
    "Renders request_main_write, request_box_window and request_account_write MCP tool calls as the live request card (auth/privileged-access's GrantCard): the agent's reason and window length, Approve with Touch ID / Deny while it waits, then the open window's writes and Close now. release_main_write, release_box_window and release_account_write as one line: what was handed back, each grant's chip (opening its card), or nothing to hand back — read through privileged-access's formatReleaseGrantAnswer/readReleaseGrantAnswer, so old transcripts read too.",
  contributions: [
    JsonlViewerTool.Renderer({
      match: /request_(main_write|box_window)$/,
      icon: symbol("shield"),
      input: RequestMainWriteInputSchema,
      component: RequestMainWriteView,
    }),
    JsonlViewerTool.Renderer({
      match: /request_account_write$/,
      icon: symbol("shield"),
      input: RequestAccountWriteInputSchema,
      component: RequestAccountWriteView,
    }),
    JsonlViewerTool.Renderer({
      match: /release_main_write$/,
      icon: symbol("shield"),
      input: ReleaseGrantInputSchema,
      component: ReleaseMainWriteView,
    }),
    JsonlViewerTool.Renderer({
      match: /release_box_window$/,
      icon: symbol("shield"),
      input: ReleaseGrantInputSchema,
      component: ReleaseBoxWindowView,
    }),
    JsonlViewerTool.Renderer({
      match: /release_account_write$/,
      icon: symbol("shield"),
      input: ReleaseGrantInputSchema,
      component: ReleaseAccountWriteView,
    }),
  ],
} satisfies PluginDefinition;
