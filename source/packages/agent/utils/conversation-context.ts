import type { Context } from "../../context/core.js";
import { conversationIdKey as inferenceConversationIdKey } from "../../chat-inference-proto/client.js";
import { conversationIdKey as agentConversationIdKey } from "./request-id.js";

export { agentConversationIdKey, inferenceConversationIdKey };

export function withConversationIdContext(context: Context, conversationId: string): Context {
  return context
    .with(agentConversationIdKey, conversationId)
    .with(inferenceConversationIdKey, conversationId);
}
