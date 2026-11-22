import { reactive } from "vue";

/**
 * Tiny action bus between the content script's page-level keyboard handler and
 * the editor drawer (a separate Vue app). Key events that originate inside the
 * drawer never leave the shadow root, so this only carries shortcuts pressed
 * while the video itself has focus.
 */
export const editorActions = reactive({
  stamp: 0,
  undo: 0,
});

export function requestEditorAction(action: keyof typeof editorActions): void {
  editorActions[action] += 1;
}
