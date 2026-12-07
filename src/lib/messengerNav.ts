/**
 * Messenger back-navigation rules (pure, no imports).
 * Goal: Back from a chat returns to the Messenger list in ONE press, and one more press leaves Messenger.
 *  - Opening a chat from the list pushes exactly one history entry, tagged { fromList: true }.
 *    (If a chat is already open, e.g. wide screens, the new chat REPLACES it so chats never pile up.)
 *  - Leaving a chat: if it was opened from the list, step back to that exact list entry; otherwise replace the
 *    chat entry with the list. Either way no new entry is added.
 */
export interface OpenChatNav {
  state: { fromList: true };
  replace: boolean;
}

export function planOpenChat(alreadyInChat: boolean): OpenChatNav {
  return { state: { fromList: true }, replace: alreadyInChat };
}

export type LeaveChatPlan = 'history-back' | 'replace-with-list';

export function planLeaveChat(locationState: unknown): LeaveChatPlan {
  return (locationState as { fromList?: boolean } | null | undefined)?.fromList ? 'history-back' : 'replace-with-list';
}
