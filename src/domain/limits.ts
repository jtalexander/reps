/** Upload limits shared by the browser and the server. */

/** One request must stay under Netlify's ~6 MB body limit, with room for form overhead. */
export const UPLOAD_CHUNK_BYTES = 4 * 1024 * 1024;
export const MAX_UPLOAD_BYTES = 150 * 1024 * 1024;

/** Teaching pictures and short videos (concepts, signals). Pictures are shrunk in the browser before they are sent. */
export const MAX_TEACH_IMAGE_BYTES = 8 * 1024 * 1024;
export const MAX_TEACH_VIDEO_BYTES = 60 * 1024 * 1024;
