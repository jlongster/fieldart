import { encodeSource } from "./source-codec.ts";

/**
 * The only baked-in artwork: an empty scene. `scene()` supplies the renderer's
 * default background, so no colors are hardcoded here. Everything else the app
 * shows arrives compressed in the URL.
 */
export const blankStudySource = `import { defineArtwork, scene } from '@fieldnote/art'

export default defineArtwork({
  id: 'untitled-study',
  parameters: {},
  create() {
    return scene()
  },
})`;

export function blankStudyUrl(origin = ""): string {
  let query = new URLSearchParams({
    source: encodeSource(blankStudySource),
    name: "Untitled study",
  });
  return `${origin}/?${query}`;
}
